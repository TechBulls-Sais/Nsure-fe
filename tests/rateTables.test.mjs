// Nsure 03 regression tests (NS-09, NS-10, NS-11): what the rate table screens offer. The server enforces the same
// rules; the screen only shows what the server allows and never sends a typed notice date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  approveBody,
  createPayload,
  createProblems,
  creatablePlanLabel,
  creatablePlans,
  earliestEffective,
  effectiveError,
  listStatus,
  noticeError,
  versionButtons,
  workflowHint,
} from "../src/rating/rateWorkflow.js";

const source = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// ── NS-11: the author was offered Approve and then got 403 ─────────────────────────────────────

test("NS-11: the author sees Approve disabled with the server's reason", () => {
  const authored = {
    status: "PENDING_APPROVAL",
    createdBy: "actuary",
    permittedActions: ["reject", "recordNotice"],
    blockedActions: { approve: "You authored or submitted this rate version, so a second approver must action it." },
  };
  const b = versionButtons(authored, { username: "actuary" });
  assert.equal(b.approve.enabled, false);
  assert.match(b.approve.reason, /second approver/);
  assert.equal(b.reject.enabled, true);
  assert.match(workflowHint(b), /second approver/);
});

test("NS-11: another approver sees Approve enabled", () => {
  const b = versionButtons({ status: "PENDING_APPROVAL", permittedActions: ["approve", "reject"], blockedActions: {} });
  assert.equal(b.approve.enabled, true);
  assert.equal(workflowHint(b), "");
});

test("NS-11: an older server without permittedActions still blocks the author's own approval", () => {
  const can = (code) => code === "PUBLISH_RATE_TABLE";
  const own = versionButtons({ status: "PENDING_APPROVAL", submittedBy: "Actuary" }, { can, username: "actuary" });
  assert.equal(own.approve.enabled, false);
  const other = versionButtons({ status: "PENDING_APPROVAL", createdBy: "configurator" }, { can, username: "admin" });
  assert.equal(other.approve.enabled, true);
});

test("NS-11: an action the server neither permits nor blocks is not shown", () => {
  const b = versionButtons({ status: "SCHEDULED", permittedActions: [], blockedActions: { cancel: "Needs rate.publish." } });
  assert.equal(b.approve, undefined);
  assert.equal(b.cancel.enabled, false);
});

test("NS-11: the workflow bar takes every button from versionButtons, not from canPublish alone", () => {
  const page = source("RateTables.jsx");
  assert.match(page, /versionButtons\(shown/);
  assert.match(page, /disabled=\{Boolean\(busy\) \|\| !buttons\.approve\.enabled\}/);
  assert.doesNotMatch(page, /shown\.status === "PENDING_APPROVAL" && canPublish &&/);
});

// ── NS-10: notice could be back-dated by typing 'Written notice issued on' ─────────────────────

test("NS-10: the approval body never carries a notice date", () => {
  assert.deepEqual(approveBody({ effectiveFrom: "2027-03-09", overrideReason: "x" }), { effectiveFrom: "2027-03-09" });
  assert.deepEqual(approveBody({ effectiveFrom: "2027-03-09", overrideReason: " why ", breakGlass: true }), {
    effectiveFrom: "2027-03-09",
    overrideReason: "why",
  });
  const page = source("RateTables.jsx");
  assert.doesNotMatch(page, /noticeIssuedAt/);
  assert.doesNotMatch(page, /Written notice issued on/);
});

test("NS-10: the earliest effective date comes from the recorded notice", () => {
  const today = "2026-12-09";
  const noNotice = { reRate: true, earliestEffectiveFrom: "", noticeDays: 90 };
  assert.equal(earliestEffective(noNotice, today), "");
  assert.match(effectiveError(today, noNotice, today), /Record the written notice/);
  const noticed = { reRate: true, earliestEffectiveFrom: "2027-03-09", noticeDays: 90 };
  assert.match(effectiveError("2027-03-08", noticed, today), /90 days' written notice: choose 2027-03-09/);
  assert.equal(effectiveError("2027-03-09", noticed, today), "");
  assert.equal(effectiveError(today, { reRate: false }, today), "");
  assert.match(effectiveError("2026-12-08", { reRate: false }, today), /past/);
});

test("NS-10: a notice cannot predate the rates or be dated in the future", () => {
  const version = { contentAt: "2026-12-09T10:15:00", createdAt: "2026-12-01T09:00:00" };
  const today = "2026-12-09";
  assert.match(noticeError({ evidenceRef: "LTR-1", issuedOn: "2026-09-01" }, version, today), /predates/);
  assert.match(noticeError({ evidenceRef: "LTR-1", issuedOn: "2026-12-10" }, version, today), /after today/);
  assert.match(noticeError({ evidenceRef: "x", issuedOn: today }, version, today), /3 to 60/);
  assert.equal(noticeError({ evidenceRef: "LTR-1", issuedOn: today }, version, today), "");
});

// ── NS-09: there was no way to create a rate table ─────────────────────────────────────────────

test("NS-09: only plans without a rate table can get a new one", () => {
  const products = [
    { name: "Family Funeral", tiers: [{ name: "Bronze", cover: 25000, lives: [{ lifeType: "Main Insured" }] }] },
    {
      name: "QA Term Shield",
      tiers: [{ name: "Standard", cover: 100000, lives: [{ lifeType: "Main Insured" }, { lifeType: "Spouse" }] }],
    },
  ];
  const tables = [{ product: "Family Funeral", plan: "Bronze" }];
  assert.deepEqual(creatablePlans(products, tables), [
    { key: "QA Term Shield\u0000Standard", product: "QA Term Shield", plan: "Standard", cover: 100000, lives: ["Main Insured", "Spouse"] },
  ]);
});

test("NS-09: the create form checks bands, decimals and covers before sending", () => {
  const form = {
    product: "QA Term Shield",
    plan: "Standard",
    coverBasis: "100000",
    mode: "grid",
    lifeTypes: ["Main Insured", "Spouse"],
    cover: {},
    bands: [
      { key: "a", ageFrom: "18", ageTo: "40", premiums: { "Main Insured": "42.505", Spouse: "30" } },
      { key: "b", ageFrom: "35", ageTo: "65", premiums: { "Main Insured": "96.25" } },
    ],
  };
  const problems = createProblems(form);
  assert.ok(problems.some((p) => /at most two decimals/.test(p)));
  assert.ok(problems.some((p) => /overlaps/.test(p)));
  assert.ok(problems.some((p) => /Spouse: enter a cover amount/.test(p)));
  assert.match(createProblems({ ...form, coverBasis: "" }).join("\n"), /main insured cover/);
});

test("NS-09: the create payload prices the main insured for the cover basis and carries life types", () => {
  const form = {
    product: "QA Term Shield",
    plan: "Standard",
    coverBasis: "100000",
    mode: "grid",
    lifeTypes: ["Main Insured", "Spouse"],
    cover: { Spouse: "50000" },
    bands: [
      { key: "a", ageFrom: "18", ageTo: "39", premiums: { "Main Insured": "42.50", Spouse: "30" } },
      { key: "b", ageFrom: "40", ageTo: "65", premiums: { "Main Insured": "96.25" } },
    ],
  };
  assert.deepEqual(createProblems(form), []);
  assert.deepEqual(createPayload(form, "BWP"), {
    product: "QA Term Shield",
    plan: "Standard",
    currency: "BWP",
    coverBasis: 100000,
    rows: [
      { lifeType: "Main Insured", ageFrom: 18, ageTo: 39, coverAmount: 100000, monthlyPremium: 42.5 },
      { lifeType: "Spouse", ageFrom: 18, ageTo: 39, coverAmount: 50000, monthlyPremium: 30 },
      { lifeType: "Main Insured", ageFrom: 40, ageTo: 65, coverAmount: 100000, monthlyPremium: 96.25 },
    ],
  });
  const csv = createPayload({ ...form, mode: "csv", csv: "product_code,plan,..." }, "BWP");
  assert.equal(csv.csv, "product_code,plan,...");
  assert.equal(csv.rows, undefined);
});

test("NS-09: the list says a new table is only a draft, and the page posts to the create endpoint", () => {
  assert.equal(listStatus({ version: "", latestStatus: "DRAFT" }), "None published · draft");
  assert.equal(listStatus({ version: "v1", active: true }), "v1 · Published");
  const page = source("RateTables.jsx");
  assert.match(page, /request\(session, "\/admin\/rate-tables", \{\s*method: "POST"/);
  assert.match(page, /can\(profile, "CREATE_RATE_TABLE"\)/);
});

// ── SCRUM-48: no way to create the first rate table of a new individual product ─────────────────

test("SCRUM-48: the plan of an unreleased configuration may be rate-priced before its release", () => {
  const products = [{ name: "Family Funeral", tiers: [{ name: "Bronze", cover: 25000, lives: [] }] }];
  const tables = [{ product: "Family Funeral", plan: "Bronze" }];
  const configs = [
    // CFG-004: a new individual product and plan, not released.
    { id: "CFG-004", name: "QA Individual Shield", sellsAs: "QA Individual Shield", sellsAsPlan: "Classic",
      cover: 500000, minAge: 18, maxAge: 65, published: false },
    // Released: its plan is on sale, so it is offered (or not) as a catalogue plan.
    { id: "CFG-001", name: "Family Funeral", sellsAs: "Family Funeral", sellsAsPlan: "Bronze", cover: 25000, published: true },
    // A draft change to a plan on sale: that plan's own table applies.
    { id: "CFG-007", name: "Family Funeral", sellsAs: "Family Funeral", sellsAsPlan: "Bronze", cover: 25000, published: false },
  ];
  const plans = creatablePlans(products, tables, configs);
  assert.deepEqual(plans, [
    {
      key: "QA Individual Shield\u0000Classic\u0000CFG-004",
      product: "QA Individual Shield",
      plan: "Classic",
      cover: 500000,
      lives: ["Main Insured"],
      configuration: "CFG-004",
      ages: [18, 65],
    },
  ]);
  assert.equal(creatablePlanLabel(plans[0]), "QA Individual Shield – Classic · not released yet (CFG-004)");
  // Once it has a table, it is not offered again.
  assert.deepEqual(creatablePlans(products, [...tables, { product: "QA Individual Shield", plan: "Classic" }], configs), []);
  // The request names the configuration the table prices.
  const body = createPayload(
    {
      product: "QA Individual Shield",
      plan: "Classic",
      configuration: "CFG-004",
      coverBasis: "500000",
      mode: "grid",
      lifeTypes: ["Main Insured"],
      bands: [{ ageFrom: "18", ageTo: "65", premiums: { "Main Insured": "42.50" } }],
    },
    "BWP",
  );
  assert.equal(body.configuration, "CFG-004");
  assert.equal(body.rows[0].coverAmount, 500000);
  assert.equal(createPayload({ product: "P", plan: "S", coverBasis: "1", mode: "grid" }, "BWP").configuration, undefined);
  const screen = source("RateTables.jsx");
  assert.match(screen, /\/portfolio\/product-configs/);
  assert.match(screen, /unreleasedConfiguration/);
});
