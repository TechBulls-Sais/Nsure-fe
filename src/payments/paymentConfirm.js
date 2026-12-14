// Nsure 07 (NS-20, NS-32): what a premium confirmation shows and sends. Pure functions, so the rules the screens
// follow are tested without a browser. The server enforces every rule again; the screen only shows what will
// happen and never guesses an amount, a period or a method.

/** The pattern the server accepts for a staff payment reference (receipt, EFT or wallet transaction number). */
export const REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ./_:#-]{2,59}$/;

/** The card method, which continues on the provider's hosted page in the portal. */
export const CARD = "Card";

/**
 * The method to preselect: the policy's own mandate method when it has one, otherwise none. Never the first method in
 * the list, so a debit-order policy is not recorded as Orange Money by default (NS-20).
 */
export function defaultMethod(quote) {
  const method = quote?.suggestedMethod;
  return method && (quote.methods || []).includes(method) ? method : "";
}

/** An approved advance exception that matches this period and amount, if staff have one. */
export function approvedException(quote) {
  return (quote?.exceptions || []).find(
    (x) =>
      x.status === "APPROVED" &&
      x.periodStart === quote.periodStart &&
      Number(x.amount) === Number(quote.amountDue),
  );
}

/** An exception for this period someone has asked for and nobody has decided yet. */
export function openException(quote) {
  return (quote?.exceptions || []).find((x) => x.status === "REQUESTED" && x.periodStart === quote.periodStart);
}

/** True when the method differs from the mandate's, or the mandate's own collection is with the bank. */
export function needsOffMandateReason(quote, method) {
  if (!quote || quote.channel !== "STAFF" || !method) return false;
  if (quote.collectionInFlight) return true;
  return Boolean(quote.mandate && quote.mandate.method !== method);
}

/** What is wrong with the confirmation as filled in, keyed by field; empty when it can be sent. */
export function confirmationProblems(quote, form = {}) {
  const problems = {};
  if (!quote) return { quote: "The amount due has not loaded yet." };
  if (!quote.payable) problems.quote = quote.blockedReason || "This premium cannot be paid now.";
  if (!form.method) problems.method = "Choose how the premium was paid.";
  if (quote.channel === "STAFF") {
    const reference = (form.reference || "").trim();
    if (!reference) problems.reference = "Enter the receipt or transaction reference.";
    else if (!REFERENCE_PATTERN.test(reference))
      problems.reference = "Use 3 to 60 letters, digits, spaces or . / _ : # - for the reference.";
    if (needsOffMandateReason(quote, form.method) && (form.offMandateReason || "").trim().length < 5) {
      problems.offMandateReason = quote.collectionInFlight
        ? "The mandate's collection is with the bank: say why this premium was taken another way."
        : "This policy is collected by " +
          quote.mandate.method +
          ". Say why this premium was received by " +
          form.method +
          ".";
    }
    if (quote.needsException && !approvedException(quote)) {
      problems.exception = "Paying this far ahead needs an advance exception approved by Finance.";
    }
  }
  return problems;
}

/** The body to POST: exactly what the person saw and confirmed. */
export function confirmationBody(quote, form = {}) {
  const body = {
    amount: quote.amountDue,
    currency: quote.currency,
    method: form.method,
    periodStart: quote.periodStart,
  };
  if (quote.channel === "STAFF") {
    body.reference = (form.reference || "").trim();
    const exception = quote.needsException ? null : approvedException(quote);
    if (exception) body.exceptionRef = exception.ref;
    if (needsOffMandateReason(quote, form.method)) body.offMandateReason = (form.offMandateReason || "").trim();
  }
  return body;
}

// The period's purpose in words, not the server's code.
const PURPOSE = { FIRST_PREMIUM: "first premium", RENEWAL: "renewal", REINSTATEMENT: "reinstatement" };

/** The lines of the confirmation: amount, method, reference, the period it pays for and the paid-to dates. */
/** The amount with its currency once, e.g. "BWP 250" or "BWP 312.50". */
export function amountText(quote) {
  const amount = Number(quote?.amountDue ?? 0);
  const digits = Number.isInteger(amount) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return (quote?.currency || "") + " " + amount.toLocaleString("en-GB", digits);
}

export function confirmationLines(quote, form = {}, { date = (v) => v } = {}) {
  if (!quote || quote.amountDue == null) return [];
  const lines = [
    ["Amount", amountText(quote)],
    ["Method", form.method || "Not chosen"],
  ];
  if (quote.channel === "STAFF") lines.push(["Reference", (form.reference || "").trim() || "Not entered"]);
  lines.push(
    ["Pays for", date(quote.periodStart) + " to " + date(quote.periodEnd) + (quote.purpose ? " (" + (PURPOSE[quote.purpose] || quote.purpose) + ")" : "")],
    ["Paid to now", quote.paidToNow ? date(quote.paidToNow) : "Not paid yet"],
    ["Paid to after", date(quote.paidToAfter)],
  );
  return lines;
}

/**
 * The Idempotency-Key for the next try. The same key after no answer, a server fault or "still in progress", so a
 * retry can never collect twice; a fresh one only after the server definitely refused (a 4xx), since that request
 * collected nothing and the person may now confirm different details.
 */
export function keyAfterFailure(error, key, makeKey) {
  const status = error?.status ?? 0;
  if (status === 0 || status >= 500) return key;
  if (status === 409 && error.code === "IDEMPOTENCY_IN_PROGRESS") return key;
  return makeKey();
}

/** True when a failure means the amount due or the period changed: reload the confirmation before trying again. */
export function needsReload(error) {
  const status = error?.status ?? 0;
  return status === 409 || status === 422 || (status === 400 && /amount|period/i.test(error?.message || ""));
}

/** Why an advance-exception decision cannot be sent yet, or null: a rejection must say why. */
export function decisionProblem(approve, note) {
  return !approve && !(note || "").trim() ? "Say why you reject this exception; the requester is told." : null;
}

/** The decision body the server expects. */
export function decisionBody(approve, note) {
  const text = (note || "").trim();
  return text ? { approve: Boolean(approve), note: text } : { approve: Boolean(approve) };
}
