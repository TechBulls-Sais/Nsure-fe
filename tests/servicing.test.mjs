// Nsure 08 regression tests: what the endorsement, renewal and group-renewal screens offer and when they let a person
// confirm (NS-27 … NS-31). The server enforces every rule; these keep the screens from offering what it would refuse.
import test from "node:test";
import assert from "node:assert/strict";
import {
  TYPE_LABEL,
  END_STATUS,
  typeLabel,
  coverChoices,
  customAmountProblem,
  endorsementBody,
  previewKey,
  receivedPreview,
  previewExpired,
  confirmBlocker,
  confirmBody,
  comparisonRows,
  approvalPath,
  renewalActions,
  acceptanceProblem,
  RENEWAL_STATUS,
  SCHEME_EVENT_STATUS,
  needsActuary,
} from "../src/servicing/endorsements.js";

const NOW = new Date("2026-12-10T10:00:00");
const form = (extra = {}) => ({
  kind: "endorsement",
  type: "SUM_ASSURED",
  coverMode: "plan",
  tier: "Gold",
  effectiveDate: "2026-12-10",
  reason: "Customer asked for more cover",
  ...extra,
});
const passed = (f, extra = {}) => ({
  previewRef: "EPV-1",
  forKey: previewKey(f),
  validUntil: NOW.getTime() + 30 * 60 * 1000,
  ...extra,
});

// ── NS-31: readable labels ─────────────────────────────────────────────────────────────────────

test("NS-31: every endorsement type has a readable label, RIDER and BENEFICIARY included", () => {
  for (const code of ["PAYER", "OWNERSHIP", "SUM_ASSURED", "FREQUENCY", "ADD_LIFE", "REMOVE_LIFE", "REPLACE_LIFE", "CONTACT", "RIDER", "BENEFICIARY"]) {
    const text = typeLabel(code);
    assert.ok(TYPE_LABEL[code], code + " has a label");
    assert.notEqual(text, code, code + " is not shown raw");
    assert.doesNotMatch(text, /^[A-Z_]+$/);
  }
  assert.equal(typeLabel("RIDER"), "Add a rider");
  assert.equal(typeLabel("BENEFICIARY"), "Add a beneficiary");
});

test("NS-31: the server's label wins, and an unknown code is still made readable", () => {
  assert.equal(typeLabel("RIDER", { types: [{ code: "RIDER", label: "Add a rider benefit" }] }), "Add a rider benefit");
  assert.equal(typeLabel("NEW_KIND"), "New kind");
  assert.ok(END_STATUS.SCHEDULED, "a scheduled endorsement has a status label");
});

// ── NS-31: confirm only a matching, unexpired, passed preview ───────────────────────────────────

test("NS-31: Confirm is blocked with no preview (or after a failed one)", () => {
  assert.equal(confirmBlocker(null, form(), NOW), "Preview the change first.");
  assert.equal(confirmBlocker({ forKey: previewKey(form()) }, form(), NOW), "Preview the change first.");
});

test("NS-31: Confirm is allowed for the previewed form and sends the preview reference", () => {
  const f = form();
  const p = passed(f);
  assert.equal(confirmBlocker(p, f, NOW), null);
  const body = confirmBody(f, p);
  assert.equal(body.previewRef, "EPV-1");
  assert.equal(body.tier, "Gold");
  assert.equal(body.kind, undefined);
  assert.equal(body.coverMode, undefined);
});

test("NS-31: changing any field after the preview blocks Confirm until it is previewed again", () => {
  const f = form();
  const p = passed(f);
  assert.match(confirmBlocker(p, { ...f, tier: "Silver" }, NOW), /changed after the preview/);
  assert.match(confirmBlocker(p, { ...f, effectiveDate: "2027-01-01" }, NOW), /changed after the preview/);
  // The reason is not priced, so editing it keeps the preview.
  assert.equal(confirmBlocker(p, { ...f, reason: "Customer asked for more cover today" }, NOW), null);
});

test("NS-31: an expired preview blocks Confirm", () => {
  const f = form();
  assert.match(confirmBlocker(passed(f, { validUntil: NOW.getTime() - 1000 }), f, NOW), /expired/);
});

test("NS-31: expiry is timed from when the preview arrived, not by comparing the server's zone-less clock", () => {
  const f = form();
  // The server's local time can be hours away from the browser's; only validSeconds is used.
  const p = receivedPreview({ previewRef: "EPV-2", expiresAt: "2026-12-10T05:00:00", validSeconds: 1800 }, f, NOW.getTime());
  assert.equal(previewExpired(p, NOW), false);
  assert.equal(confirmBlocker(p, f, NOW), null);
  assert.equal(previewExpired(p, new Date(NOW.getTime() + 1801 * 1000)), true);
  assert.equal(p.forKey, previewKey(f));
});

test("NS-31: a reason is required before confirming", () => {
  const f = form({ reason: "" });
  assert.match(confirmBlocker(passed(f), f, NOW), /reason/);
});

// ── NS-29: product-scoped cover choices ────────────────────────────────────────────────────────

const OPTIONS = {
  product: "Funeral Classic",
  currentPlan: "Bronze",
  plans: [
    { name: "Bronze", coverAmount: 100000, current: true },
    { name: "Silver", coverAmount: 200000 },
    { name: "Gold", coverAmount: 300000 },
  ],
  customCoverAllowed: false,
  loadingPercent: 50,
};

test("NS-29: only the product's own plans are offered, never a hard-coded list or the current plan", () => {
  const c = coverChoices(OPTIONS, "Bronze");
  assert.deepEqual(
    c.plans.map((p) => p.name),
    ["Silver", "Gold"],
  );
  assert.equal(c.custom, false);
  const single = coverChoices({ plans: [{ name: "Standard", current: true }], customCoverAllowed: false }, "Standard");
  assert.equal(single.none, true, "a single-plan product with no custom amount offers nothing");
  assert.deepEqual(coverChoices({ plans: [] }, null).plans, []);
});

test("NS-29: a single-plan product that allows a custom amount offers it with its limits", () => {
  const c = coverChoices({ plans: [{ name: "Standard", current: true }], customCoverAllowed: true, customCoverMin: 5000, customCoverMax: 500000 }, "Standard");
  assert.equal(c.none, false);
  assert.equal(c.custom, true);
  assert.equal(customAmountProblem("", c), "Enter the new sum assured.");
  assert.match(customAmountProblem("1000", c), /at least 5000/);
  assert.match(customAmountProblem("600000", c), /at most 500000/);
  assert.equal(customAmountProblem("250000", c), null);
});

test("NS-29: the body sends a plan or an amount, never both", () => {
  const plan = endorsementBody(form({ amount: "250000" }));
  assert.equal(plan.tier, "Gold");
  assert.equal(plan.amount, undefined);
  const custom = endorsementBody(form({ coverMode: "custom", amount: "250000" }));
  assert.equal(custom.tier, undefined);
  assert.equal(custom.amount, "250000");
});

// ── NS-30: loading kept, honest commission, approvals shown ─────────────────────────────────────

test("NS-30: the comparison keeps the underwriting loading and explains a nil commission", () => {
  const rows = comparisonRows({
    oldSumAssured: 100000,
    newSumAssured: 300000,
    oldPremium: 112.5,
    newPremium: 337.5,
    loadingPercent: 50,
    premiumAdjustment: 0,
    commissionEffect: 0,
    commissionBasis: "No commission effect: no intermediary is assigned to this policy.",
  });
  const loading = rows.find((r) => r.label === "Underwriting loading");
  assert.ok(loading, "the loading is shown");
  assert.match(loading.after, /50% \(kept\)/);
  const commission = rows.find((r) => r.label.startsWith("Commission"));
  assert.equal(commission.after, "BWP 0.00"); // NS-34: with the currency, as on every other screen
  assert.match(commission.note, /no intermediary/);
});

test("NS-30: a cover increase shows underwriting then a second approval, and says nothing changes until then", () => {
  const text = approvalPath({ approvals: ["Underwriting accepts the increased risk", "A second person approves"] });
  assert.match(text, /Underwriting accepts the increased risk, then A second person approves/);
  assert.match(text, /Nothing changes until then/);
  assert.match(approvalPath({ approvals: [], effectiveDate: "2027-01-01" }), /effective 2027-01-01/);
});

// ── NS-27: renewals ────────────────────────────────────────────────────────────────────────────

test("NS-27: a proposed renewal is accepted by servicing, then approved by someone else", () => {
  const proposed = { status: "PROPOSED" };
  assert.deepEqual(renewalActions(proposed, { canManage: true }), ["accept"]);
  assert.deepEqual(renewalActions(proposed, { canManage: false, canApprove: true }), []);
  const accepted = { status: "ACCEPTED", consentRecordedBy: "ops1" };
  assert.deepEqual(renewalActions(accepted, { username: "ops1", canApprove: true }), [], "the recorder cannot approve");
  assert.deepEqual(renewalActions(accepted, { username: "secadmin", canApprove: true }), ["approve", "decline"]);
  for (const s of ["APPROVED", "APPLIED", "CONSENT_EXPIRED", "LAPSED"]) {
    assert.deepEqual(renewalActions({ status: s }, { canManage: true, canApprove: true, username: "x" }), []);
    assert.ok(RENEWAL_STATUS[s], s + " has a label");
  }
});

test("NS-27: acceptance needs evidence and a consent date that is not in the future or after the renewal", () => {
  const renewal = { effectiveDate: "2027-01-01" };
  assert.match(acceptanceProblem({ consentEvidence: "" }, renewal, "2026-12-10"), /accepted/);
  assert.match(acceptanceProblem({ consentEvidence: "Signed form 123", consentGivenOn: "2026-12-11" }, renewal, "2026-12-10"), /future/);
  assert.equal(acceptanceProblem({ consentEvidence: "Signed form 123", consentGivenOn: "2026-12-01" }, renewal, "2026-12-10"), null);
  assert.equal(acceptanceProblem({ consentEvidence: "Signed form 123" }, renewal, "2026-12-10"), null);
});

// ── NS-28: group renewals ──────────────────────────────────────────────────────────────────────

test("NS-28: a large group rate change needs an actuary; a small one does not", () => {
  assert.equal(needsActuary(-60), true);
  assert.equal(needsActuary(25), true);
  assert.equal(needsActuary(10), false);
  assert.equal(needsActuary(""), false);
  assert.equal(needsActuary(-30, 40), false);
  for (const s of ["AWAITING_ACTUARIAL", "SCHEDULED", "APPLIED"]) assert.ok(SCHEME_EVENT_STATUS[s], s + " has a label");
});
