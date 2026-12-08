// Nsure 05 (NS-13, NS-14, NS-15): onboarding rules the screens show. The server enforces every one of them; these
// helpers only decide what to say and which buttons to offer, so they are plain functions with unit tests.

/** The invitation token from the page part of the address ("activate?token=…"), or "" when there is none. */
export function inviteTokenFromPage(page) {
  const text = String(page || "");
  const query = text.includes("?") ? text.slice(text.indexOf("?") + 1) : "";
  return new URLSearchParams(query).get("token") || "";
}

/** True for the customer's set-your-password page, whoever is signed in. */
export function isActivationPage(page) {
  return String(page || "").split("?")[0] === "activate";
}

/** How a customer's portal access reads in the staff screens. */
export function portalAccessLabel(customer) {
  switch (customer?.portalAccess) {
    case "INVITED":
      return "Invitation sent: waiting for the customer to choose a password";
    case "ACTIVE":
      return "Active";
    default:
      return customer?.loginUsername ? "Active" : "No portal sign-in";
  }
}

/** Whether staff may send the portal invitation again (only before the customer has chosen a password). */
export function canResendInvite(customer) {
  return customer?.portalAccess === "INVITED";
}

/** Same rule as the server: someone other than who added the customer verifies their KYC. */
export function addedByMe(customer, username) {
  const maker = String(customer?.onboardedBy || "").trim().toLowerCase();
  return Boolean(maker) && maker === String(username || "").trim().toLowerCase();
}

/**
 * Why "Mark KYC successful" is not offered for this customer to this user, or null when it is. `kycRecord` is the
 * optional GET /portfolio/customers/{ref}/kyc-record answer (it knows whether evidence is on file).
 */
export function kycBlockedReason(customer, username, kycRecord) {
  if (!customer) return "Select a customer";
  if (customer.kycStatus === "VERIFIED") return "KYC is already verified";
  if (addedByMe(customer, username)) {
    return "You added this customer, so someone else checks the evidence and verifies their KYC";
  }
  if (kycRecord && kycRecord.waitingFor === "EVIDENCE") {
    return "Waiting for identity evidence: upload their Omang or passport and have it released first";
  }
  return null;
}

/** The pending-verification state in words, for the customer record. */
export function kycWaitingLabel(customer, kycRecord) {
  if (!customer || customer.kycStatus !== "PENDING") return "";
  if (kycRecord?.waitingFor === "EVIDENCE") return "Waiting for identity evidence";
  const maker = customer.onboardedBy || kycRecord?.onboardedBy;
  return maker ? "Waiting for an independent KYC review (added by " + maker + ")" : "Waiting for KYC review";
}

/** Staff never send a password for a customer (NS-15): the form's answer without one. */
export function staffCustomerPayload(form) {
  const { password, ...rest } = form || {};
  void password;
  const username = String(rest.username || "").trim().toLowerCase();
  return { ...rest, username: username || undefined };
}
