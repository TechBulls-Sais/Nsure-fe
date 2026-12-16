// Nsure 09 regression tests (NS-23 to NS-26): what the claim screen offers. The server enforces every rule; these check
// the screen reads its answer (claim.authority) and never offers what it would refuse.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  approvalLimit,
  assessmentBody,
  assessmentProblem,
  blockedReason,
  decisionAmount,
  evidenceGate,
  fourEyesNote,
  mayDo,
  payeeSourceLabel,
  payeeVerification,
} from "../src/claims/claimActions.js";

const payee = { name: "Lesego Kgosi", payoutMethod: "Bank Account", accountRef: "62001234", verified: false };

// CLM-0844 as the report found it: a BWP 750,000 death claim with 0 of 2 documents, payee entered by the assessor.
const clm0844 = {
  id: "CLM-0844",
  status: "Recommended",
  actions: ["approve", "refer-up", "reject"],
  payee: { ...payee, source: "Entered by Assessor" },
  payeeChangedBy: "assessor",
  recommendedBy: "assessor",
  recommendedAmount: 750000,
  evidenceWaiverCeiling: 10000,
  evidence: [
    { documentType: "Death certificate", mandatory: true, received: false },
    { documentType: "Claimant ID", mandatory: true, received: false },
  ],
  authority: {
    myActions: ["refer-up", "reject"],
    blocked: { approve: "The payout of BWP 750,000.00 is above your approval limit of BWP 50,000.00." },
    approves: true,
    approvalLimit: 50000,
    decisionAmount: 750000,
  },
};

test("NS-23: the assessor who entered the payee cannot verify it; someone else can", () => {
  assert.deepEqual(payeeVerification(clm0844, "assessor"), {
    canVerify: false,
    reason: "You entered these details, so someone else verifies them.",
  });
  assert.deepEqual(payeeVerification(clm0844, "Assessor"), payeeVerification(clm0844, "assessor"));
  assert.deepEqual(payeeVerification(clm0844, "assessor2"), { canVerify: true, reason: null });
  assert.equal(payeeVerification({ ...clm0844, payee: { ...payee, verified: true } }, "assessor2").canVerify, false);
  assert.equal(payeeVerification({ payee: { name: "X" } }, "assessor2").canVerify, false);
});

test("NS-23: the payee source names the person, not 'Assessor'", () => {
  assert.equal(payeeSourceLabel(clm0844), "Entered by assessor");
  assert.equal(payeeSourceLabel({ payee: { source: "Registered Beneficiary" } }), "Registered Beneficiary");
});

test("NS-23: an undecided claim never reads as 'four-eyes control was off'", () => {
  assert.equal(fourEyesNote({ ...clm0844, fourEyesApplied: false, adjudicatedBy: "" }), null);
  assert.equal(fourEyesNote({ status: "Approved", adjudicatedBy: "admin", fourEyesApplied: true }), "four-eyes applied");
  assert.equal(
    fourEyesNote({ status: "Approved", adjudicatedBy: "admin", fourEyesApplied: false, fourEyesOverrideReason: "x" }),
    "four-eyes overridden (break-glass)",
  );
  assert.equal(fourEyesNote({ status: "Rejected", adjudicatedBy: "admin", fourEyesApplied: false }), null);
});

test("NS-24: 750,000 with 0 of 2 documents is blocked; a small payout may be waived with a reason", () => {
  const large = evidenceGate(clm0844, 750000);
  assert.equal(large.blocking, true);
  assert.equal(large.waivable, false);
  assert.deepEqual(large.missing, ["Death certificate", "Claimant ID"]);
  const small = evidenceGate(clm0844, 10000);
  assert.equal(small.blocking, false);
  assert.equal(small.waivable, true);
  const onFile = evidenceGate({ ...clm0844, evidence: [{ documentType: "Death certificate", mandatory: true, received: true }] }, 750000);
  assert.equal(onFile.blocking, false);
  assert.equal(onFile.waivable, false);
});

test("NS-24: the approver is not offered the payout release", () => {
  const approved = {
    ...clm0844,
    status: "Approved",
    actions: ["pay", "reopen"],
    adjudicatedBy: "admin",
    authority: { myActions: ["reopen"], blocked: { pay: "You approved CLM-0844, so someone else releases its payout." } },
  };
  assert.equal(mayDo(approved, "pay"), false);
  assert.match(blockedReason(approved, "pay"), /someone else releases/);
  assert.equal(mayDo({ ...approved, authority: { myActions: ["pay"], blocked: {} } }, "pay"), true);
});

test("NS-25: a recommendation needs a note and an amount within the most payable", () => {
  assert.match(assessmentProblem("", 1000, 25000), /assessment note/);
  assert.match(assessmentProblem("ok", 1000, 25000), /at least 10/);
  assert.match(assessmentProblem("Checked the certificate and ID", "", 25000), /amount you recommend/);
  assert.match(assessmentProblem("Checked the certificate and ID", 0, 25000), /greater than zero/);
  assert.match(assessmentProblem("Checked the certificate and ID", 30000, 25000), /at most/);
  assert.equal(assessmentProblem("Checked the certificate and ID", 25000, 25000), null);
  assert.deepEqual(assessmentBody("  Checked the certificate and ID ", "25000"), {
    note: "Checked the certificate and ID",
    recommendedAmount: 25000,
  });
});

test("NS-25: a claim that can only be rejected offers no recommendation", () => {
  // CLM-0843: Premiums Paid failed; the server leaves assess out of the actions.
  const clm0843 = { status: "Under Review", actions: ["request-evidence", "reject"], authority: { myActions: ["reject"] } };
  assert.equal(mayDo(clm0843, "assess"), false);
});

test("NS-26: the approval limit is known before confirming, and the decision is on the recommended amount", () => {
  assert.equal(decisionAmount(clm0844, "", 25000), 750000);
  assert.equal(decisionAmount(clm0844, "20000", 25000), 20000);
  assert.equal(decisionAmount({ authority: {} }, "", 25000), 25000);
  assert.deepEqual(approvalLimit(clm0844, 750000), {
    unlimited: false,
    limit: 50000,
    amount: 750000,
    basis: "payout",
    within: false,
  });
  // No partial approval: typing an amount within the limit does not make a BWP 750,000 recommendation approvable.
  assert.deepEqual(approvalLimit(clm0844, 40000), {
    unlimited: false,
    limit: 50000,
    amount: 750000,
    basis: "recommended",
    within: false,
  });
  assert.equal(approvalLimit({ ...clm0844, recommendedAmount: 30000 }, 20000).within, true);
  assert.equal(approvalLimit({ ...clm0844, recommendedAmount: 30000, referredLimit: 90000 }, 20000).basis, "referred");
  assert.equal(approvalLimit({ authority: { approves: true, approvalLimit: null } }, 750000).unlimited, true);
  assert.equal(approvalLimit({ authority: { approves: false } }, 750000), null);
  assert.equal(mayDo(clm0844, "refer-up"), true);
  assert.equal(mayDo(clm0844, "approve"), false);
});
