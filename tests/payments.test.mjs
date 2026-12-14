// Nsure 07 regression tests (NS-20, NS-32): what the premium confirmation shows and sends. The server enforces the
// same rules (idempotency, unique reference, mandate, advance limit); the screen confirms before it sends, sends
// one key per confirmation and never defaults a debit-order policy to Orange Money.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  amountText,
  approvedException,
  confirmationBody,
  confirmationLines,
  confirmationProblems,
  decisionBody,
  decisionProblem,
  defaultMethod,
  keyAfterFailure,
  needsOffMandateReason,
  needsReload,
  openException,
} from "../src/payments/paymentConfirm.js";

const source = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
const METHODS = ["Orange Money", "MyZaka", "Card", "Bank EFT"];

const staffQuote = (extra = {}) => ({
  policyRef: "POL-10844",
  channel: "STAFF",
  payable: true,
  amountDue: 250,
  currency: "BWP",
  periodStart: "2027-01-07",
  periodEnd: "2027-02-06",
  purpose: "RENEWAL",
  paidToNow: "2027-01-06",
  paidToAfter: "2027-02-06",
  advanceLimitMonths: 1,
  payableFrom: "2026-12-07",
  needsException: false,
  mandate: null,
  suggestedMethod: null,
  methods: METHODS,
  referenceRequired: true,
  collectionInFlight: null,
  exceptions: [],
  ...extra,
});

const portalQuote = (extra = {}) => staffQuote({ channel: "PORTAL", referenceRequired: false, ...extra });

const debitOrder = { ref: "MND-000101", channel: "DEBIT_ORDER", institution: "FNB Botswana", method: "Bank EFT" };

// ── NS-20: the staff confirmation ─────────────────────────────────────────────────────────────

test("NS-20: no method is preselected without a mandate (never the first, Orange Money)", () => {
  assert.equal(defaultMethod(staffQuote()), "");
  assert.equal(defaultMethod(portalQuote()), "");
});

test("NS-20: a debit-order policy proposes its mandate's method, not Orange Money", () => {
  const quote = staffQuote({ mandate: debitOrder, suggestedMethod: "Bank EFT" });
  assert.equal(defaultMethod(quote), "Bank EFT");
  assert.equal(needsOffMandateReason(quote, "Bank EFT"), false);
  assert.equal(needsOffMandateReason(quote, "Orange Money"), true);
  const problems = confirmationProblems(quote, { method: "Orange Money", reference: "OM-77123" });
  assert.match(problems.offMandateReason, /collected by Bank EFT/);
  const body = confirmationBody(quote, {
    method: "Orange Money",
    reference: "OM-77123",
    offMandateReason: "Paid at the branch; debit order paused",
  });
  assert.equal(body.offMandateReason, "Paid at the branch; debit order paused");
});

test("NS-20: a debit order at the bank needs a reason to take the premium another way", () => {
  const quote = staffQuote({ mandate: debitOrder, collectionInFlight: "The debit order collection is with the bank." });
  assert.equal(needsOffMandateReason(quote, "Bank EFT"), true);
  assert.match(confirmationProblems(quote, { method: "Bank EFT", reference: "EFT-1" }).offMandateReason, /with the bank/);
});

test("NS-20: staff must choose a method and enter a valid reference", () => {
  const quote = staffQuote();
  const empty = confirmationProblems(quote, {});
  assert.ok(empty.method);
  assert.ok(empty.reference);
  assert.ok(confirmationProblems(quote, { method: "Bank EFT", reference: "#!" }).reference);
  assert.deepEqual(confirmationProblems(quote, { method: "Bank EFT", reference: "EFT 2026/12-001" }), {});
});

test("NS-20: the body carries exactly what was confirmed: amount, currency, method, reference and period", () => {
  const body = confirmationBody(staffQuote(), { method: "Bank EFT", reference: "  EFT-555  " });
  assert.deepEqual(body, {
    amount: 250,
    currency: "BWP",
    method: "Bank EFT",
    periodStart: "2027-01-07",
    reference: "EFT-555",
  });
});

test("NS-20: the confirmation shows amount, method, reference, the period paid and the paid-to dates", () => {
  const lines = Object.fromEntries(confirmationLines(staffQuote(), { method: "Bank EFT", reference: "EFT-555" }));
  assert.equal(lines.Amount, "BWP 250");
  assert.equal(lines.Method, "Bank EFT");
  assert.equal(lines.Reference, "EFT-555");
  assert.equal(lines["Pays for"], "2027-01-07 to 2027-02-06 (renewal)");
  assert.equal(lines["Paid to now"], "2027-01-06");
  assert.equal(lines["Paid to after"], "2027-02-06");
  // The currency appears once, with pence only when there are any.
  assert.equal(amountText(staffQuote({ amountDue: 312.5 })), "BWP 312.50");
});

test("NS-20: beyond the advance limit staff need an approved exception for this period and amount", () => {
  const quote = staffQuote({ needsException: true });
  assert.match(confirmationProblems(quote, { method: "Bank EFT", reference: "EFT-1" }).exception, /approved by Finance/);
  const waiting = { ref: "PAX-000001", status: "REQUESTED", periodStart: "2027-01-07", amount: 250 };
  assert.equal(openException(staffQuote({ exceptions: [waiting] })).ref, "PAX-000001");
  const approved = { ...waiting, status: "APPROVED", decidedBy: "finance" };
  const ok = staffQuote({ exceptions: [approved] });
  assert.equal(approvedException(ok).ref, "PAX-000001");
  assert.equal(confirmationBody(ok, { method: "Bank EFT", reference: "EFT-1" }).exceptionRef, "PAX-000001");
  // An exception for another period or amount does not count.
  assert.equal(approvedException(staffQuote({ exceptions: [{ ...approved, amount: 300 }] })), undefined);
  assert.equal(approvedException(staffQuote({ exceptions: [{ ...approved, periodStart: "2027-02-07" }] })), undefined);
});

test("NS-20: a rejection must say why; an approval may", () => {
  assert.ok(decisionProblem(false, "  "));
  assert.equal(decisionProblem(true, ""), null);
  assert.deepEqual(decisionBody(true, ""), { approve: true });
  assert.deepEqual(decisionBody(false, " No travel letter "), { approve: false, note: "No travel letter" });
});

// ── NS-32: the portal confirmation ────────────────────────────────────────────────────────────

test("NS-32: the portal sends amount, method and period, no staff fields", () => {
  const body = confirmationBody(portalQuote(), { method: "MyZaka", reference: "ignored" });
  assert.deepEqual(body, { amount: 250, currency: "BWP", method: "MyZaka", periodStart: "2027-01-07" });
  assert.deepEqual(confirmationProblems(portalQuote(), { method: "MyZaka" }), {});
  assert.equal(Object.fromEntries(confirmationLines(portalQuote(), { method: "MyZaka" })).Reference, undefined);
});

test("NS-32: paying beyond the portal's advance limit is blocked with the server's reason", () => {
  const capped = portalQuote({ payable: false, blockedReason: "You can pay at most 1 month ahead." });
  assert.equal(confirmationProblems(capped, { method: "MyZaka" }).quote, "You can pay at most 1 month ahead.");
});

// ── retry with the same key ───────────────────────────────────────────────────────────────────

test("a retry after no answer, a server fault or an in-progress reply keeps the same key", () => {
  const fresh = () => "new-key";
  assert.equal(keyAfterFailure({ status: 0 }, "k1", fresh), "k1");
  assert.equal(keyAfterFailure({ status: 503 }, "k1", fresh), "k1");
  assert.equal(keyAfterFailure({ status: 500 }, "k1", fresh), "k1");
  assert.equal(keyAfterFailure({ status: 409, code: "IDEMPOTENCY_IN_PROGRESS" }, "k1", fresh), "k1");
});

test("a definite refusal collected nothing, so the next confirmation gets a new key", () => {
  const fresh = () => "new-key";
  assert.equal(keyAfterFailure({ status: 400 }, "k1", fresh), "new-key");
  assert.equal(keyAfterFailure({ status: 422 }, "k1", fresh), "new-key");
  assert.equal(keyAfterFailure({ status: 409, code: "IDEMPOTENCY_CONFLICT" }, "k1", fresh), "new-key");
  assert.equal(keyAfterFailure({ status: 409, code: "CONFLICT" }, "k1", fresh), "new-key");
});

test("a changed period or amount reloads the confirmation instead of resending it", () => {
  assert.equal(needsReload({ status: 409 }), true);
  assert.equal(needsReload({ status: 422 }), true);
  assert.equal(needsReload({ status: 400, message: "The premium due is BWP 250; you confirmed amount 200" }), true);
  assert.equal(needsReload({ status: 0 }), false);
  assert.equal(needsReload({ status: 400, message: "Enter a reference" }), false);
});

// ── the screens use it ────────────────────────────────────────────────────────────────────────

test("the confirm button is disabled while pending and a second click is ignored", () => {
  const confirm = source("payments/PremiumConfirm.jsx");
  assert.match(confirm, /disabled=\{pending \|\| locked\}/);
  assert.match(confirm, /if \(inFlight\.current\) return;/);
  assert.match(confirm, /useRef\(newIdempotencyKey\(\)\)/);
  assert.match(confirm, /keyAfterFailure\(err, key\.current, newIdempotencyKey\)/);
  assert.doesNotMatch(confirm, /PAYMENT_METHODS\[0\]/);
});

test("staff and portal payments send the confirmation with an Idempotency-Key", () => {
  const staff = source("Workflow.jsx");
  assert.match(staff, /\/payment-quote"/);
  assert.match(staff, /"\/payments", \{\s+method: "POST",\s+body,\s+idempotencyKey,/);
  assert.doesNotMatch(staff, /PayForm/);
  const portal = source("Checkout.jsx");
  assert.match(portal, /\/payment-quote"/);
  assert.match(portal, /"\/pay", \{\s+method: "POST",\s+body,\s+idempotencyKey,/);
  assert.match(portal, /startCheckout\(session, policy\.id, body, onNavigate\)/);
});
