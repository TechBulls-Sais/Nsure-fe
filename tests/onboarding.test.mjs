// Nsure 05 regression tests (NS-14, NS-15): what the onboarding screens offer. The server enforces the same rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addedByMe,
  canResendInvite,
  inviteTokenFromPage,
  isActivationPage,
  kycBlockedReason,
  kycWaitingLabel,
  portalAccessLabel,
  staffCustomerPayload,
} from "../src/onboarding.js";

test("the invitation link opens the set-password page with its token", () => {
  assert.equal(isActivationPage("activate?token=abc_DEF-123"), true);
  assert.equal(inviteTokenFromPage("activate?token=abc_DEF-123"), "abc_DEF-123");
  assert.equal(isActivationPage("activate"), true);
  assert.equal(inviteTokenFromPage("activate"), "");
  assert.equal(isActivationPage("activities"), false);
  assert.equal(isActivationPage("customers"), false);
});

test("staff never send a customer's password, even when the browser filled one in", () => {
  const sent = staffCustomerPayload({ name: "Dineo", username: " Dineo.K ", password: "typed-by-staff" });
  assert.equal("password" in sent, false);
  assert.equal(sent.username, "dineo.k");
  assert.equal(staffCustomerPayload({ name: "No login", username: "" }).username, undefined);
});

test("the person who added a customer is not offered KYC verification", () => {
  const customer = { kycStatus: "PENDING", onboardedBy: "onboarding" };
  assert.equal(addedByMe(customer, "Onboarding"), true);
  assert.match(kycBlockedReason(customer, "onboarding", null), /someone else/);
  assert.equal(kycBlockedReason(customer, "onboarding2", { waitingFor: "INDEPENDENT_REVIEW" }), null);
});

test("KYC without identity evidence waits for the evidence", () => {
  const customer = { kycStatus: "PENDING", onboardedBy: "onboarding" };
  assert.match(kycBlockedReason(customer, "onboarding2", { waitingFor: "EVIDENCE" }), /identity evidence/);
  assert.equal(kycWaitingLabel(customer, { waitingFor: "EVIDENCE" }), "Waiting for identity evidence");
  assert.equal(
    kycWaitingLabel(customer, { waitingFor: "INDEPENDENT_REVIEW" }),
    "Waiting for an independent KYC review (added by onboarding)",
  );
  assert.equal(kycWaitingLabel({ kycStatus: "VERIFIED" }, null), "");
  assert.equal(kycBlockedReason({ kycStatus: "VERIFIED" }, "x", null), "KYC is already verified");
});

test("an invitation can be sent again only while the customer has not chosen a password", () => {
  assert.equal(canResendInvite({ portalAccess: "INVITED" }), true);
  assert.equal(canResendInvite({ portalAccess: "ACTIVE" }), false);
  assert.equal(canResendInvite({ portalAccess: "" }), false);
  assert.match(portalAccessLabel({ portalAccess: "INVITED" }), /Invitation sent/);
  assert.equal(portalAccessLabel({ portalAccess: "", loginUsername: "legacy" }), "Active");
  assert.equal(portalAccessLabel({ portalAccess: "" }), "No portal sign-in");
});
