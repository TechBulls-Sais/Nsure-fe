// Staff portfolio scope (NS-SH11-002): a new desk user sees no records until a portfolio row is recorded, and
// Access → Users is where an administrator records it. The server decides what each user sees.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isStaff,
  isSuperAdminUser,
  portfolioSummary,
  scopePayload,
  scopeProblems,
  scopesFor,
} from "../src/security/portfolioScope.js";

const roles = new Map([
  [1, { id: 1, name: "Super Admin", deskAccess: true }],
  [2, { id: 2, name: "Claims Manager", deskAccess: true }],
  [3, { id: 3, name: "Policyholder / End User", deskAccess: false }],
  [4, { id: 4, name: "Old desk role", deskAccess: true, disabled: true }],
]);

test("a staff user with no portfolio row is flagged as seeing nothing", () => {
  const summary = portfolioSummary([], { staff: true });
  assert.equal(summary.label, "None: sees no records");
  assert.equal(summary.tone, "red");
});

test("ALL is the whole book; narrower rows replace it and say so", () => {
  assert.deepEqual(portfolioSummary([{ kind: "ALL", ref: "ALL" }]), {
    label: "Whole book",
    tone: "green",
  });
  assert.deepEqual(
    portfolioSummary([
      { kind: "PRODUCT", ref: "Term Life" },
      { kind: "POLICY", ref: "POL-1" },
      { kind: "POLICY", ref: "POL-2" },
    ]),
    { label: "1 product, 2 policies", tone: "blue" },
  );
  const mixed = portfolioSummary([
    { kind: "ALL", ref: "ALL" },
    { kind: "INTERMEDIARY", ref: "BRK-1" },
  ]);
  assert.equal(mixed.label, "1 intermediary (replaces whole book)");
  assert.equal(mixed.tone, "amber");
});

test("a super admin and a user without desk access are not limited", () => {
  assert.equal(
    portfolioSummary([], { superAdmin: true }).label,
    "Whole book (Super Admin)",
  );
  assert.equal(
    portfolioSummary([], { staff: false }).label,
    "Not limited (no desk access)",
  );
});

test("staff and super admin follow the user's enabled roles", () => {
  assert.equal(isStaff({ roleIds: [2] }, roles), true);
  assert.equal(isStaff({ roleIds: [3] }, roles), false);
  assert.equal(
    isStaff({ roleIds: [4] }, roles),
    false,
    "a disabled role grants nothing",
  );
  assert.equal(isSuperAdminUser({ roleIds: [1, 2] }, roles), true);
  assert.equal(isSuperAdminUser({ roleIds: [2] }, roles), false);
  assert.equal(
    isSuperAdminUser({ roles: ["Super Admin"] }, new Map()),
    true,
    "falls back to role names",
  );
});

test("rows are matched to a user case-insensitively, as the server does", () => {
  const rows = [
    { id: 1, username: "claimsmanager", kind: "ALL", ref: "ALL" },
    { id: 2, username: "assessor", kind: "ALL", ref: "ALL" },
  ];
  assert.deepEqual(
    scopesFor(rows, "ClaimsManager").map((r) => r.id),
    [1],
  );
});

test("a new row is checked before it is sent", () => {
  assert.deepEqual(scopeProblems({ kind: "" }), [
    "Choose what this user may see.",
  ]);
  assert.deepEqual(scopeProblems({ kind: "ALL" }), []);
  assert.deepEqual(
    scopeProblems({ kind: "ALL" }, [{ kind: "ALL", ref: "ALL" }]),
    ["The whole book is already recorded."],
  );
  assert.deepEqual(scopeProblems({ kind: "POLICY", ref: "  " }), [
    "Enter the policy number.",
  ]);
  assert.deepEqual(
    scopeProblems({ kind: "PRODUCT", ref: "Term Life" }, [
      { kind: "PRODUCT", ref: "Term Life" },
    ]),
    ["Product Term Life is already recorded."],
  );
  assert.deepEqual(
    scopeProblems({ kind: "PRODUCT", ref: "Term Life" }, [
      { kind: "ALL", ref: "ALL" },
    ]),
    [],
  );
});

test("the POST body carries ALL as its own reference, like the server's default rows", () => {
  assert.deepEqual(
    scopePayload("claimsmanager", { kind: "ALL", ref: "ignored" }),
    {
      username: "claimsmanager",
      kind: "ALL",
      ref: "ALL",
    },
  );
  assert.deepEqual(
    scopePayload("assessor", { kind: "customer", ref: " CUS-9 " }),
    {
      username: "assessor",
      kind: "CUSTOMER",
      ref: "CUS-9",
    },
  );
});

test("Access → Users loads the portfolio, shows it per user and offers the editor", () => {
  const source = readFileSync(
    new URL("../src/AccessAdmin.jsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /get\("\/portfolio-scopes", allow\.readUsers\)/);
  assert.match(
    source,
    /columns=\{\["Username", "Roles", "Portfolio", "Status"\]\}/,
  );
  assert.match(source, /<PortfolioDialog/);
  assert.match(
    source,
    /request\(session, "\/portfolio-scopes", \{ method: "POST", body \}\)/,
  );
  assert.match(
    source,
    /request\(session, "\/portfolio-scopes\/" \+ row\.id, \{ method: "DELETE" \}\)/,
  );
  assert.match(
    source,
    /Set their portfolio so they can see customers, policies and claims\./,
  );
});
