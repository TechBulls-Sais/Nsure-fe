// Nsure 09 (NS-23 to NS-26): what the claim screen offers the signed-in person. The server decides and enforces all of
// it (ClaimWorkflow.blockedFor / actionsFor); these helpers only read its answer (claim.authority) so the screen never
// offers an action the server would refuse, and say why an action is closed before anyone clicks it.

/** The actions the signed-in person may take on this claim now (claim.authority.myActions). */
export function myActions(claim) {
  return claim?.authority?.myActions ?? [];
}

/** Whether the signed-in person may take {action} on this claim now. */
export function mayDo(claim, action) {
  return myActions(claim).includes(action);
}

/** Why {action}, legal from the claim's state, is closed to the signed-in person; null when it is not. */
export function blockedReason(claim, action) {
  return claim?.authority?.blocked?.[action] ?? null;
}

/** Whether {action} is legal from the claim's state at all (before who is acting). */
export function legal(claim, action) {
  return (claim?.actions ?? []).includes(action);
}

const num = (value) => (value === null || value === undefined || value === "" ? null : Number(value));

/**
 * NS-25: an assessment needs a note (at least 10 characters) and an amount greater than zero and no more than the
 * most payable. Returns the first problem, or null when it can be sent.
 */
export function assessmentProblem(note, amount, mostPayable) {
  if ((note ?? "").trim().length < 10) {
    return "Write the assessment note (at least 10 characters): what was checked and why the claim should be paid.";
  }
  const value = num(amount);
  if (value === null || Number.isNaN(value)) return "Enter the amount you recommend paying.";
  if (value <= 0) return "The recommended amount must be greater than zero. A claim that should not be paid is rejected.";
  if (mostPayable != null && value > Number(mostPayable)) {
    return "You can recommend at most the most payable on the event date.";
  }
  return null;
}

/** The body of POST /assess: the note and the recommended amount as a number. */
export function assessmentBody(note, amount) {
  return { note: (note ?? "").trim(), recommendedAmount: Number(amount) };
}

/** Mandatory evidence types not yet on file. */
export function missingEvidence(claim) {
  return (claim?.evidence ?? []).filter((e) => e.mandatory && !e.received).map((e) => e.documentType);
}

/**
 * NS-24: whether evidence still outstanding stops a payout of {amount}. Above the evidence waiver ceiling the
 * documents must be on file; at or below it, approving without them needs a reason.
 * Returns { missing, blocking, waivable, ceiling }.
 */
export function evidenceGate(claim, amount) {
  const missing = missingEvidence(claim);
  const ceiling = num(claim?.evidenceWaiverCeiling) ?? 0;
  const payout = num(amount);
  const blocking = missing.length > 0 && payout !== null && payout > ceiling;
  return { missing, blocking, waivable: missing.length > 0 && !blocking, ceiling };
}

/** The payout a decision is about: what the approver typed, else what the assessor recommended, else the most payable. */
export function decisionAmount(claim, typed, mostPayable) {
  const own = num(typed);
  if (own !== null && !Number.isNaN(own)) return own;
  return num(claim?.recommendedAmount) ?? num(claim?.authority?.decisionAmount) ?? num(mostPayable);
}

/**
 * NS-26: the signed-in approver's limit against the payout, before they confirm anything.
 * Returns null for someone who approves no claims, else { unlimited, limit, amount, within }.
 */
export function approvalLimit(claim, amount) {
  const authority = claim?.authority;
  if (!authority?.approves) return null;
  const limit = num(authority.approvalLimit);
  const payout = valid(num(amount));
  // The authority a decision needs is for the claim as referred or recommended, not for a smaller amount typed to
  // fit a limit: an over-limit claim is referred, never partially approved (the server refuses the same).
  const referred = valid(num(claim?.referredLimit));
  const needed = referred ?? valid(num(claim?.recommendedAmount));
  const basis = needed !== null && (payout === null || needed > payout) ? (referred !== null ? "referred" : "recommended") : "payout";
  const largest = basis === "payout" ? payout : needed;
  return {
    unlimited: limit === null,
    limit,
    amount: largest,
    basis,
    within: limit === null || largest === null || largest <= limit,
  };
}

function valid(n) {
  return n === null || Number.isNaN(n) ? null : n;
}

/**
 * NS-23: whether {me} may verify the payee's current payout details. Someone other than whoever entered them
 * verifies; verified details need nothing. Returns { canVerify, reason }.
 */
export function payeeVerification(claim, me) {
  const payee = claim?.payee ?? {};
  if (payee.verified) return { canVerify: false, reason: null };
  if (!payee.name || !payee.payoutMethod || !payee.accountRef) {
    return { canVerify: false, reason: "Add the payee's payout details first." };
  }
  const enteredBy = claim?.payeeChangedBy || null;
  if (enteredBy && me && enteredBy.toLowerCase() === me.toLowerCase()) {
    return { canVerify: false, reason: "You entered these details, so someone else verifies them." };
  }
  return { canVerify: true, reason: null };
}

/** Where the payee's details came from, naming the person rather than a role ("Entered by assessor2"). */
export function payeeSourceLabel(claim) {
  const source = claim?.payee?.source || "";
  if (source.startsWith("Entered by") && claim?.payeeChangedBy) return "Entered by " + claim.payeeChangedBy;
  return source;
}

/**
 * The four-eyes outcome of the decision, once there is one. A claim not yet approved has no outcome: it never says
 * the control was off (NS-23: lodging records no outcome, which the screen used to read as "off").
 */
export function fourEyesNote(claim) {
  const decided = Boolean(claim?.adjudicatedBy) && claim?.status !== "Rejected";
  if (!decided) return null;
  if (claim.fourEyesApplied === true) return "four-eyes applied";
  if (claim.fourEyesOverrideReason) return "four-eyes overridden (break-glass)";
  if (claim.fourEyesApplied === false) return "four-eyes control was off when it was approved";
  return null;
}
