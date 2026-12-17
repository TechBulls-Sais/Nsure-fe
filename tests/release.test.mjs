// Nsure 02 regression tests (NS-02, NS-04, NS-05, NS-06, NS-07, NS-08): what the product studio and the release
// drawer offer. The server enforces the same rules; the screen only shows what the server allows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  blockedReason,
  checklistVerdict,
  configPayload,
  contentVersions,
  coverBasisError,
  defaultEffectiveDate,
  effectiveDateError,
  planChangeRows,
  planChangeSummary,
  rateTableChoices,
  releaseButtons,
  versionLabel,
} from "../src/configuration/release.js";
import { todayIso } from "../src/data.js";

const source = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// ── NS-05: Approve release was never disabled ─────────────────────────────────────────────────

test("NS-05: Approve is disabled, with the server's reason, while the checklist fails", () => {
  const failing = {
    stage: "review",
    passed: false,
    actions: ["approve", "reject", "rollback"],
    permittedActions: ["reject", "rollback"],
    blockedActions: { approve: ["Golden cases: No approved golden case: an actuary must approve at least one"] },
  };
  const b = releaseButtons(failing);
  assert.equal(b.approve.enabled, false);
  assert.match(blockedReason(b, "approve"), /Golden cases/);
  assert.equal(b.reject.enabled, true);
});

test("NS-05: the drawer no longer carries the always-false disabled expression", () => {
  const drawer = source("configuration/ProductRelease.jsx");
  assert.doesNotMatch(drawer, /&&\s*false\}/);
  assert.match(drawer, /disabled=\{!buttons\.approve\.enabled\}/);
  assert.match(drawer, /disabled=\{!buttons\.activate\.enabled\}/);
});

test("NS-05: an older server without permittedActions still never enables Approve on a failing checklist", () => {
  const b = releaseButtons({ passed: false, actions: ["approve", "reject"] });
  assert.equal(b.approve.enabled, false);
  assert.equal(releaseButtons({ passed: true, actions: ["approve"] }).approve.enabled, true);
});

test("NS-05: Approve is enabled only when the server permits it for this user", () => {
  const passing = { stage: "review", passed: true, readyToApprove: true, actions: ["approve", "reject"], permittedActions: ["approve", "reject"], blockedActions: {} };
  assert.equal(releaseButtons(passing).approve.enabled, true);
  const maker = { ...passing, permittedActions: [], blockedActions: { approve: ["You made the current version of CFG-009, so another user does this."] } };
  assert.equal(releaseButtons(maker).approve.enabled, false);
  assert.match(blockedReason(releaseButtons(maker), "approve"), /You made/);
});

// ── NS-04: checklist said "passes" while sign-offs it did not list refused activation ─────────

test("NS-04: an approved release with sign-offs outstanding does not pass and names them", () => {
  const approved = {
    stage: "approved",
    passed: false,
    readyToActivate: false,
    missing: ["Functional sign-offs: Finance has not signed off yet. Legal has not signed off yet."],
    actions: ["signoff", "reject"],
    permittedActions: ["reject"],
    blockedActions: { activate: ["Functional sign-offs: Finance has not signed off yet."], signoff: ["Finance: Needs the Finance sign-off permission."] },
  };
  assert.equal(checklistVerdict(approved), "Activation needs: Functional sign-offs.");
  assert.doesNotMatch(checklistVerdict(approved), /passes/);
  const b = releaseButtons(approved);
  assert.equal(b.activate.enabled, false);
  assert.match(blockedReason(b, "activate"), /Finance/);
});

test("NS-04: in review, the verdict lists what approval still needs", () => {
  const c = { stage: "review", passed: false, missing: ["Golden cases: none approved", "Change to the plan on sale: needs an impact review"] };
  assert.equal(checklistVerdict(c), "Approval needs: Golden cases, Change to the plan on sale.");
  assert.match(checklistVerdict({ stage: "approved", passed: true, missing: [] }), /Everything activation needs/);
});

// ── NS-02: release silently changed Bronze's cover ─────────────────────────────────────────────

const bronzeChange = {
  product: "Family Funeral",
  plan: "Bronze",
  existingPlan: true,
  baselineRevision: 1,
  active: { cover: 25000, premium: 105, frequency: "Monthly", rateTable: "RT-00001", rateVersion: "RT-00001-v1" },
  proposed: { cover: 300000, premium: 15, frequency: "Monthly", rateTable: "RT-00001", rateVersion: "RT-00001-v1" },
  changes: ["Bronze cover BWP 25,000 → BWP 300,000", "Bronze premium BWP 105 → BWP 15"],
  issuedPolicies: 4,
  requiresReview: true,
  reviewed: false,
  review: null,
};

test("NS-02: the drawer compares the plan on sale with the release, term by term", () => {
  const rows = planChangeRows(bronzeChange, "BWP");
  const cover = rows.find((r) => r.label === "Cover");
  assert.equal(cover.active, "BWP 25,000");
  assert.equal(cover.proposed, "BWP 300,000");
  assert.equal(cover.changed, true);
  assert.equal(rows.find((r) => r.label === "Rates").changed, false);
  assert.match(planChangeSummary(bronzeChange), /impact review/);
  assert.match(planChangeSummary(bronzeChange), /4 issued policies keep their terms/);
});

test("NS-02: a reviewed change names the reviewer; a new plan changes nothing on sale", () => {
  assert.match(planChangeSummary({ ...bronzeChange, reviewed: true, review: { reviewedBy: "admin" } }), /Impact reviewed by admin/);
  const fresh = { product: "QA Term Shield", plan: "Standard", existingPlan: false, active: null, proposed: { cover: 500000, premium: 420, frequency: "Monthly" }, changes: [] };
  assert.match(planChangeSummary(fresh), /new plan/);
  assert.equal(planChangeRows(fresh).every((r) => !r.changed), true);
});

test("NS-02: the impact review button follows the server (maker is refused with a reason)", () => {
  const c = { stage: "review", actions: ["approve", "reject"], permittedActions: ["reject"], blockedActions: { impactReview: ["You made the current version of CFG-007, so another user does this."], approve: ["Change to the plan on sale: needs review"] } };
  const b = releaseButtons(c);
  assert.equal(b.impactReview.enabled, false);
  assert.match(blockedReason(b, "impactReview"), /You made/);
});

test("NS-02: a cover the rate table was not priced for is flagged before saving", () => {
  const rt1 = { ref: "RT-00001", product: "Family Funeral", plan: "Bronze", coverBasis: [25000] };
  assert.match(coverBasisError(rt1, 300000), /RT-00001 is priced for cover of 25,000/);
  assert.equal(coverBasisError(rt1, 25000), "");
  assert.equal(coverBasisError(null, 300000), "");
});

// ── NS-07: rate table of a different product accepted on save ─────────────────────────────────

test("NS-07: the rate table picker offers only the plan's own tables", () => {
  const tables = [
    { ref: "RT-00001", product: "Family Funeral", plan: "Bronze", coverBasis: [25000] },
    { ref: "RT-00002", product: "Family Funeral", plan: "Silver", coverBasis: [50000] },
    { ref: "RT-00004", product: "Individual Credit", plan: "Bronze", coverBasis: [90000] },
  ];
  assert.deepEqual(rateTableChoices(tables, "Family Funeral", "Bronze").map((t) => t.ref), ["RT-00001"]);
  assert.deepEqual(rateTableChoices(tables, "QA Term Shield", "").map((t) => t.ref), []);
  const form = source("ProductConfig.jsx");
  assert.match(form, /rateTableChoices\(rateTables/);
  assert.doesNotMatch(form, /placeholder="RT-00001"/);
});

// ── NS-06: effective date hard-coded to 2026-10-01 ──────────────────────────────────────────────

test("NS-06: a new configuration starts on today's business date, not a fixed date", () => {
  assert.equal(defaultEffectiveDate("2026-12-07"), "2026-12-07");
  assert.equal(defaultEffectiveDate(), todayIso());
  assert.doesNotMatch(source("ProductConfig.jsx"), /2026-10-01/);
});

test("NS-06: a new or changed effective date in the past is refused; an unchanged saved one is kept", () => {
  const today = "2026-12-07";
  assert.match(effectiveDateError("2026-10-01", { today }), /cannot be in the past/);
  assert.equal(effectiveDateError("2026-12-07", { today }), "");
  assert.equal(effectiveDateError("2027-01-01", { today }), "");
  assert.equal(effectiveDateError("2026-10-01", { today, previous: "2026-10-01" }), "");
  assert.match(effectiveDateError("", { today }), /Choose/);
});

// ── NS-08: version increased on every lifecycle step ────────────────────────────────────────────

test("NS-08: a save names the version it was made on and never invents the next one", () => {
  const body = configPayload({ id: "CFG-005", name: " QA Direct Shield ", version: 3, cover: 300000 }, "In review");
  assert.equal(body.expectedVersion, 3);
  assert.equal(body.version, undefined);
  assert.equal(body.name, "QA Direct Shield");
  assert.equal(body.status, "In review");
  const created = configPayload({ id: null, name: "New", version: 1 }, "Draft");
  assert.equal(created.expectedVersion, undefined);
});

test("NS-08: list, drawer and history show one content version with its status changes", () => {
  assert.equal(versionLabel(1), "v1");
  const history = [
    { version: 1, status: "Active", savedBy: "admin" },
    { version: 1, status: "Approved", savedBy: "admin" },
    { version: 1, status: "In review", savedBy: "configurator" },
    { version: 1, status: "Draft", savedBy: "configurator" },
  ];
  const versions = contentVersions(history);
  assert.equal(versions.length, 1);
  assert.deepEqual(versions[0].statuses, ["Draft", "In review", "Approved", "Active"]);
  assert.doesNotMatch(source("ProductConfig.jsx"), /\(editing\.version \|\| 1\) \+ 1/);
});

// ── SCRUM-48: a new product's plan priced from a table created before its release ───────────────

test("SCRUM-48: a table for an unreleased plan is offered only to the configuration it was created for", () => {
  const tables = [
    { ref: "RT-00001", product: "Family Funeral", plan: "Bronze" },
    { ref: "RT-00009", product: "QA Individual Shield", plan: "Classic", unreleasedConfiguration: "CFG-004" },
  ];
  assert.deepEqual(rateTableChoices(tables, "QA Individual Shield", "Classic", "CFG-004").map((t) => t.ref), ["RT-00009"]);
  assert.deepEqual(rateTableChoices(tables, "QA Individual Shield", "Classic", "CFG-005").map((t) => t.ref), []);
  // Another plan's table still is not offered.
  assert.deepEqual(rateTableChoices(tables, "Family Funeral", "Bronze", "CFG-004").map((t) => t.ref), ["RT-00001"]);
  assert.match(source("ProductConfig.jsx"), /editing\.plan, editing\.id\)/);
});
