// Staff portfolio scope (NS-SH11-002): a desk user sees no customers, policies or claims until a portfolio row is
// recorded for them. A row of kind ALL is the whole book; any narrower row (customer, policy, product, intermediary,
// scheme) replaces ALL. A super administrator always sees the book. The server (nsure-be PortfolioScope) decides
// what each user sees; these helpers only describe it and check a new row before it is sent.

export const SCOPE_KINDS = [
  {
    kind: "ALL",
    label: "Whole book",
    refLabel: "",
    hint: "Every customer, policy and claim.",
  },
  {
    kind: "CUSTOMER",
    label: "Customer",
    refLabel: "Customer reference",
    hint: "One customer and their policies.",
  },
  {
    kind: "POLICY",
    label: "Policy",
    refLabel: "Policy number",
    hint: "One policy and its claims.",
  },
  {
    kind: "PRODUCT",
    label: "Product",
    refLabel: "Product name",
    hint: "Every policy of one product.",
  },
  {
    kind: "INTERMEDIARY",
    label: "Intermediary",
    refLabel: "Intermediary reference",
    hint: "The policies assigned to one agent or broker.",
  },
  {
    kind: "SCHEME",
    label: "Scheme",
    refLabel: "Scheme reference",
    hint: "One group scheme and its members.",
  },
];

const BY_KIND = new Map(SCOPE_KINDS.map((k) => [k.kind, k]));

export const kindLabel = (kind) =>
  BY_KIND.get(String(kind || "").toUpperCase())?.label || String(kind || "");

/** The scope rows of one user, matched case-insensitively as the server does. */
export function scopesFor(rows, username) {
  const name = String(username || "").toLowerCase();
  return (rows || []).filter(
    (row) => String(row.username || "").toLowerCase() === name,
  );
}

/** A user is staff when one of their enabled roles gives desk access (AppUser.isStaffUser). Only staff are limited. */
export function isStaff(user, rolesById) {
  const roles = (user?.roleIds || [])
    .map((id) => rolesById?.get(id))
    .filter(Boolean);
  if (roles.length)
    return roles.some((role) => !role.disabled && role.deskAccess);
  return (user?.roles || []).length > 0;
}

export function isSuperAdminUser(user, rolesById) {
  const roles = (user?.roleIds || [])
    .map((id) => rolesById?.get(id))
    .filter(Boolean);
  if (roles.length)
    return roles.some((role) => !role.disabled && isSuperAdmin(role));
  return (user?.roles || []).some(
    (name) => String(name).trim().toLowerCase() === "super admin",
  );
}

const isSuperAdmin = (role) =>
  String(role?.name || "")
    .trim()
    .toLowerCase() === "super admin";

/**
 * What a user may see, in a few words, and how loudly to say it: tone "red" when a staff user sees nothing (the
 * reason a new user's lists are empty), "amber" when ALL is recorded but narrower rows replace it.
 */
export function portfolioSummary(
  rows,
  { staff = true, superAdmin = false } = {},
) {
  if (superAdmin) return { label: "Whole book (Super Admin)", tone: "gray" };
  if (!staff) return { label: "Not limited (no desk access)", tone: "gray" };
  const list = rows || [];
  if (!list.length) return { label: "None: sees no records", tone: "red" };
  const narrower = list.filter(
    (row) => String(row.kind).toUpperCase() !== "ALL",
  );
  const whole = narrower.length < list.length;
  if (!narrower.length) return { label: "Whole book", tone: "green" };
  const counts = new Map();
  for (const row of narrower) {
    const label = kindLabel(row.kind).toLowerCase();
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  const parts = [...counts.entries()].map(
    ([label, n]) => n + " " + (n === 1 ? label : plural(label)),
  );
  return {
    label: parts.join(", ") + (whole ? " (replaces whole book)" : ""),
    tone: whole ? "amber" : "blue",
  };
}

const plural = (label) =>
  label.endsWith("y") ? label.slice(0, -1) + "ies" : label + "s";

/** Problems with a new row before it is sent; the server checks again (the reference must exist). */
export function scopeProblems(form, existing = []) {
  const kind = String(form?.kind || "").toUpperCase();
  if (!BY_KIND.has(kind)) return ["Choose what this user may see."];
  if (kind === "ALL") {
    return existing.some((row) => String(row.kind).toUpperCase() === "ALL")
      ? ["The whole book is already recorded."]
      : [];
  }
  const ref = String(form?.ref || "").trim();
  if (!ref)
    return ["Enter the " + BY_KIND.get(kind).refLabel.toLowerCase() + "."];
  const duplicate = existing.some(
    (row) =>
      String(row.kind).toUpperCase() === kind &&
      String(row.ref || "").trim() === ref,
  );
  return duplicate
    ? [kindLabel(kind) + " " + ref + " is already recorded."]
    : [];
}

/** The POST /portfolio-scopes body. ALL carries the reference "ALL", as the server's own default rows do. */
export function scopePayload(username, form) {
  const kind = String(form?.kind || "").toUpperCase();
  return {
    username,
    kind,
    ref: kind === "ALL" ? "ALL" : String(form?.ref || "").trim(),
  };
}
