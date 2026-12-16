import React, { useEffect, useId, useState } from "react";
import { AWAITING_APPROVAL_MESSAGE, awaitingApproval, fetchFile, request } from "./api";
import { Dialog, can, pula, useConfirm } from "./ui/workspace";
import "./access.css";
import { CURRENCY, formatWhen } from "./data";
import { todayIso } from "./data";
import {
  SCOPE_KINDS,
  isStaff,
  isSuperAdminUser,
  kindLabel,
  portfolioSummary,
  scopePayload,
  scopeProblems,
  scopesFor,
} from "./security/portfolioScope";

// Access administration: roles, the permission vocabulary, users and claim approval limits. The page opens with any
// of READ_ROLE, READ_USER or READ_PERMISSION, and each tab and action shows only with the code its endpoint checks
// (nsure-be ApiAccessRules). A write may come back 202 AWAITING_APPROVAL when maker-checker applies: it is then
// waiting for a second person, not failed.

// Identity changes always need a second person (Nsure Life NS-UX-004): their checker cannot be switched off. Creating
// or deleting a user who has access is one of them (D-03); a login with no access is applied at once.
const FOUR_EYES_LOCKED = new Set(["CREATE_USER", "UPDATE_USER", "DELETE_USER", "UPDATE_ROLE", "PERMISSIONS_ROLE"]);

// The Super Admin role keeps these so a mistaken edit cannot lock every administrator out of role grants.
const ADMIN_LIFELINE = new Set(["PERMISSIONS_ROLE", "CHECKER_PERMISSIONS_ROLE"]);

// Break-glass codes: held by no role, given only as time-limited emergency access (Nsure Life NS-SH11-003).
const BREAK_GLASS = [
  ["UPDATE_CONTROL", "Change an operational control"],
  ["OVERRIDE_CLAIM_FOUR_EYES", "Approve a claim you assessed (four-eyes override)"],
  ["PUBLISH_OWN_RATE_TABLE", "Publish a rate version you drafted"],
];
const MAX_EMERGENCY_HOURS = 8;

const CHECKER_CODES = [
  "CHECKER_CREATE_USER",
  "CHECKER_UPDATE_USER",
  "CHECKER_DELETE_USER",
  "CHECKER_UPDATE_ROLE",
  "CHECKER_PERMISSIONS_ROLE",
];

// There is exactly one Super Admin role, recognised by its reserved name, as the server does (RoleCommandHandler).
const isSuperAdminRole = (role) => String(role?.name || "").trim().toLowerCase() === "super admin";

// A role that gives access (desk access, any permission, or Super Admin): creating or deleting its holder needs a
// second person, as the server decides (UserCommandHandler). An unknown role is treated as giving access.
const givesAccess = (role) => !role || role.deskAccess || (role.permissions || []).length > 0 || isSuperAdminRole(role);

const PROTECTED_ROLE_NOTE =
  "A protected role is held by portal customers, so it can never be given permissions or desk access, and it " +
  "cannot be renamed, disabled or deleted.";

export default function AccessAdmin({ session, notify, profile }) {
  const allow = {
    readRoles: can(profile, "READ_ROLE"),
    createRole: can(profile, "CREATE_ROLE"),
    updateRole: can(profile, "UPDATE_ROLE"),
    deleteRole: can(profile, "DELETE_ROLE"),
    grant: can(profile, "PERMISSIONS_ROLE"),
    readPermissions: can(profile, "READ_PERMISSION"),
    updatePermission: can(profile, "UPDATE_PERMISSION"),
    readUsers: can(profile, "READ_USER"),
    createUser: can(profile, "CREATE_USER"),
    updateUser: can(profile, "UPDATE_USER"),
    deleteUser: can(profile, "DELETE_USER"),
    readAudit: can(profile, "READ_AUDIT"),
    check: CHECKER_CODES.some((code) => can(profile, code)),
    grantEmergency: can(profile, "GRANT_EMERGENCY_ACCESS"),
    reviewEmergency: can(profile, "REVIEW_EMERGENCY_ACCESS"),
    reviewAccess: can(profile, "REVIEW_ACCESS"),
  };
  const readEmergency = allow.grantEmergency || allow.reviewEmergency || allow.readAudit;
  const tabs = [
    allow.readRoles && ["roles", "Roles"],
    allow.readPermissions && ["permissions", "Permissions"],
    allow.readUsers && ["users", "Users"],
    allow.readRoles && ["limits", "Approval limits"],
    allow.readAudit && ["approvals", "Approvals"],
    allow.readAudit && ["evidence", "Audit evidence"],
    readEmergency && ["emergency", "Emergency access"],
    (allow.reviewAccess || allow.readAudit) && ["review", "Access review"],
    allow.readAudit && ["security", "Security events"],
  ].filter(Boolean);
  const [tab, setTab] = useState(() => tabs[0]?.[0] || "roles");
  const [roles, setRoles] = useState([]);
  const [permissions, setPermissions] = useState([]);
  const [users, setUsers] = useState([]);
  const [pending, setPending] = useState([]);
  const [emergency, setEmergency] = useState([]);
  const [limits, setLimits] = useState([]);
  const [scopes, setScopes] = useState([]);
  const [portfolioUser, setPortfolioUser] = useState(null);
  const [editor, setEditor] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();

  async function confirmDelete(kind, name) {
    return confirm({
      title: `Delete ${kind} ${name}?`,
      message: (
        <>
          The {kind} <strong>{name}</strong> is deleted permanently. This cannot be undone.
        </>
      ),
      confirmLabel: `Delete ${kind}`,
      tone: "danger",
    });
  }

  async function load() {
    // Each list loads only with its own read permission; a list the user may not read stays empty.
    const get = (path, allowed) =>
      allowed
        ? request(session, path)
            .then((r) => r.data || [])
            .catch((err) => {
              if (err.status === 403) return [];
              throw err;
            })
        : Promise.resolve([]);
    const [rolesD, permissionsD, usersD, limitsD, pendingD, emergencyD, scopesD] = await Promise.all([
      get("/roles", allow.readRoles),
      get("/permissions", allow.readPermissions),
      get("/users", allow.readUsers),
      get("/admin/approval-authorities", allow.readRoles),
      get("/audits?status=AWAITING_APPROVAL&size=200", allow.readAudit),
      get("/admin/emergency-access", readEmergency),
      // NS-SH11-002: a desk user sees no records until a portfolio row is recorded for them.
      get("/portfolio-scopes", allow.readUsers),
    ]);
    setRoles(rolesD);
    setPermissions(permissionsD);
    setUsers(usersD);
    setPending(Array.isArray(pendingD) ? pendingD : pendingD.items || []);
    setEmergency(emergencyD);
    setLimits(limitsD.map((row) => ({ ...row, id: row.roleId })));
    setScopes(scopesD);
  }

  useEffect(() => {
    let active = true;
    load().catch((err) => {
      if (active) setError(err.message);
    });
    return () => {
      active = false;
    };
  }, [session]);

  /** Runs a write (or several), reloads, and says whether it took effect or awaits a second person. */
  async function run(work, saved) {
    setBusy(true);
    setError("");
    try {
      const outcome = await work();
      const pending = [].concat(outcome ?? []).some(awaitingApproval);
      await load();
      setEditor(null);
      const message = typeof saved === "function" ? saved(pending) : pending ? AWAITING_APPROVAL_MESSAGE : saved;
      notify(message, pending ? "info" : "success");
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const rolesById = new Map(roles.map((role) => [role.id, role]));
  const maySeeRole = (role) => !isSuperAdminRole(role) || profile?.superAdmin;

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">ADMINISTRATION</div>
          <h1>Access</h1>
          <p className="subtitle">
            Roles, the permissions they grant, the people who hold them, and how much each role may approve.
          </p>
        </div>
      </div>
      {error && !editor && <p className="form-error">{error}</p>}
      <div className="access-tabs" role="tablist">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={"filter-tab " + (tab === key ? "active" : "")}
            onClick={() => {
              setTab(key);
              setEditor(null);
              setError("");
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "roles" && allow.readRoles && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Roles</h2>
              <p className="subtitle">
                Choose which permissions each role may use. Desk access makes a role&apos;s holders staff.
              </p>
            </div>
            {allow.createRole && (
              <button className="btn secondary" onClick={() => setEditor({ kind: "role", record: emptyRole() })}>
                New role
              </button>
            )}
          </div>
          <ResourceTable
            columns={["Role", "Description", "Desk access", "Permissions", "Status"]}
            rows={roles}
            render={(role) => (
              <>
                <td>
                  <span className="access-name-cell">
                    {role.name}
                    {role.protectedRole && (
                      <span className="badge gray" title={PROTECTED_ROLE_NOTE}>
                        <span className="status-dot" />
                        Protected
                      </span>
                    )}
                  </span>
                </td>
                <td>{role.description}</td>
                <td>{role.deskAccess ? "Yes" : "No"}</td>
                <td>{role.permissions?.length || 0}</td>
                <td>{role.disabled ? "Disabled" : "Active"}</td>
              </>
            )}
            editable={() => true}
            editLabel={(role) =>
              maySeeRole(role) && (allow.updateRole || (allow.grant && !role.protectedRole)) ? "Edit" : "View"
            }
            removable={(role) => allow.deleteRole && !isSuperAdminRole(role) && !role.protectedRole}
            onEdit={(role) => setEditor({ kind: "role", record: role })}
            onDelete={async (role) => {
              if (!(await confirmDelete("role", role.name))) return;
              run(
                () =>
                  request(session, "/roles/" + role.id, { method: "DELETE", idempotencyKey: crypto.randomUUID() }),
                "Role deleted.",
              );
            }}
          />
        </section>
      )}

      {tab === "permissions" && allow.readPermissions && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Permissions</h2>
              <p className="subtitle">
                The codes the application checks before an action. They are defined in the application, so they
                can be relabelled and regrouped here but not added or deleted.
              </p>
            </div>
          </div>
          <ResourceTable
            columns={["Code", "Function", "Group", "Maker-checker", "Entity", "Action"]}
            rows={permissions}
            render={(permission) => (
              <>
                <td>
                  {permission.code}
                  {permission.capability && <span className="access-capability">{permission.capability}</span>}
                </td>
                <td>{permission.functionName || "—"}</td>
                <td>{permission.grouping}</td>
                <td>{permission.canMakerChecker ? "Yes" : "No"}</td>
                <td>{permission.entityName || "—"}</td>
                <td>{permission.actionName || "—"}</td>
              </>
            )}
            editable={() => allow.updatePermission}
            onEdit={(permission) => setEditor({ kind: "permission", record: permission })}
          />
        </section>
      )}

      {tab === "users" && allow.readUsers && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Users</h2>
              <p className="subtitle">
                Assign one or more roles to each person. A staff user sees no customers, policies or claims until
                their portfolio is set.
              </p>
            </div>
            {allow.createUser && (
              <button
                className="btn secondary"
                onClick={() =>
                  setEditor({
                    kind: "user",
                    record: emptyUser(),
                  })
                }
              >
                New user
              </button>
            )}
          </div>
          <ResourceTable
            columns={["Username", "Roles", "Portfolio", "Status"]}
            rows={users}
            render={(user) => {
              const summary = portfolioSummary(scopesFor(scopes, user.username), {
                staff: isStaff(user, rolesById),
                superAdmin: isSuperAdminUser(user, rolesById),
              });
              return (
                <>
                  <td>{user.username}</td>
                  <td>{(user.roles || []).join(", ") || "None"}</td>
                  <td>
                    <span className="access-name-cell">
                      <span className={"badge " + summary.tone} data-testid={"portfolio-" + user.username}>
                        <span className="status-dot" />
                        {summary.label}
                      </span>
                      <button type="button" className="btn secondary" onClick={() => setPortfolioUser(user)}>
                        Portfolio
                      </button>
                    </span>
                  </td>
                  <td>{user.enabled ? "Active" : "Disabled"}</td>
                </>
              );
            }}
            editable={() => allow.updateUser}
            removable={(user) => allow.deleteUser && user.username !== "admin" && user.username !== "system"}
            onEdit={(user) => setEditor({ kind: "user", record: { ...user, password: "" } })}
            onDelete={async (user) => {
              if (!(await confirmDelete("user", user.username))) return;
              run(
                () =>
                  request(session, "/users/" + user.id, { method: "DELETE", idempotencyKey: crypto.randomUUID() }),
                "User deleted.",
              );
            }}
          />
        </section>
      )}

      {tab === "limits" && allow.readRoles && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Claim approval limits</h2>
              <p className="subtitle">
                The largest payout each role may approve. A role with no limit is unlimited; someone holding
                several approving roles gets the highest of their limits. No role is exempt by name.
              </p>
            </div>
          </div>
          <ResourceTable
            columns={["Role", "Approves claims", "Approval limit"]}
            rows={limits}
            render={(row) => (
              <>
                <td>{row.roleName}</td>
                <td>{row.approvesClaims ? "Yes" : "No"}</td>
                <td>{row.maxPayoutAmount == null ? "Unlimited" : pula(row.maxPayoutAmount)}</td>
              </>
            )}
            editable={() => allow.updateRole}
            editLabel={(row) => (row.maxPayoutAmount == null ? "Set limit" : "Change limit")}
            onEdit={(row) => setEditor({ kind: "limit", record: { ...row, amount: row.maxPayoutAmount ?? "" } })}
            removable={(row) => allow.updateRole && row.maxPayoutAmount != null}
            removeLabel="Remove limit"
            onDelete={async (row) => {
              const ok = await confirm({
                title: `Remove the limit on ${row.roleName}?`,
                message: (
                  <>
                    <strong>{row.roleName}</strong> becomes unlimited: its holders may approve a payout of any size.
                  </>
                ),
                confirmLabel: "Remove limit",
                tone: "danger",
              });
              if (!ok) return;
              run(
                () => request(session, "/admin/approval-authorities/" + row.roleId, { method: "DELETE" }),
                row.roleName + " now has no approval limit.",
              );
            }}
          />
        </section>
      )}
      {tab === "limits" && (can(profile, "APPROVE_CLAIM") || allow.readRoles) && (
        <DelegationsPanel session={session} notify={notify} profile={profile} />
      )}

      {tab === "approvals" && allow.readAudit && (
        <ApprovalsPanel
          pending={pending}
          users={users}
          profile={profile}
          busy={busy}
          decide={(command, verdict) =>
            run(
              () => request(session, "/audits/" + command.id + "/" + verdict, { method: "POST" }),
              verdict === "approve" ? "Change approved and applied." : "Change rejected.",
            )
          }
        />
      )}

      {tab === "evidence" && allow.readAudit && <EvidencePanel session={session} />}

      {tab === "emergency" && readEmergency && (
        <EmergencyPanel
          grants={emergency}
          users={users}
          rolesById={rolesById}
          profile={profile}
          allow={allow}
          busy={busy}
          error={error}
          confirm={confirm}
          run={run}
          session={session}
        />
      )}

      {tab === "review" && (allow.reviewAccess || allow.readAudit) && (
        <AccessReviewPanel session={session} notify={notify} profile={profile} allow={allow} />
      )}

      {tab === "security" && allow.readAudit && (
        <SecurityEventsPanel session={session} notify={notify} profile={profile} />
      )}

      {tabs.length === 0 && (
        <section className="panel">
          <p className="subtitle">
            You do not hold a permission to read roles, permissions, users, approvals or emergency access.
          </p>
        </section>
      )}

      {editor && (
        <Editor
          editor={editor}
          setEditor={setEditor}
          roles={roles}
          rolesById={rolesById}
          permissions={permissions}
          profile={profile}
          allow={allow}
          busy={busy}
          error={error}
          onSave={(form) =>
            editor.kind === "role"
              ? run(() => saveRole(session, editor.record, form, allow), (pending) =>
                  pending
                    ? AWAITING_APPROVAL_MESSAGE +
                      (!form.id && (form.permissions || []).length
                        ? " Set its permissions once the role is approved."
                        : "")
                    : form.id
                      ? "Role updated."
                      : "Role created.",
                )
              : editor.kind === "permission"
                ? run(() => savePermission(session, form), "Permission updated.")
                : editor.kind === "limit"
                  ? run(
                      () =>
                        request(session, "/admin/approval-authorities/" + form.roleId, {
                          method: "PUT",
                          body: { maxPayoutAmount: Number(form.amount) },
                        }),
                      form.roleName + " may now approve up to " + pula(form.amount) + ".",
                    )
                  : run(() => saveUser(session, form), (pending) =>
                      pending
                        ? AWAITING_APPROVAL_MESSAGE + (form.id ? "" : " Set their portfolio once the user is approved.")
                        : form.id
                          ? "User updated."
                          : "User created. Set their portfolio so they can see customers, policies and claims.",
                    )
          }
        />
      )}

      {portfolioUser && (
        <PortfolioDialog
          session={session}
          notify={notify}
          user={portfolioUser}
          rows={scopesFor(scopes, portfolioUser.username)}
          staff={isStaff(portfolioUser, rolesById)}
          superAdmin={isSuperAdminUser(portfolioUser, rolesById)}
          mayChange={allow.updateUser}
          confirm={confirm}
          reload={load}
          onClose={() => setPortfolioUser(null)}
        />
      )}
    </>
  );
}

const when = (value) =>
  formatWhen(value, { dateStyle: "medium", timeStyle: "short" }) || "—";

/** A one-line description of a pending command's body: grants and removals, or the fields it changes. */
/**
 * NS-SH10-003: an approver lends a higher claim approval limit to a colleague who also approves claims, for a time,
 * never above their own limit. The server works out each user's effective limit.
 */
function DelegationsPanel({ session, notify, profile }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ delegate: "", maxAmount: "", validTo: "", reason: "" });
  const [error, setError] = useState("");
  const load = () =>
    request(session, "/admin/approval-delegations")
      .then((r) => setData(r.data))
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);
  const run = async (fn, done) => {
    setError("");
    try {
      const r = await fn();
      setData(r.data);
      notify?.(done);
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Delegated approval authority</h2>
          <p className="subtitle">
            Time-bound (at most {data?.maxDays ?? 30} days) and never above the delegator&apos;s own limit. Your effective limit:{" "}
            <strong>{data ? (data.myLimit === "UNLIMITED" ? "no limit" : pula(data.myLimit)) : "…"}</strong>
          </p>
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {can(profile, "APPROVE_CLAIM") && (
        <form
          className="field-grid"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => request(session, "/admin/approval-delegations", { method: "POST", body: form }), "Authority delegated");
          }}
        >
          <label className="form-label">
            <span>Colleague (username)</span>
            <input value={form.delegate} required onChange={(e) => setForm({ ...form, delegate: e.target.value })} />
          </label>
          <label className="form-label">
            <span>Limit lent</span>
            <input type="number" min="1" value={form.maxAmount} required onChange={(e) => setForm({ ...form, maxAmount: e.target.value })} />
          </label>
          <label className="form-label">
            <span>Last day</span>
            <input type="date" value={form.validTo} required onChange={(e) => setForm({ ...form, validTo: e.target.value })} />
          </label>
          <label className="form-label">
            <span>Reason</span>
            <input value={form.reason} required minLength={5} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          </label>
          <div className="ws-form-actions">
            <button className="btn primary" type="submit">
              Delegate
            </button>
          </div>
        </form>
      )}
      <ul className="access-delegations">
        {(data?.delegations || []).map((d) => (
          <li key={d.id}>
            <strong>
              {d.delegator} → {d.delegate}: {pula(d.max_amount)}
            </strong>{" "}
            <span className="subtitle">
              until {String(d.valid_to).slice(0, 10)} · {d.reason} · {d.active ? "in force" : d.revoked_at ? "revoked by " + d.revoked_by : "ended"}
            </span>
            {d.active && (d.delegator === profile?.username || can(profile, "UPDATE_ROLE")) && (
              <button
                className="btn secondary"
                type="button"
                onClick={() => run(() => request(session, `/admin/approval-delegations/${d.id}/revoke`, { method: "POST" }), "Delegation ended")}
              >
                End now
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function describeCommand(command) {
  const body = command.command || {};
  if (body.permissions && typeof body.permissions === "object") {
    const on = Object.keys(body.permissions).filter((code) => body.permissions[code]);
    const off = Object.keys(body.permissions).filter((code) => !body.permissions[code]);
    return [on.length && "Grant " + on.join(", "), off.length && "Remove " + off.join(", ")].filter(Boolean).join(" · ");
  }
  return (
    Object.entries(body)
      .filter(([key]) => key !== "password" && key !== "passwordHash")
      .map(([key, value]) => key + ": " + (Array.isArray(value) ? value.join(", ") : String(value)))
      .join(" · ") || "—"
  );
}

/**
 * The maker-checker inbox. Changes to users and roles wait here for a second person holding CHECKER_<code>; nobody
 * approves their own change, the administrator included (Nsure Life NS-UX-004).
 */
/**
 * Append-only audit evidence (NS-SH11-005): decisions, approvals, sign-ins, sensitive downloads and exports, each
 * chained to the one before by its hash. "Check the chain" recomputes every link, so an edited or removed record is
 * named (AT-SH11-03).
 */
function EvidencePanel({ session }) {
  const [rows, setRows] = useState([]);
  const blankFilter = { entityRef: "", entityType: "", actor: "", from: "", to: "" };
  const [filter, setFilter] = useState(blankFilter);
  const [check, setCheck] = useState(null);
  // NS-SH11-005: how long audit evidence is kept.
  const [retention, setRetention] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The same filters drive the list and the CSV export (NS-SH11-007): record, record type, who, and a date range.
  const query = (f) =>
    Object.entries(f)
      .filter(([, value]) => String(value).trim())
      .map(([key, value]) => key + "=" + encodeURIComponent(String(value).trim()))
      .join("&");
  const load = async (f) => {
    setError("");
    try {
      const q = query(f);
      const r = await request(session, "/audits/evidence?" + (q ? q + "&" : "") + "limit=200");
      setRows((r.data || []).map((row) => ({ ...row, id: row.sequenceNo })));
    } catch (err) {
      setError(err.message);
    }
  };
  useEffect(() => {
    load(blankFilter);
    request(session, "/audits/evidence/retention")
      .then((r) => setRetention(r.data))
      .catch(() => setRetention(null));
  }, [session]);
  const verify = async () => {
    setBusy(true);
    setError("");
    try {
      setCheck((await request(session, "/audits/evidence/verify")).data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const exportCsv = async () => {
    setBusy(true);
    setError("");
    try {
      const q = query(filter);
      const blob = await fetchFile(session, "/audits/evidence/export" + (q ? "?" + q : ""));
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "audit-evidence-" + todayIso() + ".csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 500);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const set = (key) => (e) => setFilter({ ...filter, [key]: e.target.value });
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Audit evidence</h2>
          <p className="subtitle">
            Every decision, approval, sign-in, document download and export, newest first. Records are never edited or
            deleted; each one carries the hash of the one before it.
          </p>
        </div>
        <div className="access-filter-actions">
          <button className="btn secondary" disabled={busy} onClick={exportCsv}>
            Export CSV
          </button>
          <button className="btn secondary" disabled={busy} onClick={verify}>
            {busy ? "Working…" : "Check the chain"}
          </button>
        </div>
      </div>
      {retention && (
        <p className="muted small">
          Retention: {retention.retentionYears} years from the day each record was made
          {retention.oldestKeptUntil ? " (the oldest is kept until " + retention.oldestKeptUntil + ")" : ""}. Records are
          never edited or deleted by the application.
        </p>
      )}
      {check && (
        <p className={"notice " + (check.intact ? "" : "danger")} role="status">
          {check.intact
            ? "Intact: all " + check.records + " records link up and none was changed."
            : "Broken at record " + check.brokenAt + ": " + check.problem}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <form
        className="access-filter"
        onSubmit={(e) => {
          e.preventDefault();
          load(filter);
        }}
      >
        <input
          className="input"
          value={filter.entityRef}
          placeholder="Record reference, e.g. POL-10843"
          aria-label="Record reference"
          onChange={set("entityRef")}
        />
        <input
          className="input"
          value={filter.entityType}
          placeholder="Record type, e.g. Claim"
          aria-label="Record type"
          onChange={set("entityType")}
        />
        <input className="input" value={filter.actor} placeholder="Who (username)" aria-label="Who" onChange={set("actor")} />
        <input className="input" type="date" value={filter.from} aria-label="From date" onChange={set("from")} />
        <input className="input" type="date" value={filter.to} aria-label="To date" onChange={set("to")} />
        <button className="btn secondary" type="submit">
          Show
        </button>
        <button
          className="btn secondary"
          type="button"
          onClick={() => {
            setFilter(blankFilter);
            load(blankFilter);
          }}
        >
          Clear
        </button>
      </form>
      <ResourceTable
        columns={["#", "When", "Who", "Via", "What", "Record", "Change", "Why", "Reference"]}
        rows={rows}
        render={(e) => (
          <>
            <td>{e.sequenceNo}</td>
            <td>{when(e.occurredAt)}</td>
            <td>
              {e.actor}
              {/* NS-DAT-004: the actor's roles when the change was made. */}
              {e.actorRole && (
                <>
                  <br />
                  <small>{e.actorRole}</small>
                </>
              )}
            </td>
            <td>{e.channel ? e.channel.toLowerCase() : "—"}</td>
            <td>{e.action}</td>
            <td>
              {e.entityType}
              {e.entityRef ? " " + e.entityRef : ""}
            </td>
            <td>
              {e.beforeState || e.afterState ? (e.beforeState || "new") + " → " + (e.afterState || "—") : "—"}
              {e.approvalRef && (
                <>
                  <br />
                  <small>approval {e.approvalRef}</small>
                </>
              )}
            </td>
            <td>{e.reason || "—"}</td>
            <td>
              <small>{e.correlationId ? e.correlationId.slice(0, 8) : "—"}</small>
            </td>
          </>
        )}
        editable={() => false}
      />
    </section>
  );
}

function ApprovalsPanel({ pending, users, profile, busy, decide }) {
  const names = new Map(users.map((user) => [user.id, user.username]));
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Waiting for approval</h2>
          <p className="subtitle">
            Changes to users and roles take effect only when a second person approves them. Nobody approves their own
            change.
          </p>
        </div>
      </div>
      <ResourceTable
        columns={["Change", "Details", "Made by", "When"]}
        rows={pending}
        render={(command) => (
          <>
            <td>
              {command.actionName} {command.entityName}
              {command.resourceId ? " #" + command.resourceId : ""}
            </td>
            <td>{describeCommand(command)}</td>
            <td>{names.get(command.makerId) || "#" + command.makerId}</td>
            <td>{when(command.madeOn)}</td>
          </>
        )}
        editable={(command) => command.makerId !== profile?.id && can(profile, checkerCode(command))}
        editLabel={() => (busy ? "Working…" : "Approve")}
        onEdit={(command) => decide(command, "approve")}
        removable={(command) => command.makerId !== profile?.id && can(profile, checkerCode(command))}
        removeLabel="Reject"
        onDelete={(command) => decide(command, "reject")}
        note={(command) =>
          command.makerId === profile?.id
            ? "Your change: another administrator approves it."
            : !can(profile, checkerCode(command))
              ? "Needs " + checkerCode(command) + "."
              : null
        }
      />
    </section>
  );
}

const checkerCode = (command) => "CHECKER_" + command.actionName + "_" + command.entityName;

/**
 * Emergency access (Nsure Life NS-SH11-003): a break-glass code for one person, for at most eight hours, with a
 * written reason. Granting alerts everyone who holds READ_AUDIT; once it ends, someone other than the granter and the
 * holder reviews it.
 */
function EmergencyPanel({ grants, users, rolesById, profile, allow, busy, error, confirm, run, session }) {
  const blank = { username: "", permission: BREAK_GLASS[0][0], hours: 2, reason: "" };
  const [form, setForm] = useState(blank);
  const [reviewing, setReviewing] = useState(null);
  const [note, setNote] = useState("");
  const formId = useId();
  const reviewId = useId();
  // Only enabled staff (a role with desk access) can receive emergency access; nobody grants it to themselves.
  const isStaff = (user) =>
    rolesById.size === 0 ||
    (user.roleIds || []).some((id) => rolesById.get(id)?.deskAccess && !rolesById.get(id)?.disabled);
  // A partner login (agent, employer, lender) holds only the partner portal: it is not the insurer's staff (D-07).
  const isPartner = (user) => {
    const codes = (user.roleIds || [])
      .map((id) => rolesById.get(id))
      .filter((role) => role && !role.disabled)
      .flatMap((role) => role.permissions || []);
    return codes.length > 0 && codes.every((code) => code === "USE_PARTNER_PORTAL");
  };
  const candidates = users.filter(
    (user) => user.enabled && user.username !== profile?.username && isStaff(user) && !isPartner(user),
  );
  const label = (code) => BREAK_GLASS.find(([key]) => key === code)?.[1] || code;
  const tone = { ACTIVE: "amber", EXPIRED: "gray", REVOKED: "gray" };
  const needsReview = (grant) =>
    grant.status !== "ACTIVE" &&
    !grant.reviewedBy &&
    allow.reviewEmergency &&
    grant.grantedBy !== profile?.username &&
    grant.username !== profile?.username;

  async function grant(event) {
    event.preventDefault();
    const ok = await run(
      () =>
        request(session, "/admin/emergency-access", {
          method: "POST",
          body: { ...form, hours: Number(form.hours) },
        }),
      "Emergency access granted to " + form.username + " for " + form.hours + " hour(s). Auditors have been alerted.",
    );
    if (ok) setForm(blank);
  }

  async function revoke(row) {
    const ok = await confirm({
      title: "Revoke " + row.username + "'s emergency access?",
      message: (
        <>
          <strong>{row.username}</strong> loses {row.permission} now, before it would have expired.
        </>
      ),
      confirmLabel: "Revoke access",
      tone: "danger",
    });
    if (!ok) return;
    run(
      () => request(session, "/admin/emergency-access/" + row.id + "/revoke", { method: "POST" }),
      "Emergency access revoked.",
    );
  }

  async function review(event) {
    event.preventDefault();
    const ok = await run(
      () =>
        request(session, "/admin/emergency-access/" + reviewing.id + "/review", {
          method: "POST",
          body: { note },
        }),
      "Review recorded.",
    );
    if (ok) {
      setReviewing(null);
      setNote("");
    }
  }

  return (
    <>
      {allow.grantEmergency && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Grant emergency access</h2>
              <p className="subtitle">
                No role holds these permissions. Give one to one staff member for up to {MAX_EMERGENCY_HOURS} hours,
                with a reason. Everyone who reads the audit log is alerted, and it is reviewed once it ends. Partner
                portal logins (agents, employers, lenders) can never receive it.
              </p>
            </div>
          </div>
          <form id={formId} onSubmit={grant}>
            <div className="field-grid">
              <label className="form-label">
                Staff member
                {candidates.length ? (
                  <select
                    className="input"
                    required
                    value={form.username}
                    onChange={(event) => setForm({ ...form, username: event.target.value })}
                  >
                    <option value="">Choose a user…</option>
                    {candidates.map((user) => (
                      <option key={user.id} value={user.username}>
                        {user.username}
                        {user.roles?.length ? " · " + user.roles.join(", ") : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="input"
                    required
                    value={form.username}
                    placeholder="Username"
                    onChange={(event) => setForm({ ...form, username: event.target.value })}
                  />
                )}
              </label>
              <label className="form-label">
                Permission
                <select
                  className="input"
                  value={form.permission}
                  onChange={(event) => setForm({ ...form, permission: event.target.value })}
                >
                  {BREAK_GLASS.map(([code, text]) => (
                    <option key={code} value={code}>
                      {text} ({code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-label">
                Hours
                <input
                  className="input"
                  type="number"
                  min="1"
                  max={MAX_EMERGENCY_HOURS}
                  required
                  value={form.hours}
                  onChange={(event) => setForm({ ...form, hours: event.target.value })}
                />
              </label>
            </div>
            <label className="form-label">
              Reason
              <textarea
                className="input"
                rows={2}
                required
                minLength={10}
                maxLength={1000}
                placeholder="The incident or ticket, and why the normal route cannot be used"
                value={form.reason}
                onChange={(event) => setForm({ ...form, reason: event.target.value })}
              />
            </label>
            {error && !reviewing && <p className="form-error">{error}</p>}
            <button className="btn primary emergency-grant" disabled={busy}>
              {busy ? "Granting…" : "Grant emergency access"}
            </button>
          </form>
        </section>
      )}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Emergency access register</h2>
            <p className="subtitle">Every grant, who gave it and why, when it ends, and its review.</p>
          </div>
        </div>
        <ResourceTable
          columns={["User", "Permission", "Reason", "Granted", "Ends", "Status", "Review"]}
          rows={grants}
          render={(row) => (
            <>
              <td>{row.username}</td>
              <td title={row.permission}>{label(row.permission)}</td>
              <td>{row.reason}</td>
              <td>
                {row.grantedBy}
                <br />
                <small>{when(row.grantedAt)}</small>
              </td>
              <td>
                {row.revokedAt ? "Revoked " + when(row.revokedAt) + " by " + row.revokedBy : when(row.expiresAt)}
              </td>
              <td>
                <span className={"badge " + (tone[row.status] || "gray")}>
                  <span className="status-dot" />
                  {row.status === "ACTIVE" ? "Active" : row.status === "REVOKED" ? "Revoked" : "Expired"}
                </span>
              </td>
              <td>
                {row.reviewedBy ? (
                  <>
                    {row.reviewedBy}: {row.reviewNote}
                  </>
                ) : row.status === "ACTIVE" ? (
                  "After it ends"
                ) : (
                  "Not reviewed"
                )}
              </td>
            </>
          )}
          editable={needsReview}
          editLabel={() => "Review"}
          onEdit={(row) => {
            setReviewing(row);
            setNote("");
          }}
          removable={(row) => allow.grantEmergency && row.status === "ACTIVE"}
          removeLabel="Revoke"
          onDelete={revoke}
        />
      </section>

      {reviewing && (
        <Dialog
          title={"Review emergency access · " + reviewing.username}
          eyebrow="Access"
          onClose={() => setReviewing(null)}
          footer={
            <>
              <button type="button" className="btn secondary" onClick={() => setReviewing(null)}>
                Cancel
              </button>
              <button className="btn primary" form={reviewId} disabled={busy}>
                {busy ? "Saving…" : "Record review"}
              </button>
            </>
          }
        >
          <form id={reviewId} onSubmit={review}>
            {error && <p className="form-error">{error}</p>}
            <p className="subtitle">
              {reviewing.grantedBy} gave {reviewing.username} {reviewing.permission} on {when(reviewing.grantedAt)}:
              “{reviewing.reason}”. Check what was done with it, then record your conclusion.
            </p>
            <label className="form-label">
              Review note
              <textarea
                className="input"
                rows={3}
                required
                minLength={5}
                maxLength={1000}
                autoFocus
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
          </form>
        </Dialog>
      )}
    </>
  );
}

/**
 * Access recertification (NS-SH11-007): a reviewer keeps or flags every login that holds access, never their own.
 * Closing the review alerts the identity administrators about each flagged login; they remove the access through the
 * usual four-eyes change, so the reviewer changes nobody's access.
 */
function AccessReviewPanel({ session, notify, profile, allow }) {
  const [reviews, setReviews] = useState([]);
  const [open, setOpen] = useState(null);
  const [revoking, setRevoking] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reviewId = useId();

  const show = async (id) => setOpen((await request(session, "/admin/access-reviews/" + id)).data);
  const load = async () => {
    const list = (await request(session, "/admin/access-reviews")).data || [];
    setReviews(list);
    const current = list.find((r) => r.status === "OPEN") || list[0];
    if (current) await show(current.id);
    else setOpen(null);
  };
  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, [session]);

  const act = async (work, message) => {
    setBusy(true);
    setError("");
    try {
      const result = await work();
      if (result?.data?.id) setOpen(result.data);
      setReviews((await request(session, "/admin/access-reviews")).data || []);
      notify(message, "success");
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const decide = (item, decision, why = "") =>
    act(
      () =>
        request(session, "/admin/access-reviews/" + open.id + "/items/" + item.id + "/decision", {
          method: "POST",
          body: { decision, note: why },
        }),
      decision === "KEEP" ? item.username + "'s access confirmed." : item.username + " flagged for removal.",
    );

  const items = (open?.items || []).map((item) => ({ ...item, id: item.id }));
  const pending = items.filter((item) => !item.decision).length;
  const reviewing = open?.status === "OPEN" && allow.reviewAccess;
  const own = (item) => item.username === profile?.username;
  return (
    <>
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Access reviews</h2>
            <p className="subtitle">
              Recertify who holds access: keep or flag every login with a role. Nobody reviews their own access.
              Flagged access goes to the identity administrators, who remove it with a second person&apos;s approval.
            </p>
          </div>
          {allow.reviewAccess && !reviews.some((r) => r.status === "OPEN") && (
            <button
              className="btn secondary"
              disabled={busy}
              onClick={() => act(() => request(session, "/admin/access-reviews", { method: "POST" }), "Access review started.")}
            >
              Start a review
            </button>
          )}
        </div>
        {error && !revoking && <p className="form-error">{error}</p>}
        <ResourceTable
          columns={["Review", "Status", "Started", "Decided", "Flagged", "Outcome"]}
          rows={reviews}
          render={(r) => (
            <>
              <td>{r.recordRef}</td>
              <td>{r.status === "OPEN" ? "Open" : "Closed"}</td>
              <td>
                {r.startedBy}
                <br />
                <small>{when(r.startedAt)}</small>
              </td>
              <td>
                {r.decided} of {r.items}
              </td>
              <td>{r.revokes}</td>
              <td>{r.summary || "—"}</td>
            </>
          )}
          editable={(r) => r.id !== open?.id}
          editLabel={() => "Open"}
          onEdit={(r) => show(r.id).catch((err) => setError(err.message))}
        />
      </section>

      {open && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>
                {open.recordRef} · {open.status === "OPEN" ? pending + " left to decide" : "closed " + when(open.closedAt)}
              </h2>
              <p className="subtitle">
                Started by {open.startedBy} on {when(open.startedAt)}. Roles are as they were when the review started.
              </p>
            </div>
            {reviewing && (
              <button
                className="btn primary"
                disabled={busy || pending > 0}
                title={pending > 0 ? "Decide every login first" : undefined}
                onClick={() =>
                  act(
                    () => request(session, "/admin/access-reviews/" + open.id + "/close", { method: "POST" }),
                    open.recordRef + " closed.",
                  )
                }
              >
                Close review
              </button>
            )}
          </div>
          <ResourceTable
            columns={["User", "Roles", "Permissions", "Desk access", "Decision", "Note"]}
            rows={items}
            render={(item) => (
              <>
                <td>{item.username}</td>
                <td>{item.roles}</td>
                <td>{item.permissionCount}</td>
                <td>{item.deskAccess ? "Yes" : "No"}</td>
                <td>
                  {item.decision ? (
                    <>
                      {item.decision === "KEEP" ? "Keep" : "Revoke"}
                      <br />
                      <small>
                        {item.decidedBy} · {when(item.decidedAt)}
                      </small>
                    </>
                  ) : (
                    "To decide"
                  )}
                </td>
                <td>{item.note || "—"}</td>
              </>
            )}
            editable={(item) => reviewing && !own(item) && item.decision !== "KEEP"}
            editLabel={() => (busy ? "Working…" : "Keep")}
            onEdit={(item) => decide(item, "KEEP")}
            removable={(item) => reviewing && !own(item) && item.decision !== "REVOKE"}
            removeLabel="Revoke"
            onDelete={(item) => {
              setRevoking(item);
              setNote("");
              setError("");
            }}
            note={(item) => (reviewing && own(item) ? "Your own access: another reviewer decides it." : null)}
          />
        </section>
      )}

      {revoking && (
        <Dialog
          title={"Flag " + revoking.username + "'s access"}
          eyebrow="Access review"
          onClose={() => setRevoking(null)}
          footer={
            <>
              <button type="button" className="btn secondary" onClick={() => setRevoking(null)}>
                Cancel
              </button>
              <button className="btn primary" form={reviewId} disabled={busy}>
                {busy ? "Saving…" : "Flag for removal"}
              </button>
            </>
          }
        >
          <form
            id={reviewId}
            onSubmit={async (event) => {
              event.preventDefault();
              if (await decide(revoking, "REVOKE", note)) setRevoking(null);
            }}
          >
            {error && <p className="form-error">{error}</p>}
            <p className="subtitle">
              {revoking.username} holds {revoking.roles}. The identity administrators are told when the review closes;
              their change still needs a second person.
            </p>
            <label className="form-label">
              Why should this access go?
              <textarea
                className="input"
                rows={3}
                required
                minLength={5}
                maxLength={500}
                autoFocus
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
          </form>
        </Dialog>
      )}
    </>
  );
}

/**
 * Security events with an owner and an escalation route (SH11): someone who may act on an event takes it and alone
 * resolves it with a written outcome; an event nobody takes in time is escalated to the security administrators.
 */
function SecurityEventsPanel({ session, notify, profile }) {
  const [events, setEvents] = useState([]);
  const [resolving, setResolving] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const formId = useId();
  const load = async () => setEvents(((await request(session, "/admin/security-events")).data || []).map((e) => ({ ...e })));
  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, [session]);
  const act = async (path, body, message) => {
    setBusy(true);
    setError("");
    try {
      await request(session, "/admin/security-events/" + path, { method: "POST", body });
      await load();
      notify(message, "success");
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const status = (e) =>
    e.status === "RESOLVED"
      ? "Resolved by " + e.resolvedBy
      : e.status === "OWNED"
        ? "Owned by " + e.owner
        : "Nobody yet";
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Security events</h2>
          <p className="subtitle">
            Emergency access, controls switched off, payment tampering, flagged access and changes applied without a
            second approver. Each has one owner who resolves it; one nobody takes in time is escalated to the security
            administrators.
          </p>
        </div>
      </div>
      {error && !resolving && <p className="form-error">{error}</p>}
      <ResourceTable
        columns={["When", "Event", "Details", "Handling", "Escalated"]}
        rows={events}
        render={(e) => (
          <>
            <td>{when(e.createdAt)}</td>
            <td>{e.title}</td>
            <td>
              <small>{e.body}</small>
            </td>
            <td>
              {status(e)}
              {e.resolution && (
                <>
                  <br />
                  <small>{e.resolution}</small>
                </>
              )}
            </td>
            <td>{e.escalatedAt ? when(e.escalatedAt) : "—"}</td>
          </>
        )}
        editable={(e) => e.status === "OPEN" && e.canHandle}
        editLabel={() => (busy ? "Working…" : "Take")}
        onEdit={(e) => act(e.id + "/own", undefined, "You own this security event.")}
        removable={(e) => e.status === "OWNED" && e.owner === profile?.username}
        removeLabel="Resolve"
        onDelete={(e) => {
          setResolving(e);
          setText("");
          setError("");
        }}
      />
      {resolving && (
        <Dialog
          title={"Resolve: " + resolving.title}
          eyebrow="Security event"
          onClose={() => setResolving(null)}
          footer={
            <>
              <button type="button" className="btn secondary" onClick={() => setResolving(null)}>
                Cancel
              </button>
              <button className="btn primary" form={formId} disabled={busy}>
                {busy ? "Saving…" : "Resolve"}
              </button>
            </>
          }
        >
          <form
            id={formId}
            onSubmit={async (event) => {
              event.preventDefault();
              if (await act(resolving.id + "/resolve", { resolution: text }, "Security event resolved.")) setResolving(null);
            }}
          >
            {error && <p className="form-error">{error}</p>}
            <p className="subtitle">{resolving.body}</p>
            <label className="form-label">
              What was found and done
              <textarea
                className="input"
                rows={3}
                required
                minLength={5}
                maxLength={500}
                autoFocus
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            </label>
          </form>
        </Dialog>
      )}
    </section>
  );
}

/**
 * NS-SH11-002: what one user may see. A desk user with no row sees nothing; ALL is the whole book; narrower rows
 * replace ALL. Rows are added and removed at once (GET/POST/DELETE /portfolio-scopes, READ_USER / UPDATE_USER);
 * the server checks that a customer, policy, intermediary or scheme reference exists.
 */
function PortfolioDialog({ session, notify, user, rows, staff, superAdmin, mayChange, confirm, reload, onClose }) {
  const [form, setForm] = useState({ kind: rows.length ? "PRODUCT" : "ALL", ref: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const summary = portfolioSummary(rows, { staff, superAdmin });
  const chosen = SCOPE_KINDS.find((k) => k.kind === form.kind) || SCOPE_KINDS[0];
  const problems = scopeProblems(form, rows);

  async function change(work, message) {
    setBusy(true);
    setError("");
    try {
      await work();
      await reload();
      notify(message, "success");
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    if (problems.length) return;
    const body = scopePayload(user.username, form);
    const added = await change(
      () => request(session, "/portfolio-scopes", { method: "POST", body }),
      body.kind === "ALL"
        ? user.username + " now sees the whole book."
        : user.username + " now sees " + kindLabel(body.kind).toLowerCase() + " " + body.ref + ".",
    );
    if (added) setForm({ kind: "PRODUCT", ref: "" });
  }

  async function remove(row) {
    const last = rows.length === 1;
    const ok = await confirm({
      title: `Remove ${kindLabel(row.kind).toLowerCase()} ${row.kind === "ALL" ? "" : row.ref} from ${user.username}?`,
      message: last ? (
        <>
          This is <strong>{user.username}</strong>&apos;s only portfolio row: they will see no customers, policies or
          claims.
        </>
      ) : (
        <>
          <strong>{user.username}</strong> no longer sees records through this row.
        </>
      ),
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!ok) return;
    await change(
      () => request(session, "/portfolio-scopes/" + row.id, { method: "DELETE" }),
      "Portfolio row removed from " + user.username + ".",
    );
  }

  return (
    <Dialog
      title={"Portfolio · " + user.username}
      eyebrow="Access"
      description="The customers, policies and claims this person may see."
      onClose={onClose}
      footer={
        <button type="button" className="btn secondary" onClick={onClose}>
          Close
        </button>
      }
    >
      {error && <p className="form-error">{error}</p>}
      <p>
        <span className={"badge " + summary.tone} data-testid="portfolio-summary">
          <span className="status-dot" />
          {summary.label}
        </span>
      </p>
      {superAdmin && <p className="ws-hint">A Super Admin always sees the whole book; rows here are not needed.</p>}
      {!superAdmin && !staff && (
        <p className="ws-hint">This user has no desk-access role, so the staff portfolio does not limit them.</p>
      )}
      {staff && !superAdmin && !rows.length && (
        <div className="notice" role="status">
          <p>
            <strong>{user.username}</strong> sees no customers, policies or claims until a portfolio row is recorded.
            Add the whole book, or narrower rows to limit them.
          </p>
        </div>
      )}
      {rows.some((row) => row.kind === "ALL") && rows.some((row) => row.kind !== "ALL") && (
        <p className="ws-hint">Narrower rows replace the whole book: this user sees only what they list.</p>
      )}
      {rows.length > 0 && (
        <div className="table-wrap">
          <table className="data-table access-table">
            <thead>
              <tr>
                <th>Sees</th>
                <th>Reference</th>
                <th>Recorded by</th>
                <th className="access-actions">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{kindLabel(row.kind)}</td>
                  <td>{row.kind === "ALL" ? "—" : row.ref}</td>
                  <td>{row.recordedBy || "—"}</td>
                  <td className="access-actions">
                    {mayChange && (
                      <button type="button" className="btn secondary" disabled={busy} onClick={() => remove(row)}>
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {mayChange ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <div className="field-grid">
            <label className="form-label">
              Add
              <select
                className="input"
                value={form.kind}
                onChange={(event) => setForm({ kind: event.target.value, ref: "" })}
              >
                {SCOPE_KINDS.map((k) => (
                  <option key={k.kind} value={k.kind}>
                    {k.label}
                  </option>
                ))}
              </select>
              <small className="ws-hint">{chosen.hint}</small>
            </label>
            {chosen.refLabel && (
              <label className="form-label">
                {chosen.refLabel}
                <input
                  className="input"
                  value={form.ref}
                  maxLength={100}
                  onChange={(event) => setForm({ ...form, ref: event.target.value })}
                />
              </label>
            )}
          </div>
          <p>
            <button className="btn primary" disabled={busy || problems.length > 0} title={problems[0] || ""}>
              {busy ? "Saving…" : "Add to portfolio"}
            </button>{" "}
            {problems.length > 0 && (form.kind === "ALL" || form.ref) && (
              <small className="ws-hint">{problems[0]}</small>
            )}
          </p>
        </form>
      ) : (
        <p className="ws-hint">Changing a portfolio needs UPDATE_USER.</p>
      )}
    </Dialog>
  );
}

function groupPermissions(permissions) {
  const groups = new Map();
  for (const permission of permissions) {
    const group = permission.grouping || "other";
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(permission);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function ResourceTable({
  columns,
  rows,
  render,
  onEdit,
  onDelete,
  editable,
  removable = () => false,
  editLabel = () => "Edit",
  removeLabel = "Delete",
  note = () => null,
}) {
  return (
    <div className="table-wrap">
      <table className="data-table access-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column}>{column}</th>
            ))}
            <th className="access-actions">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {render(row)}
              <td className="access-actions">
                {editable(row) && (
                  <button className="btn secondary" onClick={() => onEdit(row)}>
                    {editLabel(row)}
                  </button>
                )}{" "}
                {removable(row) && (
                  <button className="btn secondary" onClick={() => onDelete(row)}>
                    {removeLabel}
                  </button>
                )}
                {note(row) && <small className="ws-hint">{note(row)}</small>}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length + 1}>Nothing here yet.</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Editor({ editor, setEditor, roles, rolesById, permissions, profile, allow, busy, error, onSave }) {
  const [form, setForm] = useState(editor.record);
  const formId = useId();
  const confirm = useConfirm();
  const isNew = !form.id;
  const before = editor.record;

  // What this user may change on a role: its fields need CREATE_ROLE (new) or UPDATE_ROLE, its permissions
  // PERMISSIONS_ROLE. A protected role never gets permissions or desk access; only a super admin edits Super Admin.
  const superRole = editor.kind === "role" && !isNew && isSuperAdminRole(before);
  const lockedSuper = superRole && !profile?.superAdmin;
  const protectedRole = editor.kind === "role" && Boolean(before.protectedRole);
  const roleFields = editor.kind === "role" && !lockedSuper && (isNew ? allow.createRole : allow.updateRole);
  const roleGrants = editor.kind === "role" && !lockedSuper && !protectedRole && allow.grant;
  const canSave =
    editor.kind === "role"
      ? roleFields || roleGrants
      : editor.kind === "permission"
        ? allow.updatePermission
        : editor.kind === "limit"
          ? allow.updateRole
          : isNew
            ? allow.createUser
            : allow.updateUser;

  const title =
    editor.kind === "role"
      ? isNew
        ? "New role"
        : canSave
          ? "Edit role"
          : "Role"
      : editor.kind === "permission"
        ? "Edit permission"
        : editor.kind === "limit"
          ? "Approval limit · " + form.roleName
          : isNew
            ? "New user"
            : "Edit user";

  async function submit() {
    if (!canSave) return;
    if (editor.kind === "limit" && !(Number(form.amount) > 0)) return;
    if (!isNew && editor.kind === "role") {
      const kept = new Set(form.permissions || []);
      const removed = (before.permissions || []).filter((code) => !kept.has(code));
      const disabling = !before.disabled && !!form.disabled;
      const deskOff = before.deskAccess && !form.deskAccess;
      if (disabling || removed.length || deskOff) {
        const ok = await confirm({
          title: disabling
            ? `Disable role ${form.name}?`
            : removed.length
              ? `Remove ${removed.length} permission${removed.length === 1 ? "" : "s"} from ${form.name}?`
              : `Remove desk access from ${form.name}?`,
          message: (
            <>
              {disabling && (
                <p>
                  The role <strong>{form.name}</strong> is saved as disabled.
                </p>
              )}
              {deskOff && (
                <p>
                  Holders of <strong>{form.name}</strong> no longer count as staff through this role.
                </p>
              )}
              {removed.length > 0 && (
                <p>
                  These permissions are removed from <strong>{form.name}</strong>: {removed.join(", ")}.
                </p>
              )}
            </>
          ),
          confirmLabel: disabling ? "Disable role" : removed.length ? "Remove permissions" : "Remove desk access",
          tone: "danger",
        });
        if (!ok) return;
      }
    }
    if (!isNew && editor.kind === "user" && before.enabled !== false && form.enabled === false) {
      const ok = await confirm({
        title: `Disable user ${form.username}?`,
        message: (
          <>
            <strong>{form.username}</strong> is saved as disabled and can no longer sign in.
          </>
        ),
        confirmLabel: "Disable user",
        tone: "danger",
      });
      if (!ok) return;
    }
    onSave(form);
  }

  return (
    <Dialog
      title={title}
      eyebrow="Access"
      onClose={() => setEditor(null)}
      size={editor.kind === "role" ? "lg" : "md"}
      footer={
        <>
          <button type="button" className="btn secondary" onClick={() => setEditor(null)}>
            {canSave ? "Cancel" : "Close"}
          </button>
          {canSave && (
            <button className="btn primary" form={formId} disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </button>
          )}
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {error && <p className="form-error">{error}</p>}
        {editor.kind === "role" && (
          <>
            {protectedRole && (
              <div className="notice">
                <span className="badge gray">
                  <span className="status-dot" />
                  Protected
                </span>
                <p>
                  <strong>{before.name}</strong> is a protected role. {PROTECTED_ROLE_NOTE}
                </p>
              </div>
            )}
            {lockedSuper && (
              <div className="notice">
                <p>Only a super admin can change the Super Admin role.</p>
              </div>
            )}
            <label className="form-label">
              Name
              <input
                className="input"
                value={form.name}
                required
                disabled={!roleFields || protectedRole || superRole}
                title={
                  protectedRole
                    ? "A protected role cannot be renamed."
                    : superRole
                      ? "The Super Admin role keeps its name."
                      : undefined
                }
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </label>
            <label className="form-label">
              Description
              <input
                className="input"
                value={form.description}
                required
                disabled={!roleFields}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
              />
            </label>
            <label className="access-check">
              <input
                type="checkbox"
                checked={!!form.deskAccess}
                disabled={!roleFields || protectedRole || superRole}
                onChange={(event) => setForm({ ...form, deskAccess: event.target.checked })}
              />
              <span>
                Desk access (staff workspace)
                <small>
                  {protectedRole
                    ? "A protected role can never have desk access."
                    : superRole
                      ? "The Super Admin role keeps desk access."
                      : "Holders of this role are staff and can sign in to the operations workspace."}
                </small>
              </span>
            </label>
            <label className="access-check">
              <input
                type="checkbox"
                checked={!!form.disabled}
                disabled={!roleFields || protectedRole || superRole}
                onChange={(event) => setForm({ ...form, disabled: event.target.checked })}
              />
              <span>
                Disabled
                <small>A disabled role grants nothing; who holds it is kept.</small>
              </span>
            </label>
            <fieldset className="perm-group">
              <h3>
                Permissions
                <span className="perm-total">
                  {(form.permissions || []).length}
                  {permissions.length ? " of " + permissions.length : ""} selected
                </span>
              </h3>
              {protectedRole ? (
                <p className="subtitle">A protected role never holds a permission.</p>
              ) : !permissions.length ? (
                <p className="subtitle">
                  {(form.permissions || []).join(", ") || "No permissions."}
                  {allow.readPermissions ? "" : " Reading the permission list needs READ_PERMISSION."}
                </p>
              ) : (
                <>
                  {!roleGrants && (
                    <p className="subtitle access-note">
                      {lockedSuper
                        ? "Shown read-only."
                        : "Changing a role's permissions needs PERMISSIONS_ROLE; shown read-only."}
                    </p>
                  )}
                  {groupPermissions(permissions).map(([group, items]) => (
                    <div key={group} className="perm-section">
                      <h4>{group}</h4>
                      <div className="perm-grid">
                        {items.map((permission) => {
                          const checked = (form.permissions || []).includes(permission.code);
                          // Nobody grants a code they do not hold; Super Admin keeps the codes that restore grants.
                          const cannotGrant = !checked && !can(profile, permission.code);
                          const keeps = superRole && ADMIN_LIFELINE.has(permission.code) && checked;
                          const locked = !roleGrants || cannotGrant || keeps;
                          return (
                            <label
                              key={permission.code}
                              className={"perm-option " + (locked && roleGrants ? "locked" : "")}
                              title={
                                cannotGrant && roleGrants
                                  ? "You cannot grant " + permission.code + " because you do not hold it."
                                  : keeps
                                    ? "The Super Admin role keeps " + permission.code + " so grants can always be restored."
                                    : undefined
                              }
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={locked}
                                onChange={(event) => {
                                  const current = new Set(form.permissions || []);
                                  if (event.target.checked) current.add(permission.code);
                                  else current.delete(permission.code);
                                  setForm({ ...form, permissions: [...current] });
                                }}
                              />
                              <span>
                                <span className="perm-function">
                                  {permission.functionName || permission.code}
                                </span>
                                <span className="perm-code">
                                  {permission.code}
                                  {permission.capability && (
                                    <span className="access-capability">{permission.capability}</span>
                                  )}
                                </span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </>
              )}
            </fieldset>
          </>
        )}
        {editor.kind === "permission" && (
          <>
            <p className="subtitle">
              The code, entity and action are defined in the application and cannot change here.
            </p>
            <div className="field-grid">
              <label className="form-label">
                Code
                <input className="input" value={form.code} disabled readOnly />
              </label>
              <label className="form-label">
                Capability
                <input className="input" value={form.capability || "—"} disabled readOnly />
              </label>
              <label className="form-label">
                Function
                <input
                  className="input"
                  value={form.functionName || ""}
                  placeholder="e.g. Create actuary profile"
                  maxLength={150}
                  onChange={(event) => setForm({ ...form, functionName: event.target.value })}
                />
              </label>
              <label className="form-label">
                Group
                <input
                  className="input"
                  value={form.grouping}
                  required
                  maxLength={45}
                  onChange={(event) => setForm({ ...form, grouping: event.target.value })}
                />
              </label>
              <label className="form-label">
                Entity
                <input className="input" value={form.entityName || "—"} disabled readOnly />
              </label>
              <label className="form-label">
                Action
                <input className="input" value={form.actionName || "—"} disabled readOnly />
              </label>
            </div>
            <label className="access-check">
              <input
                type="checkbox"
                checked={!!form.canMakerChecker}
                disabled={FOUR_EYES_LOCKED.has(form.code) && !!form.canMakerChecker}
                onChange={(event) => setForm({ ...form, canMakerChecker: event.target.checked })}
              />
              <span>
                Maker-checker
                <small>
                  {FOUR_EYES_LOCKED.has(form.code)
                    ? "Changes to users and roles always wait for a second person; this cannot be switched off."
                    : "A change made with this permission waits for a second person to approve it."}
                </small>
              </span>
            </label>
          </>
        )}
        {editor.kind === "limit" && (
          <>
            <p className="subtitle">
              Holders of <strong>{form.roleName}</strong> may approve a claim payout up to this amount. A larger
              payout needs a more senior approver.
              {!form.approvesClaims && " This role does not approve claims today, so the limit applies once it does."}
            </p>
            <label className="form-label">
              Maximum payout ({CURRENCY})
              <input
                className="input"
                type="number"
                min="0.01"
                step="0.01"
                required
                autoFocus
                value={form.amount ?? ""}
                onChange={(event) => setForm({ ...form, amount: event.target.value })}
              />
            </label>
          </>
        )}
        {editor.kind === "user" && (
          <>
            <div className="field-grid">
              <label className="form-label">
                Username
                <input
                  className="input"
                  value={form.username}
                  required
                  onChange={(event) => setForm({ ...form, username: event.target.value })}
                />
              </label>
              <label className="form-label">
                Password
                <input
                  className="input"
                  type="password"
                  value={form.password || ""}
                  placeholder={form.id ? "Leave blank to keep the current password" : "At least 8 characters"}
                  required={!form.id}
                  minLength={form.password ? 8 : undefined}
                  autoComplete="new-password"
                  onChange={(event) => setForm({ ...form, password: event.target.value })}
                />
              </label>
              <label className="form-label">
                <span>
                  <input
                    type="checkbox"
                    checked={form.enabled !== false}
                    onChange={(event) => setForm({ ...form, enabled: event.target.checked })}
                  />{" "}
                  Enabled
                </span>
              </label>
            </div>
            <fieldset className="perm-group">
              <h3>Roles</h3>
              {roles.length ? (
                <div className="perm-grid">
                  {roles.map((role) => {
                    const checked = (form.roleIds || []).includes(role.id);
                    // Only a super admin assigns (or removes) the Super Admin role.
                    const locked = isSuperAdminRole(role) && !profile?.superAdmin;
                    return (
                      <label
                        key={role.id}
                        className={locked ? "perm-option locked" : undefined}
                        title={locked ? "Only a super admin can assign the Super Admin role." : undefined}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={locked}
                          onChange={(event) => {
                            const current = new Set(form.roleIds || []);
                            if (event.target.checked) current.add(role.id);
                            else current.delete(role.id);
                            setForm({ ...form, roleIds: [...current] });
                          }}
                        />{" "}
                        {role.name}
                        {role.protectedRole ? " (protected)" : ""}
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="subtitle">
                  {(form.roles || []).join(", ") ||
                    (form.roleIds || []).map((id) => rolesById.get(id)?.name || "#" + id).join(", ") ||
                    "No roles."}{" "}
                  Choosing roles needs READ_ROLE.
                </p>
              )}
            </fieldset>
            {!form.id && (form.roleIds || []).some((id) => givesAccess(rolesById.get(id))) && (
              <p className="subtitle">
                A new user with access waits for a second administrator to approve it before they can sign in.
              </p>
            )}
          </>
        )}
      </form>
    </Dialog>
  );
}

/** Creates or updates a role, then applies only the permission changes (so nobody re-grants codes they lack). */
async function saveRole(session, before, form, allow) {
  const key = crypto.randomUUID();
  const results = [];
  let id = form.id;
  const superRole = Boolean(id) && isSuperAdminRole(before);
  if (!id) {
    const created = await request(session, "/roles", {
      method: "POST",
      body: {
        name: form.name,
        description: form.description,
        disabled: !!form.disabled,
        deskAccess: !!form.deskAccess,
      },
      idempotencyKey: key,
    });
    results.push(created);
    // Awaiting a second person: the role does not exist yet, so its permissions follow once it is approved.
    if (awaitingApproval(created)) return results;
    id = created.data?.resourceId;
  } else if (allow.updateRole) {
    const changes = {};
    if (form.name !== before.name && !before.protectedRole && !superRole) changes.name = form.name;
    if (form.description !== before.description) changes.description = form.description;
    if (!!form.disabled !== !!before.disabled && !before.protectedRole && !superRole) changes.disabled = !!form.disabled;
    if (!!form.deskAccess !== !!before.deskAccess && !before.protectedRole && !superRole) {
      changes.deskAccess = !!form.deskAccess;
    }
    if (Object.keys(changes).length) {
      results.push(await request(session, "/roles/" + id, { method: "PUT", body: changes, idempotencyKey: key }));
    }
  }
  if (id && allow.grant && !before.protectedRole) {
    const was = new Set(before.permissions || []);
    const now = new Set(form.permissions || []);
    const changes = {};
    now.forEach((code) => !was.has(code) && (changes[code] = true));
    was.forEach((code) => !now.has(code) && (changes[code] = false));
    if (Object.keys(changes).length) {
      results.push(
        await request(session, "/roles/" + id + "/permissions", {
          method: "PUT",
          body: { permissions: changes },
          idempotencyKey: key + "-permissions",
        }),
      );
    }
  }
  return results;
}

/** Only the label, the group and maker-checker can change; the code is fixed in source. */
function savePermission(session, form) {
  return request(session, "/permissions/" + form.id, {
    method: "PUT",
    body: {
      functionName: form.functionName || null,
      grouping: form.grouping,
      canMakerChecker: !!form.canMakerChecker,
    },
    idempotencyKey: crypto.randomUUID(),
  });
}

function saveUser(session, form) {
  const payload = {
    username: form.username,
    enabled: form.enabled !== false,
    roleIds: form.roleIds || [],
  };
  if (form.password) payload.password = form.password;
  return request(session, form.id ? "/users/" + form.id : "/users", {
    method: form.id ? "PUT" : "POST",
    body: payload,
    idempotencyKey: crypto.randomUUID(),
  });
}

function emptyRole() {
  return { name: "", description: "", disabled: false, deskAccess: true, permissions: [] };
}

function emptyUser() {
  return { username: "", password: "", enabled: true, roleIds: [] };
}
