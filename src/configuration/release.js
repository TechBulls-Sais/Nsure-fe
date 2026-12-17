// Nsure 02 (NS-02, NS-04, NS-05, NS-06, NS-07, NS-08): what the product studio and the release drawer show and
// offer. The server decides: it checks product/plan/rate table and cover basis on save, keeps one content version per
// content (lifecycle steps do not change it), and answers the checklist with the stage, what is still missing, and
// which actions this user may take (`permittedActions`) with the reasons for the others (`blockedActions`). These
// helpers only turn that answer into buttons, hints and rows. They never widen it.

import { formatMoney, todayIso } from "../data.js";

/** The lifecycle actions the release drawer can show, in display order. */
export const RELEASE_ACTIONS = ["submit", "impactReview", "approve", "activate", "reject", "withdraw"];

/**
 * One entry per action the stage offers: shown, enabled only when the server permits it for this user, and the
 * reasons when it does not. An action the stage does not offer is not shown at all.
 *
 * NS-05: "Approve release" used to be `disabled={!c.passed && false}` (never disabled). Now it is disabled unless the
 * server lists it in permittedActions. A server without permittedActions (older build) falls back to the checklist's
 * own `passed` verdict, so a failing checklist never shows an enabled Approve or Activate.
 */
export function releaseButtons(checklist) {
  const c = checklist || {};
  const permitted = Array.isArray(c.permittedActions) ? c.permittedActions : null;
  const blocked = c.blockedActions || {};
  const offered = new Set([...(c.actions || []), ...(permitted || []), ...Object.keys(blocked)]);
  const out = {};
  for (const action of RELEASE_ACTIONS) {
    if (!offered.has(action)) continue;
    const reasons = Array.isArray(blocked[action]) ? blocked[action] : [];
    let enabled;
    if (permitted) enabled = permitted.includes(action);
    else enabled = ["approve", "activate"].includes(action) ? Boolean(c.passed) : true;
    out[action] = { enabled, reasons: enabled ? [] : reasons.length ? reasons : permitted ? ["Not available to you now."] : ["The checklist does not pass yet."] };
  }
  return out;
}

/** The first reason an action is not available, for a button's title and the hint under it. */
export function blockedReason(buttons, action) {
  return buttons?.[action] && !buttons[action].enabled ? buttons[action].reasons[0] || "" : "";
}

/** NS-04: the checklist line under the items: what the next step still needs, never "passes" while something does. */
export function checklistVerdict(checklist) {
  const c = checklist || {};
  const missing = Array.isArray(c.missing) ? c.missing : [];
  if (c.stage === "released") return "Released. Issued policies keep the terms they were sold with.";
  if (missing.length) {
    const step = c.stage === "approved" ? "Activation" : "Approval";
    return step + " needs: " + missing.map((m) => String(m).split(":")[0]).join(", ") + ".";
  }
  if (c.stage === "approved") return "Everything activation needs is in place.";
  if (c.stage === "review") return "The checklist passes: a reviewer other than the maker may approve it.";
  return c.passed ? "The checklist passes: submit it for review." : "Approval and activation are refused until every blocking item passes.";
}

const amountText = (currency, v) => formatMoney(v, { currency });
const ratesText = (t) => (!t ? "—" : t.rateTable ? "Rate table " + t.rateTable + (t.rateVersion ? " (" + t.rateVersion + ")" : " (no published version)") : "Flat premium");

/**
 * NS-02: the plan on sale against what the release would put on sale, one row per term, changed rows marked. For a
 * new plan the "on sale" column is empty.
 */
export function planChangeRows(planChange, currency = "BWP") {
  if (!planChange) return [];
  const a = planChange.active;
  const p = planChange.proposed || {};
  const row = (label, active, proposed) => ({ label, active, proposed, changed: Boolean(a) && active !== proposed });
  return [
    row("Cover", a ? amountText(currency, a.cover) : "—", amountText(currency, p.cover)),
    row("Premium", a ? amountText(currency, a.premium) + " " + (a.frequency || "").toLowerCase() : "—", amountText(currency, p.premium) + " " + (p.frequency || "").toLowerCase()),
    row("Rates", a ? ratesText(a) : "—", ratesText(p)),
  ];
}

/** NS-02: one sentence for the plan change: new plan, unchanged, needs an impact review, or reviewed by whom. */
export function planChangeSummary(planChange) {
  if (!planChange) return "";
  const where = planChange.product + " – " + planChange.plan;
  if (!planChange.existingPlan) return where + " is a new plan: nothing on sale changes.";
  if (!planChange.changes?.length) return "Same terms as " + where + " on sale.";
  const policies = planChange.issuedPolicies + " issued polic" + (planChange.issuedPolicies === 1 ? "y keeps its" : "ies keep their") + " terms.";
  if (planChange.reviewed) return "Changes " + where + " on sale. Impact reviewed by " + planChange.review?.reviewedBy + ". " + policies;
  return "Changes " + where + " on sale: an impact review by someone other than the maker is needed before approval. " + policies;
}

/** NS-06: a new configuration starts on today's business date (the insurer's clock), never a fixed date. */
export function defaultEffectiveDate(today = todayIso()) {
  return today;
}

/** NS-06: a new or changed effective date before today is refused (the server checks the same). */
export function effectiveDateError(value, { previous = null, today = todayIso() } = {}) {
  if (!value) return "Choose an effective date.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "Use a date like " + today + ".";
  if (value !== previous && value < today) return "The effective date cannot be in the past. Choose " + today + " or later.";
  return "";
}

/**
 * NS-07: only the rate tables of the plan the configuration is sold as (the server refuses any other). SCRUM-48: a
 * table created for a plan not released yet belongs to the configuration it was created for, so only that one.
 */
export function rateTableChoices(options, product, plan, configuration) {
  const planName = (plan || "").trim() || "Standard";
  const productName = (product || "").trim();
  return (options || []).filter(
    (o) =>
      o.product === productName &&
      o.plan === planName &&
      (!o.unreleasedConfiguration || o.unreleasedConfiguration === configuration),
  );
}

/** NS-02: a rate table is priced for a cover; offering a different cover at those rates is refused on save. */
export function coverBasisError(option, cover) {
  if (!option || !Array.isArray(option.coverBasis) || !option.coverBasis.length) return "";
  const n = Number(cover);
  if (option.coverBasis.some((b) => Number(b) === n)) return "";
  return (
    option.ref + " is priced for cover of " + option.coverBasis.map((b) => Number(b).toLocaleString("en-GB")).join(" / ") +
    ". Keep the cover at that amount, or ask an actuary for a rate version priced for " + n.toLocaleString("en-GB") + "."
  );
}

/**
 * NS-08: what a save sends. The content version is the server's; an edit names the version it was made on
 * (`expectedVersion`) so a stale edit is refused instead of overwriting someone else's change.
 */
export function configPayload(editing, status) {
  const { version, ...rest } = editing || {};
  const body = { ...rest, name: String(rest.name || "").trim(), status };
  if (rest.id) body.expectedVersion = version;
  return body;
}

/** NS-08: the version label everywhere (list, drawer, review): the content version, never a step count. */
export function versionLabel(version) {
  return "v" + (Number(version) || 1);
}

/**
 * NS-08: the history lists every saved state, newest first; several states share one content version (its status
 * changes). One entry per content version, with the statuses it went through, oldest first.
 */
export function contentVersions(history) {
  const byVersion = new Map();
  for (const v of history || []) {
    const entry = byVersion.get(v.version) || { ...v, statuses: [] };
    if (!entry.statuses.includes(v.status)) entry.statuses.unshift(v.status);
    byVersion.set(v.version, entry);
  }
  return [...byVersion.values()];
}
