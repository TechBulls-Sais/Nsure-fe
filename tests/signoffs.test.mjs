// Nsure 01 regression tests (NS-03): what the release drawer offers for functional sign-offs. The server enforces the
// same rules (distinct signers, never the maker or approver); the screen only shows what the server allows.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canActivateRelease,
  canSignOff,
  functionLabel,
  policyProposal,
  policyScopeLabel,
  signableFunctions,
  signOffPayload,
  signOffRows,
  signOffSummary,
} from "../src/configuration/signoffs.js";

const fn = (function_, extra = {}) => ({
  function: function_,
  permission: "SIGN_OFF_" + function_,
  required: true,
  decision: null,
  signedBy: null,
  eligibleUsers: [],
  roles: [functionLabel(function_) + " Sign-off"],
  youCanSign: false,
  youCannotSignBecause: null,
  ...extra,
});

// CFG-005 as the report found it: approved by admin; admin is offered nothing to sign.
const approvedByAdmin = {
  enforced: true,
  revisionStatus: "OPEN",
  approvedBy: "admin",
  madeBy: "configurator",
  outstanding: ["FINANCE", "LEGAL", "COMMERCIAL"],
  blockers: [
    { code: "MISSING_SIGNOFF", function: "FINANCE", message: "Finance has not signed off yet." },
    { code: "MISSING_SIGNOFF", function: "LEGAL", message: "Legal has not signed off yet." },
    { code: "MISSING_SIGNOFF", function: "COMMERCIAL", message: "Commercial has not signed off yet." },
  ],
  allowedActions: [],
  functions: [
    fn("FINANCE", { eligibleUsers: ["finance.signoff"], youCannotSignBecause: "You approved CFG-005, so you cannot also sign it off (independent sign-off)." }),
    fn("LEGAL", { eligibleUsers: ["legal.signoff"] }),
    fn("COMMERCIAL", { eligibleUsers: ["commercial.signoff"] }),
  ],
};

test("the approver is offered no sign-off and no Activate while sign-offs are outstanding", () => {
  assert.deepEqual(signableFunctions(approvedByAdmin), []);
  assert.equal(canSignOff(approvedByAdmin, "FINANCE"), false);
  const checklist = { actions: ["signoff", "reject"], signOffs: approvedByAdmin };
  assert.equal(canActivateRelease(checklist), false);
  const finance = signOffRows(approvedByAdmin).find((r) => r.function === "FINANCE");
  assert.equal(finance.state, "Outstanding");
  assert.match(finance.waitingFor, /finance\.signoff/);
  assert.match(finance.youCannotSignBecause, /You approved/);
  assert.equal(signOffSummary(approvedByAdmin), "Waiting for Finance, Legal, Commercial sign-off.");
});

test("a function's signatory is offered only their own function", () => {
  const forFinance = { ...approvedByAdmin, allowedActions: ["SIGN_OFF_FINANCE"] };
  assert.deepEqual(signableFunctions(forFinance), ["FINANCE"]);
  assert.equal(canSignOff(forFinance, "LEGAL"), false);
});

test("Activate appears only when the server allows it for this user", () => {
  const complete = { ...approvedByAdmin, outstanding: [], blockers: [], allowedActions: [] };
  // Sign-offs complete, but this user signed one of them: the server leaves ACTIVATE out.
  assert.equal(canActivateRelease({ actions: ["activate", "reject"], signOffs: complete }), false);
  assert.equal(canActivateRelease({ actions: ["activate", "reject"], signOffs: { ...complete, allowedActions: ["ACTIVATE"] } }), true);
  // An installation with the sign-offs switched off keeps the old behaviour; no Activate outside its step.
  assert.equal(canActivateRelease({ actions: ["activate"], signOffs: { enforced: false, allowedActions: [] } }), true);
  assert.equal(canActivateRelease({ actions: ["withdraw"], signOffs: { ...complete, allowedActions: ["ACTIVATE"] } }), false);
});

test("given, rejected and not-required functions read as such", () => {
  const status = {
    ...approvedByAdmin,
    outstanding: [],
    blockers: [{ code: "REJECTED", function: "LEGAL", message: "Legal rejected the release (legal.signoff: wording). Return it to draft." }],
    functions: [
      fn("FINANCE", { decision: "APPROVED", signedBy: "finance.signoff", signedAt: "2026-12-08T10:00:00" }),
      fn("LEGAL", { decision: "REJECTED", signedBy: "legal.signoff", note: "wording" }),
      fn("COMMERCIAL", { required: false }),
    ],
  };
  const rows = signOffRows(status);
  assert.deepEqual(rows.map((r) => r.state), ["Signed off", "Rejected", "Not required"]);
  assert.equal(rows[0].by, "finance.signoff");
  assert.match(signOffSummary(status), /Legal rejected/);
  assert.equal(signOffSummary({ ...status, blockers: [{ code: "MANIFEST_CHANGED", message: "Something changed since approval" }] }), "Something changed since approval");
  assert.equal(signOffSummary({ enforced: true, revisionStatus: "RELEASED" }), "Signed off and released.");
});

test("nobody eligible says why (the maker and the approver cannot sign)", () => {
  const status = { ...approvedByAdmin, functions: [fn("FINANCE", { eligibleUsers: [] })] };
  assert.match(signOffRows(status)[0].waitingFor, /maker and the approver cannot sign/);
});

test("a rejection needs a reason; an approval does not", () => {
  assert.throws(() => signOffPayload("LEGAL", "REJECTED", "  "), /Say why Legal rejects/);
  assert.deepEqual(signOffPayload("LEGAL", "REJECTED", " Missing clause "), { function: "LEGAL", decision: "REJECTED", note: "Missing clause" });
  assert.deepEqual(signOffPayload("FINANCE", "APPROVED", ""), { function: "FINANCE", decision: "APPROVED", note: undefined });
});

test("a requirement change names its scope, at least one function and a reason", () => {
  assert.throws(() => policyProposal({ scopeType: "PRODUCT", scopeValue: "Family Funeral", functions: [], reason: "x" }), /At least one function/);
  assert.throws(() => policyProposal({ scopeType: "PRODUCT", scopeValue: "", functions: ["FINANCE"], reason: "x" }), /Name the product/);
  assert.throws(() => policyProposal({ scopeType: "PRODUCT", scopeValue: "Family Funeral", functions: ["FINANCE"], reason: "" }), /Say why/);
  assert.deepEqual(policyProposal({ scopeType: "DEFAULT", scopeValue: "ignored", functions: ["LEGAL", "FINANCE", "BOGUS"], reason: " Tighten " }), {
    scopeType: "DEFAULT",
    scopeValue: "*",
    functions: ["FINANCE", "LEGAL"],
    reason: "Tighten",
  });
  assert.equal(policyScopeLabel({ scopeType: "DEFAULT", scopeValue: "*" }), "Every product (default)");
  assert.equal(policyScopeLabel({ scopeType: "DOMAIN", scopeValue: "Individual Life" }), "Domain Individual Life");
});
