// Nsure 04 (NS-01, NS-12, NS-21, NS-22): what the Distribution screens show and send for commission rules, policy
// assignments and commission statements. The server enforces every rule here (maker-checker, no back-dating,
// channel eligibility, issuer/approver/payer separation, payment reference); the screen only offers what the
// signed-in person may do and says why the rest waits for someone else.

const has = (profile, code) => Boolean(profile?.permissions?.includes(code));
const same = (a, b) => Boolean(a && b && String(a).toLowerCase() === String(b).toLowerCase());

// ── commission rules (NS-01, NS-12) ─────────────────────────────────────────────────────────────

/**
 * The product choices for a new rule from GET /distribution/commission-rules/products: live catalogue products, and
 * (for those allowed) configurations not on sale yet, by their stable reference. A draft not sold through the broker
 * portal is listed but marked, since a rule for it would never be needed by its release.
 */
export function ruleProductChoices(options) {
  const live = [];
  const drafts = [];
  for (const o of options || []) {
    if (o.kind === "DRAFT") {
      drafts.push({
        value: "draft:" + o.configRef,
        label: o.label || o.product + " (" + o.configRef + ")",
        product: o.product,
        configRef: o.configRef,
        intermediated: Boolean(o.intermediated),
        note: o.intermediated ? "Not on sale yet: the rule activates when " + o.configRef + " is released" : "Not sold through the broker portal",
      });
    } else {
      live.push({ value: "live:" + o.product, label: o.product, product: o.product, configRef: null, intermediated: true });
    }
  }
  return { live, drafts };
}

/** The choice behind a select value ("live:Term Life" or "draft:CFG-005"), or null. */
export function chosenProduct(choices, value) {
  if (!value) return null;
  return [...(choices?.live || []), ...(choices?.drafts || [])].find((c) => c.value === value) || null;
}

/** What the screen checks before sending a proposal; the server checks the same. */
export function ruleProblems(form, today) {
  const problems = [];
  if (!form?.choice) problems.push("Choose a product or a configuration that is not released yet.");
  if (!form?.effectiveFrom) problems.push("Give the date the rates start.");
  else if (today && form.effectiveFrom < today) problems.push("A rule cannot start before today (" + today + ").");
  for (const [field, label] of [
    ["initialRatePercent", "First-premium rate"],
    ["renewalRatePercent", "Renewal rate"],
  ]) {
    const v = form?.[field];
    if (v === "" || v === null || v === undefined || Number.isNaN(Number(v))) problems.push(label + " is required.");
    else if (Number(v) < 0 || Number(v) > 100) problems.push(label + " must be between 0 and 100.");
  }
  return problems;
}

/** POST /distribution/commission-rules: a live product by name, a draft by configRef, never both. */
export function ruleBody(form, choices) {
  const choice = chosenProduct(choices, form.choice);
  const body = {
    intermediaryType: form.intermediaryType,
    initialRatePercent: String(form.initialRatePercent),
    renewalRatePercent: String(form.renewalRatePercent),
    effectiveFrom: form.effectiveFrom,
  };
  if (choice?.configRef) body.configRef = choice.configRef;
  else if (choice) body.product = choice.product;
  if (form.reason && form.reason.trim()) body.reason = form.reason.trim();
  return body;
}

/** The state of a rule as a label and a badge tone. */
export function ruleState(rule, today) {
  switch (rule?.status) {
    case "PENDING_APPROVAL":
      return { label: "Awaiting approval", tone: "amber" };
    case "REJECTED":
      return { label: "Rejected", tone: "red" };
    case "APPROVED":
      if (rule.awaitingRelease) return { label: "Approved · waits for " + (rule.configRef || "release"), tone: "blue" };
      return rule.current
        ? { label: "In force", tone: "green" }
        : { label: "Approved · from " + rule.effectiveFrom, tone: "blue" };
    default:
      if (rule?.current) return { label: "In force", tone: "green" };
      if (today && rule?.effectiveFrom > today) return { label: "Scheduled", tone: "blue" };
      return { label: rule?.effectiveTo ? "Superseded " + rule.effectiveTo : "Superseded", tone: "amber" };
  }
}

/**
 * Whether the signed-in person may approve or reject a rule: it must be waiting, they need APPROVE_COMMISSION_RULE
 * and they must not have proposed it. A rule whose start date has passed can only be rejected.
 */
export function ruleDecision(rule, profile, today) {
  if (rule?.status !== "PENDING_APPROVAL") return { approve: false, reject: false, hint: null };
  if (!has(profile, "APPROVE_COMMISSION_RULE")) return { approve: false, reject: false, hint: "Awaiting a rule approver" };
  if (same(rule.createdBy, profile?.username)) return { approve: false, reject: false, hint: "Needs another approver" };
  if (today && rule.effectiveFrom < today) {
    return { approve: false, reject: true, hint: "Start date passed: reject and propose a new date" };
  }
  return { approve: true, reject: true, hint: null };
}

// ── assignments (NS-21) ─────────────────────────────────────────────────────────────────────────

/** POST /distribution/assignments; an exception reason goes only when asked for an exception. */
export function assignmentBody(form) {
  const body = { policyRef: (form.policyRef || "").trim(), intermediaryRef: form.intermediaryRef };
  if (form.effectiveFrom) body.effectiveFrom = form.effectiveFrom;
  if (form.reason && form.reason.trim()) body.reason = form.reason.trim();
  if (form.exception && form.exceptionReason && form.exceptionReason.trim()) {
    body.exceptionReason = form.exceptionReason.trim();
  }
  return body;
}

/** The server refused the assignment because the product is not sold through intermediaries. */
export function needsChannelException(error) {
  const text = String(error?.message || error || "");
  return /needs an exception/i.test(text) || /not sold through intermediaries/i.test(text) || /not distributed through/i.test(text);
}

/** The state of an assignment as a label and a tone, naming a channel exception. */
export function assignmentState(row) {
  const exception = row?.channelCheck === "EXCEPTION";
  if (row?.status === "PENDING") {
    return { label: exception ? "Channel exception awaiting approval" : "Transfer awaiting approval", tone: "amber" };
  }
  if (row?.status === "REJECTED") return { label: exception ? "Exception rejected" : "Transfer rejected", tone: "red" };
  if (exception) return { label: row.open ? "Open · approved exception" : "Ended · exception", tone: row.open ? "amber" : "blue" };
  return { label: row?.open ? "Open" : "Transferred", tone: row?.open ? "green" : "blue" };
}

// ── statements and payment (NS-22) ──────────────────────────────────────────────────────────────

/**
 * What the signed-in person may do with a statement. Issue, approve and pay are three authorities, held by three
 * different people: the issuer neither approves nor pays, the approver does not pay.
 */
export function statementActions(statement, profile) {
  const me = profile?.username;
  const out = { approve: false, pay: false, hint: null };
  if (!statement) return out;
  if (statement.status === "ISSUED") {
    if (Number(statement.netAmount) < 0) return { ...out, hint: "Owed back: carried to the next statement" };
    if (!has(profile, "APPROVE_COMMISSION_STATEMENT")) return { ...out, hint: "Awaiting a finance approver" };
    if (same(statement.issuedBy, me)) return { ...out, hint: "You issued it: another person approves" };
    return { ...out, approve: true };
  }
  if (statement.status === "APPROVED") {
    if (statement.batchRef) return { ...out, hint: "In batch " + statement.batchRef };
    if (!has(profile, "PAY_COMMISSION")) return { ...out, hint: "Awaiting a finance payer" };
    if (same(statement.issuedBy, me)) return { ...out, hint: "You issued it: another person pays" };
    if (same(statement.approvedBy, me)) return { ...out, hint: "You approved it: another person pays" };
    return { ...out, pay: true };
  }
  if (statement.status === "PAID" && statement.paymentReference) return { ...out, hint: "Ref " + statement.paymentReference };
  return out;
}

/** A payment reference as sent: trimmed; null when missing or too long (the server refuses those). */
export function paymentReference(value, max = 80) {
  const ref = String(value ?? "").trim();
  return ref && ref.length <= max ? ref : null;
}

/** POST /distribution/statements/{ref}/pay and /payment-batches/{ref}/release. */
export function paymentBody(value, max = 80) {
  const ref = paymentReference(value, max);
  return ref ? { paymentReference: ref } : null;
}

/** Whether the signed-in person may release a prepared batch (not its preparer). */
export function batchRelease(batch, profile) {
  if (batch?.status !== "PREPARED" || !has(profile, "PAY_COMMISSION")) return { release: false, hint: null };
  if (same(batch.preparedBy, profile?.username)) return { release: false, hint: "Needs another person to release" };
  return { release: true, hint: null };
}
