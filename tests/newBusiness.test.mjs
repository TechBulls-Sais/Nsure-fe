// Nsure 06 regression tests: the new-business wizard's plan choice, price and submission (NS-17, NS-19). The server
// prices, stores and checks every quote; these keep the screen from crashing on a missing plan, showing a price for
// another plan, or sending a price of its own.
import test from "node:test";
import assert from "node:assert/strict";
import {
  applicationBody,
  benefitLabels,
  chooseProduct,
  chooseTier,
  defaultTier,
  latestOnly,
  quoteKey,
  quoteMatches,
  quoteReplaced,
} from "../src/newBusiness/quoteState.js";

const funeral = {
  name: "Family Funeral",
  tiers: [
    { name: "Bronze", cover: 25000, premium: 15, priceIsFrom: true },
    { name: "Silver", cover: 50000, premium: 35, priceIsFrom: true, popular: true },
    { name: "Gold", cover: 100000, premium: 60, priceIsFrom: true },
  ],
};
const shield = { name: "QA Direct Shield", tiers: [{ name: "Standard", cover: 300000, premium: 120 }] };
const products = [funeral, shield];
const start = { customerRef: "CUS-1", name: "Kabo", product: "Family Funeral", tier: "Silver", amount: 50000, premium: 35 };

test("NS-17: a plan the product does not sell, or an empty one, never reads a missing plan", () => {
  // The report: tier onChange read priceIsFrom of undefined when the select reported a value with no plan.
  assert.doesNotThrow(() => chooseTier(start, funeral.tiers, undefined));
  assert.doesNotThrow(() => chooseTier(start, undefined, ""));
  // The select echoing "" while its options change keeps the plan already chosen.
  assert.deepEqual(chooseTier(start, funeral.tiers, ""), { data: start, resetLives: false });
  // A stale value from another product with no valid current plan clears the plan and its price.
  const stale = chooseTier({ ...start, product: "QA Direct Shield", tier: "Silver" }, shield.tiers, "Silver");
  assert.equal(stale.data.tier, "");
  assert.equal(stale.data.premium, 0);
  assert.equal(stale.resetLives, true);
});

test("NS-17: choosing a plan takes its cover and 'from' price, and keeps lives only on a per-life plan", () => {
  const gold = chooseTier(start, funeral.tiers, "Gold");
  assert.equal(gold.data.tier, "Gold");
  assert.equal(gold.data.amount, 100000);
  assert.equal(gold.resetLives, false);
  assert.equal(chooseTier({ ...start, product: shield.name }, shield.tiers, "Standard").resetLives, true);
});

test("NS-17: changing product resets plan, price and lives together; an empty or unknown product never throws", () => {
  const next = chooseProduct(start, products, "QA Direct Shield");
  assert.equal(next.data.product, "QA Direct Shield");
  assert.equal(next.data.tier, "Standard");
  assert.equal(next.data.premium, 120);
  assert.equal(next.resetLives, true);
  assert.doesNotThrow(() => chooseProduct(start, products, "Retired product"));
  assert.deepEqual(chooseProduct(start, products, ""), { data: start, resetLives: false });
  const gone = chooseProduct({ ...start, product: "Retired product" }, products, "");
  assert.equal(gone.data.product, "");
  assert.equal(gone.data.tier, "");
  assert.equal(defaultTier(undefined), null);
});

test("NS-17: a price that comes back for another product, plan or request is not shown", () => {
  const asked = { customerRef: "CUS-1", product: "Family Funeral", tier: "Bronze", lives: [] };
  // RT-00002 Silver at BWP 35 arriving after the user moved to Bronze.
  assert.equal(quoteMatches(asked, { product: "Family Funeral", tier: "Silver", premium: 35 }), false);
  assert.equal(quoteMatches(asked, { product: "Term Life", tier: "Bronze", premium: 230 }), false);
  assert.equal(quoteMatches(asked, { product: "Family Funeral", tier: "Bronze", premium: 25 }), true);
  assert.equal(quoteMatches(asked, null), false);
  assert.notEqual(quoteKey(asked), quoteKey({ ...asked, tier: "Silver" }));
  assert.equal(quoteKey(null), "");
});

test("NS-17: only the latest pricing request counts, and earlier ones are cancelled", () => {
  const aborted = [];
  let n = 0;
  const latest = latestOnly(() => {
    const id = ++n;
    return { signal: { id }, abort: () => aborted.push(id) };
  });
  const silver = latest.begin();
  const bronze = latest.begin();
  assert.deepEqual(aborted, [1]);
  assert.equal(latest.isLatest(silver), false);
  assert.equal(latest.isLatest(bronze), true);
  latest.cancel();
  assert.equal(latest.isLatest(bronze), false);
  assert.deepEqual(aborted, [1, 2]);
});

test("NS-19: the application names the reviewed quote and version and sends no premium of its own", () => {
  const quote = { ref: "QTE-00042", version: 2, premium: 25, sumAssured: 25000 };
  const body = applicationBody({ ...start, tier: "Bronze", premium: 15, amount: 25000 }, quote, {
    status: "Under review",
    declarationAccepted: true,
  });
  assert.equal(body.quoteRef, "QTE-00042");
  assert.equal(body.quoteVersion, 2);
  assert.equal("premium" in body, false);
  assert.equal("amount" in body, false);
  assert.equal(body.tier, "Bronze");
  assert.equal(body.status, "Under review");
  // A draft saved before review has no quote: the server prices it from the plan.
  const draft = applicationBody({ ...start, premium: 15 }, null, { status: "Draft" });
  assert.equal("quoteRef" in draft, false);
  assert.equal("premium" in draft, false);
});

test("NS-19: benefits shown are the product's own names from the quote", () => {
  assert.deepEqual(benefitLabels({ trace: { benefits: ["Funeral benefit"] } }), ["Funeral benefit"]);
  assert.deepEqual(benefitLabels({ trace: {} }), []);
  assert.deepEqual(benefitLabels(null), []);
  assert.deepEqual(benefitLabels({ trace: { benefits: ["", null, "Accidental death"] } }), ["Accidental death"]);
});

test("NS-19: a replaced quote (409) sends the review back for a new price", () => {
  assert.equal(quoteReplaced({ status: 409 }), true);
  assert.equal(quoteReplaced({ status: 422 }), false);
  assert.equal(quoteReplaced(null), false);
});
