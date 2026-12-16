// Nsure 08 (NS-29, NS-30, NS-31, NS-27): what the endorsement and renewal screens offer and when they let a person
// confirm. The server enforces every rule (product-scoped plans, custom cover limits, preview binding, underwriting and
// independent approval, consent); these helpers only keep the screen from offering what the server would refuse.
import { formatMoney } from "../data.js";

/** Readable names for endorsement types, used when the server's own labels have not loaded. */
export const TYPE_LABEL = {
  PAYER: "Change of payer",
  OWNERSHIP: "Change of ownership",
  SUM_ASSURED: "Change of cover",
  FREQUENCY: "Change of premium frequency",
  ADD_LIFE: "Add an insured life",
  REMOVE_LIFE: "Remove an insured life",
  REPLACE_LIFE: "Replace an insured life",
  CONTACT: "Change of contact details",
  RIDER: "Add a rider",
  BENEFICIARY: "Add a beneficiary",
};

/** NS-31: never a raw code. The server's label first, then ours, then the code made readable. */
export function typeLabel(code, options) {
  const fromServer = (options?.types || []).find((t) => t.code === code)?.label;
  if (fromServer) return fromServer;
  if (TYPE_LABEL[code]) return TYPE_LABEL[code];
  const text = String(code || "")
    .toLowerCase()
    .replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const END_STATUS = {
  APPLIED: ["Applied", "green"],
  SCHEDULED: ["Approved, applies on its date", "blue"],
  PENDING_APPROVAL: ["Awaiting approval", "amber"],
  REFERRED_UNDERWRITING: ["With underwriting", "amber"],
  IMPACT_REVIEW: ["Impact review", "red"],
  REJECTED: ["Rejected", undefined],
};

/**
 * NS-29: the cover choices the policy's own product allows: its other plans, and a custom amount where the product
 * allows one (with its limits). Never a hard-coded plan list.
 */
export function coverChoices(options, currentTier) {
  const plans = (options?.plans || []).filter((p) => p.name !== currentTier);
  const custom = Boolean(options?.customCoverAllowed);
  return {
    plans,
    custom,
    min: custom ? Number(options.customCoverMin) : null,
    max: custom ? Number(options.customCoverMax) : null,
    none: plans.length === 0 && !custom,
  };
}

/** NS-29: a custom amount is checked against the product's limits before it is sent. */
export function customAmountProblem(amount, choices) {
  if (amount === "" || amount == null) return "Enter the new sum assured.";
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return "Enter the new sum assured as an amount above zero.";
  if (choices.min != null && value < choices.min) return "The sum assured must be at least " + choices.min + ".";
  if (choices.max != null && value > choices.max) return "The sum assured can be at most " + choices.max + ".";
  return null;
}

/** The request body the form stands for (form bookkeeping fields left out). */
export function endorsementBody(form) {
  const { kind, coverMode, lifeName, ...body } = form || {};
  if (body.type === "SUM_ASSURED") {
    if (coverMode === "custom") delete body.tier;
    else delete body.amount;
  }
  Object.keys(body).forEach((k) => (body[k] === "" || body[k] == null) && delete body[k]);
  return body;
}

/** A stable key of what was previewed, so any later edit to the form invalidates the preview. */
export function previewKey(form) {
  const body = endorsementBody(form);
  delete body.reason;
  return JSON.stringify(Object.keys(body)
    .sort()
    .map((k) => [k, body[k]]));
}

/**
 * NS-31: confirm only a preview that succeeded, for exactly what the form now says, and that has not expired.
 * Returns null when the form may be confirmed, otherwise the reason it may not.
 */
export function confirmBlocker(preview, form, now = new Date()) {
  if (!preview || !preview.previewRef) return "Preview the change first.";
  if (preview.forKey !== previewKey(form)) return "The form changed after the preview: preview it again.";
  if (previewExpired(preview, now)) return "The preview has expired: preview it again.";
  if (!form?.reason || form.reason.trim().length < 5) return "Give the reason for the change.";
  return null;
}

/**
 * The server sends its expiry as the insurer's local time with no zone, so the screen does not compare clocks: it
 * times the preview from when it arrived (validUntil, from validSeconds). The server checks expiry again on confirm.
 */
export function receivedPreview(data, form, receivedAt = Date.now()) {
  return {
    ...data,
    forKey: previewKey(form),
    validUntil: data?.validSeconds != null ? receivedAt + Number(data.validSeconds) * 1000 : null,
  };
}

export function previewExpired(preview, now = new Date()) {
  return preview?.validUntil != null && preview.validUntil <= now.getTime();
}

/** The confirmation names the preview it confirms. */
export function confirmBody(form, preview) {
  return { ...endorsementBody(form), previewRef: preview.previewRef };
}

// NS-34: with the currency code, as everywhere else ("BWP 337.50"), not a bare number.
const money = (v) => formatMoney(v, { cents: "always" });

/** NS-30: old and new values side by side, with the loading kept and who must act before it applies. */
export function comparisonRows(preview) {
  if (!preview) return [];
  const rows = [
    { label: "Sum assured", before: money(preview.oldSumAssured), after: money(preview.newSumAssured) },
    { label: "Monthly premium", before: money(preview.oldPremium), after: money(preview.newPremium) },
  ];
  if (preview.loadingPercent != null && Number(preview.loadingPercent) !== 0) {
    rows.push({
      label: "Underwriting loading",
      before: Number(preview.loadingPercent) + "%",
      after: Number(preview.loadingPercent) + "% (kept)",
    });
  }
  rows.push({ label: "Adjustment this period", before: "", after: money(preview.premiumAdjustment) });
  rows.push({ label: "Commission effect (monthly)", before: "", after: money(preview.commissionEffect), note: preview.commissionBasis });
  return rows;
}

/** NS-30: in words, who must act before the change applies. */
export function approvalPath(preview) {
  const steps = preview?.approvals || [];
  if (!steps.length) return "Applies when you confirm" + (preview?.effectiveDate ? " (effective " + preview.effectiveDate + ")" : "") + ".";
  return "After you confirm: " + steps.join(", then ") + ". Nothing changes until then.";
}

// ── NS-27: renewals ────────────────────────────────────────────────────────────────────────────

export const RENEWAL_STATUS = {
  PROPOSED: ["Proposed: awaiting the policyholder", "amber"],
  ACCEPTED: ["Accepted: awaiting approval", "amber"],
  APPROVED: ["Approved: applies on its date", "blue"],
  APPLIED: ["Renewed", "green"],
  DECLINED: ["Declined", undefined],
  NOT_RENEWABLE: ["Not renewable", undefined],
  CONSENT_EXPIRED: ["Not renewed: consent expired", "red"],
  LAPSED: ["Not renewed: term ended", undefined],
};

/** What the signed-in person may do with a renewal now (the server checks the same). */
export function renewalActions(renewal, { username, canManage, canApprove } = {}) {
  if (!renewal) return [];
  if (renewal.status === "PROPOSED" && canManage) return ["accept"];
  if (renewal.status === "ACCEPTED" && canApprove && renewal.consentRecordedBy !== username) return ["approve", "decline"];
  return [];
}

/** Why a renewal acceptance cannot be recorded yet, or null. */
export function acceptanceProblem(form, renewal, today) {
  if (!form?.consentEvidence || form.consentEvidence.trim().length < 5)
    return "Record how the policyholder accepted (signed form, call reference…).";
  const given = form.consentGivenOn || today;
  if (given > today) return "The consent date cannot be in the future.";
  if (renewal && given > renewal.effectiveDate) return "Consent must be given before the renewal date.";
  return null;
}

// ── NS-28: group renewals ──────────────────────────────────────────────────────────────────────

export const SCHEME_EVENT_STATUS = {
  PENDING: ["Awaiting approval", "amber"],
  AWAITING_ACTUARIAL: ["Awaiting actuarial sign-off", "amber"],
  SCHEDULED: ["Scheduled for the anniversary", "blue"],
  APPLIED: ["Applied", "green"],
  APPROVED: ["Approved", "green"],
  REJECTED: ["Rejected", undefined],
};

/** A rate change at or beyond the threshold needs an actuary's sign-off after approval. */
export function needsActuary(ratePercent, thresholdPercent = 25) {
  const rate = Number(ratePercent);
  return Number.isFinite(rate) && Math.abs(rate) >= Number(thresholdPercent);
}
