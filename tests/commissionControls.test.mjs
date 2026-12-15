// Nsure 04 (NS-01, NS-12, NS-21, NS-22): what the Distribution screens offer and send for commission rules,
// channel exceptions and commission payments. The server enforces the same rules; these keep the screen honest.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assignmentBody,
  assignmentState,
  batchRelease,
  chosenProduct,
  needsChannelException,
  paymentBody,
  paymentReference,
  ruleBody,
  ruleDecision,
  ruleProblems,
  ruleProductChoices,
  ruleState,
  statementActions,
} from "../src/distribution/commissionControls.js";

const TODAY = "2026-12-15";
const who = (username, ...permissions) => ({ username, permissions });

const OPTIONS = [
  { kind: "LIVE", product: "Term Life" },
  {
    kind: "DRAFT",
    product: "QA Broker Shield",
    configRef: "CFG-005",
    configStatus: "Draft",
    intermediated: true,
    label: "QA Broker Shield (CFG-005, Draft)",
  },
  { kind: "DRAFT", product: "QA Direct Shield", configRef: "CFG-006", configStatus: "Draft", intermediated: false },
];

test("NS-01: a product not released yet can be chosen by its configuration", () => {
  const choices = ruleProductChoices(OPTIONS);
  assert.deepEqual(
    choices.live.map((c) => c.value),
    ["live:Term Life"],
  );
  assert.deepEqual(
    choices.drafts.map((c) => c.value),
    ["draft:CFG-005", "draft:CFG-006"],
  );
  assert.match(chosenProduct(choices, "draft:CFG-005").note, /activates when CFG-005 is released/);
  assert.match(chosenProduct(choices, "draft:CFG-006").note, /Not sold through the broker portal/);
  assert.equal(chosenProduct(choices, ""), null);
});

test("NS-01: a draft rule is sent by configuration reference, a live one by product, never both", () => {
  const choices = ruleProductChoices(OPTIONS);
  const form = {
    choice: "draft:CFG-005",
    intermediaryType: "BROKER",
    initialRatePercent: 15,
    renewalRatePercent: "5",
    effectiveFrom: TODAY,
    reason: "  launch rates ",
  };
  assert.deepEqual(ruleBody(form, choices), {
    intermediaryType: "BROKER",
    initialRatePercent: "15",
    renewalRatePercent: "5",
    effectiveFrom: TODAY,
    configRef: "CFG-005",
    reason: "launch rates",
  });
  const live = ruleBody({ ...form, choice: "live:Term Life", reason: "" }, choices);
  assert.equal(live.product, "Term Life");
  assert.equal(live.configRef, undefined);
  assert.equal(live.reason, undefined);
});

test("NS-12: a rule cannot be proposed back-dated or with impossible rates", () => {
  const ok = { choice: "live:Term Life", initialRatePercent: "10", renewalRatePercent: "2", effectiveFrom: TODAY };
  assert.deepEqual(ruleProblems(ok, TODAY), []);
  assert.match(ruleProblems({ ...ok, effectiveFrom: "2026-01-01" }, TODAY).join(" "), /before today/);
  assert.match(ruleProblems({ ...ok, initialRatePercent: "" }, TODAY).join(" "), /First-premium rate is required/);
  assert.match(ruleProblems({ ...ok, renewalRatePercent: "101" }, TODAY).join(" "), /between 0 and 100/);
  assert.match(ruleProblems({ ...ok, choice: "" }, TODAY).join(" "), /Choose a product/);
});

test("NS-12: the proposer cannot approve their own rule, and a lapsed start can only be rejected", () => {
  const rule = { status: "PENDING_APPROVAL", createdBy: "distribution", effectiveFrom: TODAY };
  assert.deepEqual(ruleDecision(rule, who("distribution", "MANAGE_DISTRIBUTION", "APPROVE_COMMISSION_RULE"), TODAY), {
    approve: false,
    reject: false,
    hint: "Needs another approver",
  });
  assert.equal(ruleDecision(rule, who("admin", "MANAGE_DISTRIBUTION"), TODAY).approve, false);
  assert.deepEqual(ruleDecision(rule, who("finance", "APPROVE_COMMISSION_RULE"), TODAY), {
    approve: true,
    reject: true,
    hint: null,
  });
  const lapsed = ruleDecision({ ...rule, effectiveFrom: "2026-12-01" }, who("finance", "APPROVE_COMMISSION_RULE"), TODAY);
  assert.equal(lapsed.approve, false);
  assert.equal(lapsed.reject, true);
  assert.equal(ruleDecision({ ...rule, status: "ACTIVE" }, who("finance", "APPROVE_COMMISSION_RULE"), TODAY).approve, false);
});

test("NS-01/NS-12: rule states name what the rule is waiting for", () => {
  assert.equal(ruleState({ status: "PENDING_APPROVAL" }, TODAY).label, "Awaiting approval");
  assert.equal(ruleState({ status: "APPROVED", awaitingRelease: true, configRef: "CFG-005" }, TODAY).label, "Approved · waits for CFG-005");
  assert.equal(ruleState({ status: "APPROVED", effectiveFrom: "2027-01-01" }, TODAY).label, "Approved · from 2027-01-01");
  assert.equal(ruleState({ status: "ACTIVE", current: true }, TODAY).label, "In force");
  assert.equal(ruleState({ status: "ACTIVE", current: false, effectiveTo: "2026-12-14" }, TODAY).label, "Superseded 2026-12-14");
  assert.equal(ruleState({ status: "REJECTED" }, TODAY).tone, "red");
});

test("NS-21: an exception reason is sent only when an exception is asked for", () => {
  const form = { policyRef: " POL-10844 ", intermediaryRef: "INT-002", effectiveFrom: "", reason: "" };
  assert.deepEqual(assignmentBody(form), { policyRef: "POL-10844", intermediaryRef: "INT-002" });
  assert.deepEqual(assignmentBody({ ...form, exceptionReason: "ignored without the flag" }), {
    policyRef: "POL-10844",
    intermediaryRef: "INT-002",
  });
  assert.equal(assignmentBody({ ...form, exception: true, exceptionReason: " broker placed it " }).exceptionReason, "broker placed it");
  assert.equal(assignmentBody({ ...form, exception: true, exceptionReason: "  " }).exceptionReason, undefined);
});

test("NS-21: the server's channel refusal turns the form into an exception request", () => {
  assert.equal(
    needsChannelException(new Error("QA Direct Shield is not sold through intermediaries; the assignment needs an exception")),
    true,
  );
  assert.equal(needsChannelException(new Error("Policy POL-1 was not found")), false);
  assert.equal(needsChannelException(null), false);
});

test("NS-21: an exception shows as awaiting approval and earns nothing until then", () => {
  assert.equal(assignmentState({ status: "PENDING", channelCheck: "EXCEPTION" }).label, "Channel exception awaiting approval");
  assert.equal(assignmentState({ status: "PENDING", channelCheck: "ELIGIBLE" }).label, "Transfer awaiting approval");
  assert.equal(assignmentState({ status: "APPLIED", channelCheck: "EXCEPTION", open: true }).label, "Open · approved exception");
  assert.equal(assignmentState({ status: "APPLIED", channelCheck: "ELIGIBLE", open: true }).label, "Open");
  assert.equal(assignmentState({ status: "REJECTED", channelCheck: "EXCEPTION" }).label, "Exception rejected");
});

test("NS-22: the issuer cannot approve or pay, the approver cannot pay", () => {
  const issued = { status: "ISSUED", netAmount: "120.00", issuedBy: "admin" };
  assert.equal(statementActions(issued, who("admin", "APPROVE_COMMISSION_STATEMENT", "PAY_COMMISSION")).approve, false);
  assert.equal(statementActions(issued, who("distribution", "READ_DISTRIBUTION")).hint, "Awaiting a finance approver");
  assert.equal(statementActions(issued, who("finance", "APPROVE_COMMISSION_STATEMENT")).approve, true);
  assert.equal(statementActions({ ...issued, netAmount: "-5" }, who("finance", "APPROVE_COMMISSION_STATEMENT")).approve, false);

  const approved = { ...issued, status: "APPROVED", approvedBy: "finance" };
  assert.equal(statementActions(approved, who("finance", "PAY_COMMISSION")).pay, false);
  assert.equal(statementActions(approved, who("finance", "PAY_COMMISSION")).hint, "You approved it: another person pays");
  assert.equal(statementActions(approved, who("Admin", "PAY_COMMISSION")).pay, false);
  assert.equal(statementActions(approved, who("finance2", "PAY_COMMISSION")).pay, true);
  assert.equal(statementActions({ ...approved, batchRef: "PB-1" }, who("finance2", "PAY_COMMISSION")).pay, false);
  assert.equal(
    statementActions({ ...approved, status: "PAID", paymentReference: "EFT-778" }, who("finance2", "PAY_COMMISSION")).hint,
    "Ref EFT-778",
  );
});

test("NS-22: a payment always carries a reference, within the server's length", () => {
  assert.equal(paymentReference("  EFT-1 "), "EFT-1");
  assert.equal(paymentReference(""), null);
  assert.equal(paymentReference("x".repeat(81)), null);
  assert.deepEqual(paymentBody(" EFT-1 "), { paymentReference: "EFT-1" });
  assert.equal(paymentBody("   "), null);
  assert.equal(paymentBody("x".repeat(61), 60), null);
});

test("NS-22: a batch is released by someone other than its preparer, with PAY_COMMISSION", () => {
  const batch = { status: "PREPARED", preparedBy: "finance" };
  assert.deepEqual(batchRelease(batch, who("finance", "PAY_COMMISSION")), {
    release: false,
    hint: "Needs another person to release",
  });
  assert.equal(batchRelease(batch, who("admin", "MANAGE_DISTRIBUTION")).release, false);
  assert.equal(batchRelease(batch, who("finance2", "PAY_COMMISSION")).release, true);
  assert.equal(batchRelease({ ...batch, status: "RELEASED" }, who("finance2", "PAY_COMMISSION")).release, false);
});
