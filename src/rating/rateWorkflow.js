// Nsure 03 (NS-09, NS-10, NS-11): what the rate table screens show and offer. The server decides: it creates a
// table with its first draft only for an existing plan without one, records re-rate notice as evidence tied to the
// version's exact rates (a date typed at approval is refused), lets only Compliance decide a notice exception, and
// answers every version with what this user may do (`permittedActions`) and why the rest is blocked
// (`blockedActions`). These helpers only turn that answer into buttons, hints and payloads. They never widen it.

/** The version actions the workflow bar can show, in display order. */
export const VERSION_ACTIONS = [
  "submit",
  "recordNotice",
  "requestNoticeException",
  "decideNoticeException",
  "approve",
  "reject",
  "cancel",
];

/** Without a server answer (an older build), the status and the user's codes say which actions exist. */
const FALLBACK = {
  submit: (v, can) => v.status === "DRAFT" && can("UPDATE_RATE_TABLE"),
  approve: (v, can) => v.status === "PENDING_APPROVAL" && can("PUBLISH_RATE_TABLE"),
  reject: (v, can) => v.status === "PENDING_APPROVAL" && can("PUBLISH_RATE_TABLE"),
  cancel: (v, can) => v.status === "SCHEDULED" && can("PUBLISH_RATE_TABLE"),
};

const same = (a, b) => Boolean(a) && Boolean(b) && String(a).toLowerCase() === String(b).toLowerCase();

/**
 * NS-11: one entry per action the server offers this user on the version, enabled only when permitted, with the
 * server's reason otherwise. The approve button used to show whenever the user held rate.publish, so the author saw it
 * and got 403 "You authored this rate version". With an older server the author's own version is still blocked here.
 */
export function versionButtons(version, { can = () => false, username = "" } = {}) {
  const v = version || {};
  const out = {};
  if (Array.isArray(v.permittedActions)) {
    const blocked = v.blockedActions || {};
    for (const action of VERSION_ACTIONS) {
      if (v.permittedActions.includes(action)) out[action] = { enabled: true, reason: "" };
      else if (blocked[action]) out[action] = { enabled: false, reason: String(blocked[action]) };
    }
    return out;
  }
  for (const [action, offered] of Object.entries(FALLBACK)) {
    if (!offered(v, can)) continue;
    const own = action === "approve" && (same(v.createdBy, username) || same(v.submittedBy, username));
    out[action] = own
      ? { enabled: false, reason: "You authored or submitted this rate version, so a second approver must action it." }
      : { enabled: true, reason: "" };
  }
  return out;
}

/** The hint under the bar: the first blocked reason among the actions that matter for the version's state. */
export function workflowHint(buttons) {
  for (const action of ["approve", "submit", "decideNoticeException", "recordNotice"]) {
    if (buttons?.[action] && !buttons[action].enabled) return buttons[action].reason;
  }
  return "";
}

/** NS-10: the approval body. It never carries a notice date: the server relies on the recorded notice alone. */
export function approveBody({ effectiveFrom, overrideReason, breakGlass } = {}) {
  const body = {};
  if (effectiveFrom) body.effectiveFrom = effectiveFrom;
  const reason = String(overrideReason || "").trim();
  if (breakGlass && reason) body.overrideReason = reason;
  return body;
}

/** The earliest effective date the approver may choose, from the server (empty when it cannot be approved yet). */
export function earliestEffective(version, today) {
  if (!version) return today;
  if (version.earliestEffectiveFrom) return version.earliestEffectiveFrom;
  return version.reRate ? "" : today;
}

/** The effective date problem the approve dialog shows before sending, or "". */
export function effectiveError(effectiveFrom, version, today) {
  if (!effectiveFrom) return "Choose the date the new rates take effect.";
  if (effectiveFrom < today) return "The effective date cannot be in the past.";
  const earliest = earliestEffective(version, today);
  if (!earliest) return "Record the written notice to policyholders, or have a notice exception approved, first.";
  if (effectiveFrom < earliest)
    return (
      "A re-rate needs " + (version?.noticeDays ?? 90) + " days' written notice: choose " + earliest + " or later."
    );
  return "";
}

export const NOTICE_CHANNELS = [
  ["LETTER", "Letter"],
  ["EMAIL", "Email"],
  ["SMS", "SMS"],
  ["PORTAL", "Portal message"],
];

/**
 * NS-10: the notice form's problem, or "". The same bounds as the server: evidence 3–60 characters; issued no later
 * than today and no earlier than the day the version's rates were last written.
 */
export function noticeError({ evidenceRef, issuedOn } = {}, version, today) {
  const evidence = String(evidenceRef || "").trim();
  if (evidence.length < 3 || evidence.length > 60)
    return "Enter the reference of the notice sent (letter, mailing batch or message), 3 to 60 characters.";
  const date = issuedOn || today;
  if (date > today) return "A notice cannot be dated after today.";
  const written = String(version?.contentAt || version?.createdAt || "").slice(0, 10);
  if (written && date < written)
    return "A notice dated " + date + " predates the rates it gives notice of (written " + written + ").";
  return "";
}

/**
 * The plans a new table may be created for: existing plans that have no rate table yet and (SCRUM-48) the plans of
 * product configurations not released yet, which do not exist until their release. An unreleased plan covers only
 * the main insured, at its configuration's entry ages; its key names the configuration.
 */
export function creatablePlans(products, tables, configs = [], mainLifeType = "Main Insured") {
  const taken = new Set((tables || []).map((t) => t.product + "\u0000" + t.plan));
  const onSale = new Set();
  const out = [];
  for (const product of products || []) {
    for (const tier of product.tiers || []) {
      onSale.add(product.name + "\u0000" + tier.name);
      if (taken.has(product.name + "\u0000" + tier.name)) continue;
      out.push({
        key: product.name + "\u0000" + tier.name,
        product: product.name,
        plan: tier.name,
        cover: tier.cover,
        lives: (tier.lives || []).map((life) => life.lifeType),
      });
    }
  }
  for (const config of configs || []) {
    if (config.published) continue;
    const product = config.sellsAs || config.catalogueProduct || config.name;
    const plan = config.sellsAsPlan || config.plan || "Standard";
    const name = product + "\u0000" + plan;
    if (!product || onSale.has(name) || taken.has(name)) continue;
    out.push({
      key: name + "\u0000" + config.id,
      product,
      plan,
      cover: config.cover,
      lives: [mainLifeType],
      configuration: config.id,
      ages: [config.minAge, config.maxAge],
    });
  }
  return out;
}

/** The picker's label for a plan a new table may price. */
export function creatablePlanLabel(plan) {
  if (!plan) return "";
  const name = plan.product + " – " + plan.plan;
  return plan.configuration ? name + " · not released yet (" + plan.configuration + ")" : name;
}

const money = (text) => /^\d+(\.\d{1,2})?$/.test(String(text ?? "").trim());

/**
 * NS-09: problems with the new-table form before it is sent (the server checks again). Rows are band rows
 * {ageFrom, ageTo, premiums: {lifeType: text}}; cover is per life type, the main insured's being the cover basis.
 */
export function createProblems(form, mainLifeType = "Main Insured") {
  const problems = [];
  const f = form || {};
  if (!f.product || !f.plan) problems.push("Choose the product and plan.");
  if (!money(f.coverBasis) || !(Number(f.coverBasis) > 0))
    problems.push("Enter the main insured cover the rates are priced for (at most two decimals).");
  if (f.mode === "csv") {
    if (!String(f.csv || "").trim()) problems.push("Paste or upload the rate file.");
    return problems;
  }
  const lifeTypes = f.lifeTypes || [];
  const bands = f.bands || [];
  if (!bands.length) problems.push("Add at least one age band.");
  bands.forEach((band, i) => {
    const from = Number(band.ageFrom);
    const to = Number(band.ageTo);
    if (band.ageFrom === "" || band.ageTo === "" || !(from <= to) || from < 0)
      problems.push("Band " + (i + 1) + ": age from must be 0 or more and no more than age to.");
    for (const type of lifeTypes) {
      const premium = band.premiums?.[type];
      if (premium === "" || premium === undefined) continue;
      if (!money(premium) || !(Number(premium) > 0))
        problems.push("Band " + (i + 1) + ", " + type + ": premium must be above 0 with at most two decimals.");
    }
  });
  for (const type of lifeTypes) {
    const priced = bands
      .filter((b) => b.premiums?.[type] !== "" && b.premiums?.[type] !== undefined)
      .sort((a, b) => Number(a.ageFrom) - Number(b.ageFrom));
    for (let i = 1; i < priced.length; i++) {
      if (Number(priced[i].ageFrom) <= Number(priced[i - 1].ageTo))
        problems.push(
          type + ": " + priced[i].ageFrom + "–" + priced[i].ageTo + " overlaps " + priced[i - 1].ageFrom + "–" + priced[i - 1].ageTo + ".",
        );
    }
    if (priced.length && type !== mainLifeType && !(money(f.cover?.[type]) && Number(f.cover[type]) > 0))
      problems.push(type + ": enter a cover amount.");
  }
  if (!bands.some((b) => lifeTypes.some((t) => b.premiums?.[t] !== "" && b.premiums?.[t] !== undefined)))
    problems.push("Enter at least one premium.");
  return problems;
}

/** NS-09: the POST /admin/rate-tables body. The main insured is priced for the cover basis. */
export function createPayload(form, currency, mainLifeType = "Main Insured") {
  const f = form || {};
  const body = {
    product: f.product,
    plan: f.plan,
    currency,
    coverBasis: Number(f.coverBasis),
  };
  // SCRUM-48: the unreleased configuration whose plan the table prices.
  if (f.configuration) body.configuration = f.configuration;
  if (f.mode === "csv") return { ...body, csv: String(f.csv || "") };
  const rows = [];
  for (const band of f.bands || []) {
    for (const type of f.lifeTypes || []) {
      const premium = band.premiums?.[type];
      if (premium === "" || premium === undefined) continue;
      rows.push({
        lifeType: type,
        ageFrom: Number(band.ageFrom),
        ageTo: Number(band.ageTo),
        coverAmount: type === mainLifeType ? Number(f.coverBasis) : Number(f.cover?.[type]),
        monthlyPremium: Number(premium),
      });
    }
  }
  return { ...body, rows };
}

/** The status a list row shows for a table with no published version yet (a new table is a draft). */
export function listStatus(table) {
  if (table?.version) return table.version + (table.active ? " · Published" : " · Inactive");
  const s = table?.latestStatus;
  return s ? "None published · " + s.replace("_", " ").toLowerCase() : "None published";
}
