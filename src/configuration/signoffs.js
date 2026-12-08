// Nsure 01 (NS-03): product release sign-offs. The server decides who may sign off and activate (distinct people,
// never the maker or the approver, one function each) and sends its answer as `allowedActions`; these helpers only
// turn that answer into what the release drawer shows and offers. They never widen it.

export const SIGN_OFF_FUNCTIONS = ["FINANCE", "LEGAL", "COMMERCIAL"];

/** "FINANCE" → "Finance". */
export function functionLabel(fn) {
  const text = String(fn || "");
  return text ? text.charAt(0) + text.slice(1).toLowerCase() : "";
}

/** Whether the signed-in user may give (approve or reject) this function's sign-off now. */
export function canSignOff(status, fn) {
  return Boolean(status?.allowedActions?.includes("SIGN_OFF_" + fn));
}

/** The functions this user may sign off now, in the usual order. */
export function signableFunctions(status) {
  return SIGN_OFF_FUNCTIONS.filter((fn) => canSignOff(status, fn));
}

/**
 * Whether to offer Activate: the release is in the Activate step, and, when the sign-offs are enforced, the server
 * says this user may activate (sign-offs complete, and the user neither made the release nor signed it off).
 */
export function canActivateRelease(checklist) {
  if (!checklist?.actions?.includes("activate")) return false;
  const s = checklist.signOffs;
  if (!s || !s.enforced) return true;
  return Boolean(s.allowedActions?.includes("ACTIVATE"));
}

/** One line per function for the drawer: its state, who decided or who still can, and why this user cannot. */
export function signOffRows(status) {
  return (status?.functions || []).map((f) => {
    const state = !f.required
      ? "Not required"
      : f.decision === "APPROVED"
        ? "Signed off"
        : f.decision === "REJECTED"
          ? "Rejected"
          : "Outstanding";
    const tone = state === "Signed off" ? "green" : state === "Rejected" ? "red" : state === "Outstanding" ? "amber" : undefined;
    const roles = (f.roles || []).join(", ");
    const waitingFor =
      state === "Outstanding"
        ? (f.eligibleUsers || []).length
          ? "Any of: " + f.eligibleUsers.join(", ") + (roles ? " (" + roles + ")" : "")
          : roles
            ? "Nobody eligible yet in " + roles + ": the maker and the approver cannot sign"
            : "No role holds " + f.permission + " yet"
        : "";
    return {
      function: f.function,
      label: functionLabel(f.function),
      state,
      tone,
      by: f.signedBy || "",
      at: f.signedAt || null,
      note: f.note || "",
      waitingFor,
      youCanSign: Boolean(f.youCanSign),
      youCannotSignBecause: f.youCannotSignBecause || "",
    };
  });
}

/** The short summary under the sign-off table. */
export function signOffSummary(status) {
  if (!status) return "";
  if (!status.enforced) return "Functional sign-offs are switched off in this installation.";
  if (status.revisionStatus === "RELEASED") return "Signed off and released.";
  const blockers = status.blockers || [];
  if (blockers.some((b) => b.code === "NOT_APPROVED")) return "Sign-offs are given once the release is approved.";
  const general = blockers.find((b) => !b.function);
  if (general) return general.message;
  const rejected = blockers.filter((b) => b.code === "REJECTED");
  if (rejected.length) return rejected.map((b) => b.message).join(" ");
  const outstanding = status.outstanding || [];
  if (outstanding.length) return "Waiting for " + outstanding.map(functionLabel).join(", ") + " sign-off.";
  return "All required sign-offs are in.";
}

/** The body of a sign-off; a rejection needs a reason (the server refuses one without). */
export function signOffPayload(fn, decision, note) {
  const text = String(note || "").trim();
  if (decision === "REJECTED" && !text) {
    throw new Error("Say why " + functionLabel(fn) + " rejects the release.");
  }
  return { function: fn, decision: decision === "REJECTED" ? "REJECTED" : "APPROVED", note: text || undefined };
}

/** A sign-off requirement row's scope, as read. */
export function policyScopeLabel(policy) {
  if (!policy) return "";
  return policy.scopeType === "DEFAULT" ? "Every product (default)" : (policy.scopeType === "DOMAIN" ? "Domain " : "Product ") + policy.scopeValue;
}

/** The body of a requirement change proposal, cleaned; the server checks it again. */
export function policyProposal(form) {
  const scopeType = form?.scopeType || "PRODUCT";
  const functions = SIGN_OFF_FUNCTIONS.filter((fn) => form?.functions?.includes(fn));
  if (!functions.length) throw new Error("At least one function must sign off a release.");
  const reason = String(form?.reason || "").trim();
  if (!reason) throw new Error("Say why the sign-off requirement changes.");
  const scopeValue = scopeType === "DEFAULT" ? "*" : String(form?.scopeValue || "").trim();
  if (!scopeValue) throw new Error("Name the product or domain the requirement applies to.");
  return { scopeType, scopeValue, functions, reason };
}
