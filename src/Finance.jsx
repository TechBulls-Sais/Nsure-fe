import React, { useState } from "react";
import { FileDown, RefreshCw, Upload } from "lucide-react";
import { request } from "./api";
import {
  Badge,
  Button,
  DataTable,
  Drawer,
  ErrorNote,
  Field,
  FormGrid,
  Heading,
  Panel,
  Stat,
  Tabs,
  can,
  pula,
  useAction,
  useConfirm,
  useResource,
  when,
} from "./ui/workspace";
import { CURRENCY } from "./data";
import "./fit-tables.css";
import { todayIso } from "./data";

// SH08 insurance subledger: trial balance, journals, posting rules, periods, exceptions and GL export.

const thisMonth = () => new Date().toISOString().slice(0, 7);

export default function Finance({ session, notify, profile }) {
  const [tab, setTab] = useState("balance");
  return (
    <div className="fit-tables">
      <Heading
        eyebrow="INSURANCE SUBLEDGER"
        title="Finance"
        subtitle="Balanced journals from every premium, claim, commission and cession — reconciled before they reach the GL."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          ["balance", "Trial balance"],
          ["journals", "Journals"],
          ["exceptions", "Exceptions"],
          ["rules", "Posting rules"],
          ["periods", "Periods"],
          ["gl", "GL export"],
          ["ageing", "Ageing"],
          ["manual", "Manual journals"],
          ["suspense", "Suspense"],
          ["refunds", "Refunds"],
          ["billing", "Billing"],
          ["collections", "Debit orders"],
          ["reconciliation", "Reconciliation"],
        ]}
      />
      {tab === "balance" && <TrialBalance session={session} />}
      {tab === "journals" && <Journals session={session} notify={notify} profile={profile} />}
      {tab === "exceptions" && <Exceptions session={session} notify={notify} profile={profile} />}
      {tab === "rules" && <Rules session={session} notify={notify} profile={profile} />}
      {tab === "periods" && <Periods session={session} notify={notify} profile={profile} />}
      {tab === "gl" && <GlExport session={session} notify={notify} profile={profile} />}
      {tab === "ageing" && <Ageing session={session} />}
      {tab === "manual" && <ManualJournals session={session} notify={notify} profile={profile} />}
      {tab === "suspense" && <Suspense session={session} notify={notify} profile={profile} />}
      {tab === "refunds" && <Refunds session={session} notify={notify} profile={profile} />}
      {tab === "billing" && <Billing session={session} notify={notify} profile={profile} />}
      {tab === "collections" && <DebitOrders session={session} notify={notify} profile={profile} />}
      {tab === "reconciliation" && <Reconciliation session={session} notify={notify} profile={profile} />}
    </div>
  );
}

function TrialBalance({ session }) {
  const [period, setPeriod] = useState("");
  const tb = useResource(session, "/finance/trial-balance" + (period ? "?period=" + period : ""));
  const data = tb.data;
  const loading = tb.loading && !data;
  return (
    <>
      {(data || loading) && (
        <div className="stat-grid three">
          <Stat label="Total debits" value={pula(data?.totalDebit)} loading={loading} />
          <Stat label="Total credits" value={pula(data?.totalCredit)} tone="blue" loading={loading} />
          <Stat
            label="Balanced"
            value={data?.balanced ? "Yes" : "No"}
            tone={!data || data.balanced ? "green" : "red"}
            note={data && "As of " + when(data.asOf)}
            loading={loading}
          />
        </div>
      )}
      <Panel
        title="Trial balance"
        subtitle={period ? "Period " + period : "All periods"}
        action={
          <input
            type="month"
            aria-label="Period"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          />
        }
      >
        <ErrorNote error={tb.error} />
        <DataTable
          rowKey={(r) => r.code}
          rows={data?.rows}
          loading={tb.loading}
          empty="No balances"
          emptyDetail="Accounts appear here once journals post to them; pick another period or clear it to see all periods."
          searchPlaceholder="Search account code, name or type…"
          columns={[
            { key: "code", label: "Account" },
            { key: "name", label: "Name" },
            { key: "accountType", label: "Type" },
            { key: "debit", label: "Debit", align: "right", render: (r) => pula(r.debit) },
            { key: "credit", label: "Credit", align: "right", render: (r) => pula(r.credit) },
            { key: "balance", label: "Balance", align: "right", render: (r) => pula(r.balance) },
          ]}
        />
      </Panel>
    </>
  );
}

function Journals({ session, notify, profile }) {
  const [period, setPeriod] = useState("");
  const journals = useResource(session, "/finance/journals" + (period ? "?period=" + period : ""), []);
  const [open, setOpen] = useState(null);
  const [reason, setReason] = useState("");
  const action = useAction(notify);
  const confirm = useConfirm();
  const reverse = async (journal) => {
    const ok = await confirm({
      title: "Reverse " + journal.ref + "?",
      message: (
        <>
          A reversal journal for {pula(journal.amount)} is posted against <strong>{journal.ref}</strong> (
          {journal.eventType} · {journal.sourceRef}). The original journal stays as it is; the reversal cannot be
          undone.
        </>
      ),
      confirmLabel: "Reverse journal",
      tone: "danger",
    });
    if (!ok) return;
    const ref = journal.ref;
    const done = await action.run(
      () => request(session, `/finance/journals/${ref}/reverse`, { method: "POST", body: { reason } }),
      "Reversal posted for " + ref,
    );
    if (done) {
      setReason("");
      setOpen(null);
      journals.reload();
    }
  };
  return (
    <Panel
      title="Journals"
      subtitle="Posted journals never change; a correction is a reversal journal."
      action={
        <input type="month" aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value)} />
      }
    >
      <ErrorNote error={journals.error} />
      <DataTable
        rowKey={(r) => r.ref}
        rows={journals.data}
        loading={journals.loading}
        empty="No journals"
        emptyDetail="Journals post automatically from premiums, claims, commissions and cessions in the chosen period."
        searchPlaceholder="Search journal, event, source, domain…"
        onRowClick={(r) => setOpen(r)}
        columns={[
          { key: "ref", label: "Journal" },
          { key: "eventType", label: "Event" },
          { key: "sourceRef", label: "Source" },
          { key: "domain", label: "Domain" },
          { key: "periodCode", label: "Period" },
          { key: "amount", label: "Amount", align: "right", render: (r) => pula(r.amount) },
          {
            key: "costCentre",
            label: "Dimensions",
            render: (r) => <small className="ws-hint">{[r.costCentre, r.policyRef, r.product, r.intermediaryRef, r.treatyRef, r.schemeRef].filter(Boolean).join(" · ") || "—"}</small>,
          },
          {
            key: "status",
            label: "Status",
            sortValue: (r) => (r.reversesRef ? "Reversal of " + r.reversesRef : r.status),
            render: (r) => (
              <Badge>{r.reversesRef ? "Reversal of " + r.reversesRef : r.status}</Badge>
            ),
          },
          { key: "glBatchRef", label: "GL batch", render: (r) => r.glBatchRef || "—" },
        ]}
      />
      {open && (
        <Drawer
          title={open.ref + " · " + open.description}
          description={open.eventType + " · " + open.sourceRef + " · " + pula(open.amount)}
          size="lg"
          onClose={() => setOpen(null)}
        >
          <div className="ws-kv">
            <div><small>Event date</small><strong>{open.eventDate}</strong></div>
            <div><small>Accounting date</small><strong>{open.accountingDate}</strong></div>
            <div>
              <small>Posting rule</small>
              <strong>
                {open.ruleVersion == null
                  ? "—"
                  : "v" + open.ruleVersion + (open.postingRuleId == null ? " (version no longer on file)" : "")}
              </strong>
            </div>
            <div><small>Posted by</small><strong>{open.createdBy}</strong></div>
          </div>
          <DataTable
            rowKey={(l) => l.lineNo}
            rows={open.lines}
            empty="No lines"
            columns={[
              { key: "accountCode", label: "Account" },
              { key: "accountName", label: "Name" },
              { key: "debit", label: "Debit", align: "right", render: (l) => pula(l.debit) },
              { key: "credit", label: "Credit", align: "right", render: (l) => pula(l.credit) },
            ]}
          />
          {can(profile, "MANAGE_FINANCE") && open.status === "POSTED" && !open.reversesRef && (
            <FormGrid
              submitLabel="Reverse journal"
              busy={action.busy}
              error={action.error}
              onSubmit={() => reverse(open)}
            >
              <Field label="Reason for reversal" full>
                <input value={reason} onChange={(e) => setReason(e.target.value)} required />
              </Field>
            </FormGrid>
          )}
        </Drawer>
      )}
    </Panel>
  );
}

function Exceptions({ session, notify, profile }) {
  const list = useResource(session, "/finance/exceptions", []);
  const action = useAction(notify);
  const confirm = useConfirm();
  const retry = async (r) => {
    const ok = await confirm({
      title: "Retry " + r.eventType + " for " + r.sourceRef + "?",
      message: (
        <>
          The event for {pula(r.amount)} is posted again with the current posting rules. It failed because:{" "}
          <em>{r.reason}</em>. If the rule has been fixed, a journal is created.
        </>
      ),
      confirmLabel: "Retry posting",
    });
    if (!ok) return;
    await action.run(
      () => request(session, `/finance/exceptions/${r.id}/retry`, { method: "POST" }),
      "Retried " + r.eventType,
    );
    list.reload();
  };
  return (
    <Panel
      title="Financial exceptions"
      subtitle="Events that could not post. Fix the posting rule, then retry; the business transaction was never blocked."
    >
      <ErrorNote error={list.error || action.error} />
      <DataTable
        rows={list.data}
        loading={list.loading}
        empty="No unposted events"
        emptyDetail="An event appears here when no active posting rule can post it to a journal."
        searchPlaceholder="Search event, source, reason…"
        columns={[
          { key: "eventType", label: "Event" },
          { key: "sourceRef", label: "Source" },
          { key: "amount", label: "Amount", align: "right", render: (r) => pula(r.amount) },
          { key: "reason", label: "Reason" },
          { key: "status", label: "Status", render: (r) => <Badge>{r.status}</Badge> },
          { key: "journalRef", label: "Journal", render: (r) => r.journalRef || "—" },
          {
            key: "act",
            label: "",
            render: (r) =>
              r.status === "OPEN" &&
              can(profile, "MANAGE_FINANCE") && (
                <Button variant="secondary" icon={RefreshCw} busy={action.busy} onClick={() => retry(r)}>
                  Retry
                </Button>
              ),
          },
        ]}
      />
    </Panel>
  );
}

/**
 * Posting rules are versioned (NS-SH08-001): a change proposes the next version with a reason and an effective date,
 * someone else approves it, and it applies to events dated from then on. Journals keep the version they posted with.
 */
function Rules({ session, notify, profile }) {
  const rules = useResource(session, "/finance/posting-rules", []);
  const accounts = useResource(session, "/finance/accounts", []);
  const [edit, setEdit] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [history, setHistory] = useState(false);
  const action = useAction(notify);
  const confirm = useConfirm();
  const me = profile?.username;
  // The local calendar date (not UTC), so a change made after midnight is not dated yesterday.
  const today = todayIso();
  const all = rules.data || [];
  const pendingFor = (eventType) => all.find((r) => r.eventType === eventType && r.approvalStatus === "PENDING_APPROVAL");
  const latestFor = (eventType) => all.filter((r) => r.eventType === eventType).reduce((a, r) => Math.max(a, r.version), 0);
  // Today's rule, anything waiting or scheduled; the full history on request.
  const shown = history
    ? all
    : all.filter(
        (r) =>
          r.inForce ||
          r.approvalStatus === "PENDING_APPROVAL" ||
          (r.approvalStatus === "APPROVED" && r.effectiveFrom > today),
      );
  const save = async () => {
    const done = await action.run(
      () =>
        request(session, "/finance/posting-rules/" + encodeURIComponent(edit.eventType), {
          method: "PUT",
          body: { ...edit, baseVersion: latestFor(edit.eventType) },
        }),
      "Change proposed — another user must approve it",
    );
    if (done) {
      setEdit(null);
      rules.reload();
    }
  };
  const approve = async (r) => {
    const ok = await confirm({
      title: `Approve ${r.eventType} v${r.version}?`,
      message: (
        <>
          {r.updatedBy} proposed Dr {r.debitAccount} / Cr {r.creditAccount} ({r.status}) from {r.effectiveFrom}:{" "}
          <em>{r.changeReason}</em>. Events dated from then on post with it; journals already posted keep their version.
        </>
      ),
      confirmLabel: "Approve",
    });
    if (!ok) return;
    const done = await action.run(
      () =>
        request(session, `/finance/posting-rules/${encodeURIComponent(r.eventType)}/versions/${r.version}/approve`, {
          method: "POST",
        }),
      `${r.eventType} v${r.version} approved`,
    );
    if (done) rules.reload();
  };
  const reject = async () => {
    const done = await action.run(
      () =>
        request(
          session,
          `/finance/posting-rules/${encodeURIComponent(rejecting.eventType)}/versions/${rejecting.version}/reject`,
          { method: "POST", body: { reason: rejecting.reason } },
        ),
      `${rejecting.eventType} v${rejecting.version} rejected`,
    );
    if (done) {
      setRejecting(null);
      rules.reload();
    }
  };
  const startEdit = (r) => {
    if (!can(profile, "MANAGE_FINANCE")) return;
    const pending = pendingFor(r.eventType);
    if (pending) {
      notify?.(`${r.eventType} v${pending.version} is awaiting approval; approve or reject it first.`, "error");
      return;
    }
    setEdit({
      eventType: r.eventType,
      debitAccount: r.debitAccount,
      creditAccount: r.creditAccount,
      amountField: r.amountField,
      domain: r.domain,
      status: r.status,
      description: r.description,
      effectiveFrom: today,
      reason: "",
      product: r.product || "",
      costCentre: r.costCentre || "",
      failureMode: r.failureMode || "CONTINUE",
    });
  };
  const accountSelect = (field) => (
    <select aria-label={field} value={edit[field]} onChange={(e) => setEdit({ ...edit, [field]: e.target.value })}>
      {(accounts.data || []).map((a) => (
        <option key={a.code} value={a.code}>
          {a.code} · {a.name}
        </option>
      ))}
    </select>
  );
  return (
    <>
      <Panel
        title="Posting rules"
        subtitle="Event → debit / credit. A change is a new version that someone else approves; it applies to events dated from its effective date, and every journal keeps the version it posted with."
        action={
          <Button variant="secondary" onClick={() => setHistory(!history)}>
            {history ? "Hide history" : "Show history"}
          </Button>
        }
      >
        <ErrorNote error={rules.error || (!edit && !rejecting && action.error)} />
        <DataTable
          rowKey={(r) => r.id}
          rows={shown}
          loading={rules.loading}
          empty="No posting rules"
          emptyDetail="Each business event needs a rule naming the accounts it debits and credits before it can post."
          searchPlaceholder="Search event, account, domain…"
          onRowClick={can(profile, "MANAGE_FINANCE") ? startEdit : undefined}
          columns={[
            // Paired columns (event and version, debit and credit, domain and product, proposer and decider)
            // keep the register inside its panel instead of hiding the last columns behind a sideways scroll.
            { key: "eventType", label: "Event · version", render: (r) => <>{r.eventType}<br />{"v" + r.version}</> },
            { key: "debitAccount", label: "Debit / credit", render: (r) => <>{r.debitAccount}<br />{r.creditAccount}</> },
            { key: "domain", label: "Domain · product", render: (r) => <>{r.domain}<br />{r.product || "All"}</> },
            { key: "costCentre", label: "Cost centre", render: (r) => r.costCentre || "—" },
            { key: "status", label: "Posts", render: (r) => <Badge>{r.status.replace("_", " ")}</Badge> },
            { key: "failureMode", label: "On failure", render: (r) => (r.failureMode === "BLOCK" ? <Badge tone="red">Blocks</Badge> : "Exception") },
            {
              key: "effectiveFrom",
              label: "Applies",
              render: (r) => (r.effectiveTo ? `${r.effectiveFrom} – ${r.effectiveTo}` : `from ${r.effectiveFrom}`),
            },
            {
              key: "approvalStatus",
              label: "Approval",
              render: (r) => <Badge>{r.inForce ? "IN FORCE" : r.approvalStatus.replace("_", " ")}</Badge>,
            },
            { key: "updatedBy", label: "Proposed / decided by", render: (r) => <>{r.updatedBy}<br />{r.approvedBy || "—"}</> },
            {
              key: "act",
              label: "",
              render: (r) =>
                r.approvalStatus !== "PENDING_APPROVAL" || !can(profile, "APPROVE_JOURNAL") ? null : r.updatedBy ===
                  me ? (
                  <small className="ws-hint">Needs another approver</small>
                ) : (
                  <span className="ws-row-actions" role="presentation" onClick={(e) => e.stopPropagation()}>
                    <Button variant="secondary" busy={action.busy} onClick={() => approve(r)}>
                      Approve
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => setRejecting({ eventType: r.eventType, version: r.version, reason: "" })}
                    >
                      Reject
                    </Button>
                  </span>
                ),
            },
          ]}
        />
      </Panel>
      {rejecting && (
        <Drawer
          title={`Reject ${rejecting.eventType} v${rejecting.version}`}
          description="The proposer sees your reason. The rule in force stays as it is."
          onClose={() => setRejecting(null)}
        >
          <FormGrid busy={action.busy} error={action.error} onSubmit={reject} submitLabel="Reject">
            <Field label="Reason" full>
              <input
                value={rejecting.reason}
                onChange={(e) => setRejecting({ ...rejecting, reason: e.target.value })}
              />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {edit && (
        <Drawer
          title={"Propose a change · " + edit.eventType}
          description="This becomes the next version once someone else approves it. Events dated before its effective date, and journals already posted, keep the version they had."
          onClose={() => setEdit(null)}
        >
          <FormGrid busy={action.busy} error={action.error} onSubmit={save} submitLabel="Propose change">
            <Field label="Debit account">{accountSelect("debitAccount")}</Field>
            <Field label="Credit account">{accountSelect("creditAccount")}</Field>
            <Field label="Amount field">
              <input value={edit.amountField} onChange={(e) => setEdit({ ...edit, amountField: e.target.value })} />
            </Field>
            <Field label="Domain">
              <select value={edit.domain} onChange={(e) => setEdit({ ...edit, domain: e.target.value })}>
                {["INDIVIDUAL", "GROUP", "SHARED"].map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </Field>
            <Field label="Status" hint="NOT_POSTED: deliberately not posted under the recognition basis in force">
              <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
                <option>ACTIVE</option>
                <option>INACTIVE</option>
                <option>NOT_POSTED</option>
              </select>
            </Field>
            <Field label="Product (empty = every product)">
              <input value={edit.product} maxLength={100} onChange={(e) => setEdit({ ...edit, product: e.target.value })} />
            </Field>
            <Field label="Cost centre">
              <input value={edit.costCentre} maxLength={20} onChange={(e) => setEdit({ ...edit, costCentre: e.target.value })} />
            </Field>
            <Field label="If it cannot post" hint="BLOCK refuses the business action instead of raising a financial exception">
              <select value={edit.failureMode} onChange={(e) => setEdit({ ...edit, failureMode: e.target.value })}>
                <option value="CONTINUE">Continue, raise an exception</option>
                <option value="BLOCK">Block the business action</option>
              </select>
            </Field>
            <Field label="Description">
              <input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
            </Field>
            <Field label="Effective from">
              <input
                type="date"
                value={edit.effectiveFrom}
                onChange={(e) => setEdit({ ...edit, effectiveFrom: e.target.value })}
              />
            </Field>
            <Field label="Reason for the change" full>
              <input value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </>
  );
}

function Periods({ session, notify, profile }) {
  const periods = useResource(session, "/finance/periods", []);
  const [code, setCode] = useState(thisMonth());
  const [reason, setReason] = useState("");
  const [acknowledge, setAcknowledge] = useState(false);
  const action = useAction(notify);
  const confirm = useConfirm();
  const current = (periods.data || []).find((p) => p.code === code);
  const counts = current
    ? " It has " + current.journalCount + " journals, " + current.unexportedCount + " not yet exported to the GL."
    : "";
  const prompts = {
    "soft-close": {
      title: "Soft-close " + code + "?",
      message: "Period " + code + " moves to soft-closed." + counts,
      confirmLabel: "Soft-close",
    },
    reopen: {
      title: "Ask to reopen " + code + "?",
      message: "Someone with Finance authority must authorise it before " + code + " opens again." + (reason ? " Reason: " + reason + "." : ""),
      confirmLabel: "Ask to reopen",
    },
    close: {
      title: "Close " + code + "?",
      message:
        "Period " + code + " is closed." + counts +
        (acknowledge
          ? " With open items, your request waits for another person with close authority to authorise it."
          : " Closing lists any unposted events, unexported journals and unacknowledged GL batches."),
      confirmLabel: "Close period",
      tone: "danger",
    },
  };
  const act = async (verb) => {
    if (!(await confirm(prompts[verb]))) return;
    const done = await action.run(
      () =>
        request(session, `/finance/periods/${code}/${verb}`, {
          method: "POST",
          body: { reason, acknowledgeOpenItems: acknowledge },
        }),
      "Period " + code + ": " + verb,
    );
    if (done) {
      periods.reload();
      report.reload();
    }
  };
  const report = useResource(session, code ? "/finance/periods/" + code + "/close-report" : null, []);
  const decideReopen = async (p, verdict) => {
    const done = await action.run(
      () => request(session, `/finance/periods/${p.code}/reopen/${verdict}`, { method: "POST" }),
      verdict === "approve" ? "Period " + p.code + " reopened" : "Reopening of " + p.code + " declined",
    );
    if (done) periods.reload();
  };
  // AT-SH08-03: a close with open items someone else acknowledged waits for a second CLOSE_PERIOD holder.
  const decideClose = async (p, verdict) => {
    const done = await action.run(
      () => request(session, `/finance/periods/${p.code}/close/${verdict}`, { method: "POST" }),
      verdict === "approve" ? "Period " + p.code + " closed" : "Closing " + p.code + " with open items declined",
    );
    if (done) {
      periods.reload();
      report.reload();
    }
  };
  return (
    <>
      <Panel title={"Close report · " + code} subtitle="What stands in the way of closing the period. Closing with open items needs a reason and your acknowledgement.">
        <ErrorNote error={report.error} />
        <DataTable
          rowKey={(r) => r.code}
          rows={report.data}
          loading={report.loading}
          searchFrom={99}
          empty="Nothing to report"
          columns={[
            { key: "label", label: "Open item" },
            { key: "count", label: "Count", align: "right", render: (r) => (r.count > 0 ? <Badge tone="amber">{r.count}</Badge> : <Badge tone="green">0</Badge>) },
            { key: "examples", label: "Examples", render: (r) => <small className="ws-hint">{(r.examples || []).slice(0, 6).join(", ") || "—"}</small> },
          ]}
        />
      </Panel>
      {can(profile, "CLOSE_PERIOD") && (
        <Panel title="Period control" subtitle="Open → soft-closed → closed. Closing lists unposted events, unexported journals and unacknowledged GL batches.">
          <div className="field-grid">
            <Field label="Period">
              <input type="month" value={code} onChange={(e) => setCode(e.target.value)} />
            </Field>
            <Field label="Reason (needed to reopen or close with open items)">
              <input value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <Field label="Close with open items" full>
              <span>
                <input
                  type="checkbox"
                  checked={acknowledge}
                  onChange={(e) => setAcknowledge(e.target.checked)}
                />{" "}
                I have reviewed the open items and accept closing with them
              </span>
            </Field>
          </div>
          <ErrorNote error={action.error} />
          <div className="ws-form-actions">
            <Button variant="secondary" busy={action.busy} onClick={() => act("soft-close")}>
              Soft-close
            </Button>
            <Button variant="secondary" busy={action.busy} onClick={() => act("reopen")}>
              Ask to reopen
            </Button>
            <Button busy={action.busy} onClick={() => act("close")}>
              Close period
            </Button>
          </div>
        </Panel>
      )}
      <Panel title="Accounting periods">
        <ErrorNote error={periods.error} />
        <DataTable
          rowKey={(r) => r.code}
          rows={periods.data}
          loading={periods.loading}
          empty="No accounting periods"
          emptyDetail="A period appears once a journal posts into its month."
          searchPlaceholder="Search period, status, note…"
          columns={[
            { key: "code", label: "Period" },
            { key: "status", label: "Status", render: (r) => <Badge>{r.status.replace("_", " ")}</Badge> },
            { key: "journalCount", label: "Journals", align: "right" },
            { key: "unexportedCount", label: "Not exported", align: "right" },
            { key: "note", label: "Note", render: (r) => r.note || "—" },
            { key: "updatedBy", label: "By" },
            { key: "updatedAt", label: "When", render: (r) => when(r.updatedAt) },
            {
              key: "reopen",
              label: "Reopen request",
              render: (r) =>
                !r.reopenRequestedBy ? (
                  "—"
                ) : can(profile, "REOPEN_PERIOD") && r.reopenRequestedBy !== profile?.username ? (
                  <span className="ws-row-actions">
                    <small className="ws-hint">{r.reopenRequestedBy + ": " + r.reopenReason}</small>
                    <Button variant="secondary" busy={action.busy} onClick={() => decideReopen(r, "approve")}>
                      Authorise
                    </Button>
                    <Button variant="ghost" busy={action.busy} onClick={() => decideReopen(r, "reject")}>
                      Decline
                    </Button>
                  </span>
                ) : (
                  <small className="ws-hint">{"Asked by " + r.reopenRequestedBy + "; waiting for another person"}</small>
                ),
            },
            {
              key: "closeRequest",
              label: "Close with open items",
              render: (r) =>
                !r.closeRequestedBy ? (
                  "—"
                ) : can(profile, "CLOSE_PERIOD") && r.closeRequestedBy !== profile?.username ? (
                  <span className="ws-row-actions">
                    <small className="ws-hint">{r.closeRequestedBy + ": " + r.closeReason + " (" + (r.closeItems || "") + ")"}</small>
                    <Button variant="secondary" busy={action.busy} onClick={() => decideClose(r, "approve")}>
                      Authorise close
                    </Button>
                    <Button variant="ghost" busy={action.busy} onClick={() => decideClose(r, "reject")}>
                      Decline
                    </Button>
                  </span>
                ) : (
                  <small className="ws-hint">{"Asked by " + r.closeRequestedBy + "; waiting for another person"}</small>
                ),
            },
          ]}
        />
      </Panel>
    </>
  );
}

function GlExport({ session, notify, profile }) {
  const batches = useResource(session, "/finance/gl-batches", []);
  const [ack, setAck] = useState(null);
  const action = useAction(notify);
  // A form opens clean: an error from an earlier action on the list (e.g. "Reconcile to GL totals") is not shown in it.
  const openAck = (value) => {
    action.setError("");
    setAck(value);
  };
  const confirm = useConfirm();
  const exportNow = async () => {
    const ok = await confirm({
      title: "Prepare a GL batch?",
      message:
        "Every posted journal not yet on a GL batch, including those from rejected batches, is bundled into a new batch with its control totals. Submit it to the GL as the next step.",
      confirmLabel: "Prepare batch",
    });
    if (!ok) return;
    const done = await action.run(
      () => request(session, "/finance/gl-batches", { method: "POST" }),
      "GL batch prepared",
    );
    if (done) batches.reload();
  };
  const [simulate, setSimulate] = useState("ACCEPT");
  const submit = async (r) => {
    const done = await action.run(
      () => request(session, `/finance/gl-batches/${r.ref}/submit`, { method: "POST", body: { simulate } }),
      "GL batch " + r.ref + " sent to the GL (simulated)",
    );
    if (done) batches.reload();
  };
  const statusCheck = async (r) => {
    const done = await action.run(
      () => request(session, `/finance/gl-batches/${r.ref}/status-check`, { method: "POST" }),
      "Checked with the GL by batch id",
    );
    if (done) batches.reload();
  };
  const reconcileFromGl = async (r) => {
    const done = await action.run(
      () => request(session, `/finance/gl-batches/${r.ref}/reconcile`, { method: "POST", body: {} }),
      "GL batch " + r.ref + " reconciled to the GL's totals",
    );
    if (done) batches.reload();
  };
  const download = async (r) => {
    const done = await action.run(() => request(session, `/finance/gl-batches/${r.ref}/export`));
    if (!done) return;
    const f = done.data;
    const cols = ["lineId", "journalRef", "eventType", "accountingDate", "periodCode", "accountCode", "debit", "credit", "currency", "costCentre", "policyRef", "product", "intermediaryRef", "treatyRef", "schemeRef", "description"];
    const esc = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
    const csv = ["# batch " + f.batchRef + " · journals " + f.journalCount + " · lines " + f.lineCount + " · debit " + f.debitTotal + " · credit " + f.creditTotal + " · " + f.currency, cols.join(",")]
      .concat(f.lines.map((l) => cols.map((c) => esc(l[c])).join(",")))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = f.batchRef + ".csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  const acknowledge = async () => {
    const done = await action.run(
      () =>
        ack.mode === "reconcile"
          ? request(session, `/finance/gl-batches/${ack.ref}/reconcile`, {
              method: "POST",
              body: { glDebitTotal: ack.glDebitTotal, glCreditTotal: ack.glCreditTotal },
            })
          : request(session, `/finance/gl-batches/${ack.ref}/acknowledge`, {
              method: "POST",
              body: { status: ack.status, glReference: ack.glReference, note: ack.note },
            }),
      ack.mode === "reconcile" ? "GL batch " + ack.ref + " reconciled" : "GL batch " + ack.ref + " " + ack.status.toLowerCase(),
    );
    if (done) {
      setAck(null);
      batches.reload();
    }
  };
  return (
    <>
      <Panel
        title="GL export batches"
        subtitle="Prepared → submitted → accepted or rejected → reconciled. The corporate GL here is a SIMULATOR keyed by batch id: sending a batch again never posts it twice, and a lost answer is resolved by asking by batch id."
        action={
          can(profile, "EXPORT_GL") && (
            <span className="ws-row-actions">
              <select aria-label="Simulated GL answer" value={simulate} onChange={(e) => setSimulate(e.target.value)}>
                <option value="ACCEPT">GL accepts (simulated)</option>
                <option value="REJECT">GL rejects (simulated)</option>
                <option value="TIMEOUT">GL posts, answer lost (simulated)</option>
              </select>
              <Button icon={Upload} busy={action.busy} onClick={exportNow}>
                Prepare GL batch
              </Button>
            </span>
          )
        }
      >
        <ErrorNote error={batches.error || (!ack && action.error)} />
        <DataTable
          rowKey={(r) => r.ref}
          rows={batches.data}
          loading={batches.loading}
          empty="No GL batches"
          emptyDetail="Export to GL bundles every posted journal not yet sent into a batch."
          searchPlaceholder="Search batch, status, GL reference…"
          columns={[
            { key: "ref", label: "Batch" },
            { key: "status", label: "Status", render: (r) => <Badge>{r.status}</Badge> },
            { key: "journalCount", label: "Journals", align: "right" },
            { key: "lineCount", label: "Lines", align: "right" },
            { key: "debitTotal", label: "Debits", align: "right", render: (r) => pula(r.debitTotal) },
            { key: "creditTotal", label: "Credits", align: "right", render: (r) => pula(r.creditTotal) },
            { key: "glReference", label: "GL ref", render: (r) => r.glReference || "—" },
            { key: "periodCodes", label: "Periods", render: (r) => r.periodCodes || "—" },
            { key: "deliveryNote", label: "Last delivery", render: (r) => <small className="ws-hint">{r.deliveryNote || r.note || "—"}</small> },
            { key: "createdAt", label: "Prepared", render: (r) => when(r.createdAt) },
            {
              key: "file",
              label: "",
              render: (r) => (
                <Button variant="ghost" icon={FileDown} onClick={() => download(r)}>
                  Export file
                </Button>
              ),
            },
            {
              key: "act",
              label: "",
              render: (r) =>
                !can(profile, "EXPORT_GL") ? null : r.status === "PREPARED" ? (
                  <Button variant="secondary" icon={Upload} busy={action.busy} onClick={() => submit(r)}>
                    Submit to GL
                  </Button>
                ) : r.status === "SUBMITTED" ? (
                  <span className="ws-row-actions">
                    <Button variant="secondary" busy={action.busy} onClick={() => statusCheck(r)}>
                      Check status by batch id
                    </Button>
                    <Button
                      variant="ghost"
                      icon={FileDown}
                      onClick={() => openAck({ ref: r.ref, status: "ACCEPTED", glReference: "", note: "" })}
                    >
                      Record GL response
                    </Button>
                  </span>
                ) : r.status === "ACCEPTED" ? (
                  <span className="ws-row-actions">
                    <Button variant="secondary" busy={action.busy} onClick={() => reconcileFromGl(r)}>
                      Reconcile to GL totals
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => openAck({ ref: r.ref, mode: "reconcile", glDebitTotal: "", glCreditTotal: "" })}
                    >
                      Enter totals
                    </Button>
                  </span>
                ) : null,
            },
          ]}
        />
      </Panel>
      {ack && ack.mode === "reconcile" && (
        <Drawer
          title={"Reconcile · " + ack.ref}
          description="Enter the totals the GL reports as posted for this batch. They must equal the batch control totals."
          onClose={() => setAck(null)}
        >
          <FormGrid busy={action.busy} error={action.error} onSubmit={acknowledge} submitLabel="Reconcile">
            <Field label="GL debit total">
              <input type="number" step="0.01" required value={ack.glDebitTotal}
                onChange={(e) => setAck({ ...ack, glDebitTotal: e.target.value })} />
            </Field>
            <Field label="GL credit total">
              <input type="number" step="0.01" required value={ack.glCreditTotal}
                onChange={(e) => setAck({ ...ack, glCreditTotal: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {ack && ack.mode !== "reconcile" && (
        <Drawer
          title={"GL response · " + ack.ref}
          description="Record what the GL did with this batch. A rejected batch's journals go out again in the next export."
          onClose={() => setAck(null)}
        >
          <FormGrid busy={action.busy} error={action.error} onSubmit={acknowledge} submitLabel="Save response">
            <Field label="Outcome">
              <select value={ack.status} onChange={(e) => setAck({ ...ack, status: e.target.value })}>
                <option>ACCEPTED</option>
                <option>REJECTED</option>
              </select>
            </Field>
            <Field label="GL reference">
              <input value={ack.glReference} onChange={(e) => setAck({ ...ack, glReference: e.target.value })} />
            </Field>
            <Field label="Note (required when rejected)" full>
              <input value={ack.note} onChange={(e) => setAck({ ...ack, note: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </>
  );
}

const blankLine = () => ({ account: "", debit: "", credit: "" });

/**
 * Manual journals (Solution Blueprint §7): proposed with a reason by someone holding MANAGE_FINANCE, posted only when
 * someone else approves it with APPROVE_JOURNAL. Until then no balance moves.
 */
function ManualJournals({ session, notify, profile }) {
  const list = useResource(session, "/finance/manual-journals", []);
  const accounts = useResource(session, "/finance/accounts", []);
  const action = useAction(notify);
  const confirm = useConfirm();
  const [draft, setDraft] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const me = profile?.username;
  const totals = (lines) =>
    lines.reduce(
      (t, l) => ({ debit: t.debit + (Number(l.debit) || 0), credit: t.credit + (Number(l.credit) || 0) }),
      { debit: 0, credit: 0 },
    );
  const setLine = (i, patch) => setDraft({ ...draft, lines: draft.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const propose = async () => {
    const done = await action.run(
      () =>
        request(session, "/finance/manual-journals", {
          method: "POST",
          body: {
            ...draft,
            lines: draft.lines
              .filter((l) => l.account)
              .map((l) => ({ account: l.account, debit: l.debit || 0, credit: l.credit || 0 })),
          },
        }),
      "Manual journal sent for approval",
    );
    if (done) {
      setDraft(null);
      list.reload();
    }
  };
  const approve = async (r) => {
    const ok = await confirm({
      title: "Post manual journal " + r.ref + "?",
      message: (
        <>
          {r.madeBy} proposed {pula(r.amount)}: <em>{r.reason}</em>. Approving posts it to the subledger.
        </>
      ),
      confirmLabel: "Approve and post",
    });
    if (!ok) return;
    const done = await action.run(
      () => request(session, `/finance/manual-journals/${r.ref}/approve`, { method: "POST" }),
      r.ref + " posted",
    );
    if (done) list.reload();
  };
  const reject = async () => {
    const done = await action.run(
      () =>
        request(session, `/finance/manual-journals/${rejecting.ref}/reject`, {
          method: "POST",
          body: { reason: rejecting.reason },
        }),
      rejecting.ref + " rejected",
    );
    if (done) {
      setRejecting(null);
      list.reload();
    }
  };
  const sum = draft ? totals(draft.lines) : null;
  return (
    <>
      <Panel
        title="Manual journals"
        subtitle="Each one is proposed with a reason and posted only when someone else approves it."
        action={
          can(profile, "MANAGE_FINANCE") && (
            <Button
              onClick={() =>
                setDraft({
                  description: "",
                  reason: "",
                  accountingDate: todayIso(),
                  lines: [blankLine(), blankLine()],
                })
              }
            >
              New manual journal
            </Button>
          )
        }
      >
        <ErrorNote error={list.error || (!draft && !rejecting && action.error)} />
        <DataTable
          rowKey={(r) => r.ref}
          rows={list.data}
          loading={list.loading}
          empty="No manual journals"
          emptyDetail="A manual journal corrects or adds an entry that no business event produced."
          searchPlaceholder="Search reference, description, person…"
          columns={[
            { key: "ref", label: "Reference" },
            { key: "description", label: "Description" },
            { key: "amount", label: "Amount", align: "right", render: (r) => pula(r.amount) },
            { key: "accountingDate", label: "Date" },
            { key: "status", label: "Status", render: (r) => <Badge>{r.status}</Badge> },
            { key: "madeBy", label: "Proposed by" },
            { key: "checkedBy", label: "Decided by", render: (r) => r.checkedBy || "—" },
            { key: "journalRef", label: "Journal", render: (r) => r.journalRef || r.decisionNote || "—" },
            {
              key: "act",
              label: "",
              render: (r) =>
                r.status !== "PENDING" || !can(profile, "APPROVE_JOURNAL") ? null : r.madeBy === me ? (
                  <small className="ws-hint">Needs another approver</small>
                ) : (
                  <span className="ws-row-actions">
                    <Button variant="secondary" busy={action.busy} onClick={() => approve(r)}>
                      Approve
                    </Button>
                    <Button variant="secondary" onClick={() => setRejecting({ ref: r.ref, reason: "" })}>
                      Reject
                    </Button>
                  </span>
                ),
            },
          ]}
        />
      </Panel>
      {draft && (
        <Drawer
          title="New manual journal"
          description="Debits must equal credits. It posts only after a second person approves it."
          onClose={() => setDraft(null)}
        >
          <FormGrid busy={action.busy} error={action.error} onSubmit={propose} submitLabel="Send for approval">
            <Field label="Description">
              <input
                required
                maxLength={300}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </Field>
            <Field label="Accounting date">
              <input
                type="date"
                required
                value={draft.accountingDate}
                onChange={(e) => setDraft({ ...draft, accountingDate: e.target.value })}
              />
            </Field>
            <Field label="Reason" full>
              <input
                required
                minLength={10}
                maxLength={1000}
                value={draft.reason}
                onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
              />
            </Field>
            {draft.lines.map((line, i) => (
              <React.Fragment key={i}>
                <Field label={"Line " + (i + 1) + " account"}>
                  <select value={line.account} onChange={(e) => setLine(i, { account: e.target.value })}>
                    <option value="">Choose…</option>
                    {(accounts.data || []).map((a) => (
                      <option key={a.code} value={a.code}>
                        {a.code} · {a.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={"Line " + (i + 1) + " debit or credit"}>
                  <span className="ws-row-actions">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Debit"
                      aria-label={"Line " + (i + 1) + " debit"}
                      value={line.debit}
                      onChange={(e) => setLine(i, { debit: e.target.value, credit: "" })}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Credit"
                      aria-label={"Line " + (i + 1) + " credit"}
                      value={line.credit}
                      onChange={(e) => setLine(i, { credit: e.target.value, debit: "" })}
                    />
                  </span>
                </Field>
              </React.Fragment>
            ))}
            <Field label="Totals" full>
              <span>
                Debits {pula(sum.debit)} · Credits {pula(sum.credit)}
                {sum.debit.toFixed(2) !== sum.credit.toFixed(2) && " · does not balance yet"}{" "}
                <Button variant="secondary" onClick={() => setDraft({ ...draft, lines: [...draft.lines, blankLine()] })}>
                  Add line
                </Button>
              </span>
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {rejecting && (
        <Drawer title={"Reject " + rejecting.ref} description="The proposer sees your reason." onClose={() => setRejecting(null)}>
          <FormGrid busy={action.busy} error={action.error} onSubmit={reject} submitLabel="Reject">
            <Field label="Reason" full>
              <input
                required
                minLength={5}
                value={rejecting.reason}
                onChange={(e) => setRejecting({ ...rejecting, reason: e.target.value })}
              />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </>
  );
}

/**
 * Suspense (Solution Blueprint §7): cash received that could not be applied. Allocating it to a policy or refunding
 * it is requested with a reason and applied only when someone else approves it.
 */
/** The split lines of a clearance request, in words; null when it allocates the whole receipt to one policy. */
function splitLines(r) {
  if (!r.allocations) return null;
  try {
    return JSON.parse(r.allocations)
      .map((l) => pula(l.amount) + " to " + l.policyRef)
      .join(", ");
  } catch {
    return null;
  }
}

const RECON_LABELS = {
  MATCHED: "Matched",
  MISSING_RECEIPT: "On the statement, not here",
  AMOUNT_MISMATCH: "Amount differs",
  CURRENCY_MISMATCH: "Currency differs",
  DUPLICATE: "Twice on the statement",
  NOT_ON_STATEMENT: "Here, not on the statement",
  LATE_SETTLEMENT: "Settled late (closed or unconfirmed here)",
};

/** Statement lines "reference,amount[,currency][,valueDate]", one per line; a header line is skipped. */
function parseStatementLines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^reference/i.test(line))
    .map((line) => {
      const [reference, amount, currency, valueDate] = line.split(",").map((part) => part.trim());
      return { reference, amount, currency: currency || undefined, valueDate: valueDate || undefined };
    });
}

/**
 * Statement reconciliation (NS-SH04-006): upload a provider or bank statement; every line is matched to a receipt
 * by reference and checked for amount and currency, and receipts the statement does not show are listed too. Each
 * exception stays open with an owner and its age until someone says how it was resolved.
 */
function Reconciliation({ session, notify, profile }) {
  const open = useResource(session, "/collections/reconciliation", []);
  const statements = useResource(session, "/collections/statements", []);
  const action = useAction(notify);
  const [upload, setUpload] = useState(null);
  const [resolving, setResolving] = useState(null);
  const manage = can(profile, "MANAGE_FINANCE");
  const today = todayIso();
  const send = async () => {
    const done = await action.run(
      () =>
        request(session, "/collections/statements", {
          method: "POST",
          body: {
            provider: upload.provider,
            periodFrom: upload.periodFrom,
            periodTo: upload.periodTo,
            lines: parseStatementLines(upload.lines),
            ...(upload.externalBatchId?.trim()
              ? {
                  manifest: {
                    schemaVersion: "statement-1",
                    source: (upload.source || upload.provider).trim(),
                    externalBatchId: upload.externalBatchId.trim(),
                    recordCount: parseStatementLines(upload.lines).length,
                    currency: CURRENCY,
                    controlTotal: parseStatementLines(upload.lines)
                      .reduce((sum, line) => sum + Number(line.amount || 0), 0)
                      .toFixed(2),
                  },
                }
              : {}),
          },
        }),
      "Statement reconciled",
    );
    if (done) {
      setUpload(null);
      open.reload();
      statements.reload();
    }
  };
  const resolve = async () => {
    const done = await action.run(
      () =>
        request(session, `/collections/reconciliation/${resolving.id}/resolve`, {
          method: "POST",
          body: { resolution: resolving.resolution },
        }),
      "Exception resolved",
    );
    if (done) {
      setResolving(null);
      open.reload();
      statements.reload();
    }
  };
  const assign = async (item, owner) => {
    const done = await action.run(
      () => request(session, `/collections/reconciliation/${item.id}/assign`, { method: "POST", body: { owner } }),
      "Owner set",
    );
    if (done) open.reload();
  };
  return (
    <>
      <Panel
        title="Open reconciliation exceptions"
        subtitle="Oldest first. Each has an owner and stays open until someone records how it was resolved."
        action={
          manage && (
            <Button
              icon={Upload}
              onClick={() => setUpload({ provider: "", periodFrom: today, periodTo: today, lines: "", externalBatchId: "", source: "" })}
            >
              Reconcile a statement
            </Button>
          )
        }
      >
        <ErrorNote error={open.error || (!upload && !resolving && action.error)} />
        <DataTable
          rows={open.data}
          loading={open.loading}
          empty="No open exceptions"
          emptyDetail="Every statement line matched a receipt, or each difference has been resolved."
          searchPlaceholder="Search reference, statement, owner…"
          columns={[
            { key: "statementRef", label: "Statement" },
            { key: "providerRef", label: "Reference" },
            { key: "status", label: "Exception", render: (r) => <Badge>{RECON_LABELS[r.status] || r.status}</Badge> },
            { key: "amount", label: "Amount", align: "right", render: (r) => (r.amount == null ? "—" : pula(r.amount)) },
            {
              key: "expectedAmount",
              label: "Recorded here",
              align: "right",
              render: (r) => (r.expectedAmount == null ? "—" : pula(r.expectedAmount)),
            },
            { key: "ageDays", label: "Age", align: "right", render: (r) => r.ageDays + " d" },
            {
              key: "owner",
              label: "Owner",
              render: (r) =>
                manage ? (
                  <input
                    className="input compact-input"
                    defaultValue={r.owner || ""}
                    aria-label={"Owner of " + r.providerRef}
                    onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== r.owner && assign(r, e.target.value.trim())}
                  />
                ) : (
                  r.owner || "—"
                ),
            },
            {
              key: "act",
              label: "",
              render: (r) =>
                manage && (
                  <Button variant="secondary" onClick={() => setResolving({ ...r, resolution: "" })}>
                    Resolve
                  </Button>
                ),
            },
          ]}
        />
      </Panel>
      <Panel title="Statements" subtitle="Each upload is kept with its counts.">
        <ErrorNote error={statements.error} />
        <DataTable
          rows={statements.data.map((s) => ({ ...s, id: s.ref }))}
          loading={statements.loading}
          empty="No statements yet"
          emptyDetail="Reconcile a provider or bank statement to see it here."
          columns={[
            { key: "ref", label: "Statement" },
            { key: "provider", label: "Provider" },
            { key: "externalBatchId", label: "External id", render: (s) => s.externalBatchId || "—" },
            { key: "periodFrom", label: "Period", render: (s) => s.periodFrom + " to " + s.periodTo },
            { key: "lines", label: "Lines", align: "right" },
            { key: "matched", label: "Matched", align: "right" },
            { key: "openExceptions", label: "Open", align: "right" },
            {
              key: "totals",
              label: "Control totals",
              render: (s) =>
                s.totals ? (
                  <small className="ws-hint">
                    statement {pula(s.totals.statementTotal)} · matched {pula(s.totals.matchedTotal)} · receipts here {pula(s.totals.receiptsTotal)} ·
                    allocated {pula(s.totals.allocationsTotal)} · ledger cash {pula(s.totals.ledgerCash)} · difference {pula(s.totals.statementLessReceipts)}
                  </small>
                ) : (
                  "—"
                ),
            },
            { key: "uploadedBy", label: "By", render: (s) => s.uploadedBy + " · " + when(s.uploadedAt) },
          ]}
        />
      </Panel>
      {upload && (
        <Drawer
          title="Reconcile a statement"
          description="Paste the statement lines as reference,amount[,currency][,valueDate], one per line. Receipts are matched by the provider's reference."
          onClose={() => setUpload(null)}
        >
          <FormGrid busy={action.busy} error={action.error} onSubmit={send} submitLabel="Reconcile">
            <Field label="Provider" hint="As it appears on receipts here, e.g. OrangeMoney or MOCK">
              <input required value={upload.provider} onChange={(e) => setUpload({ ...upload, provider: e.target.value })} />
            </Field>
            <Field label="From">
              <input
                required
                type="date"
                value={upload.periodFrom}
                onChange={(e) => setUpload({ ...upload, periodFrom: e.target.value })}
              />
            </Field>
            <Field label="To">
              <input
                required
                type="date"
                value={upload.periodTo}
                onChange={(e) => setUpload({ ...upload, periodTo: e.target.value })}
              />
            </Field>
            <Field label="External batch id" hint="Optional. The same id for this provider is not staged again.">
              <input
                value={upload.externalBatchId || ""}
                maxLength={80}
                onChange={(e) => setUpload({ ...upload, externalBatchId: e.target.value })}
              />
            </Field>
            <Field label="Source" hint="Who sent the file, when an external batch id is set.">
              <input
                value={upload.source || ""}
                maxLength={80}
                onChange={(e) => setUpload({ ...upload, source: e.target.value })}
              />
            </Field>
            <Field label="Statement lines" full>
              <textarea
                required
                rows={8}
                className="textarea"
                placeholder={"reference,amount,currency,valueDate\nOM-1001,120.00," + CURRENCY + "," + today}
                value={upload.lines}
                onChange={(e) => setUpload({ ...upload, lines: e.target.value })}
              />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {resolving && (
        <Drawer
          title={"Resolve " + resolving.providerRef}
          description={(RECON_LABELS[resolving.status] || resolving.status) + ". Say what was done; this closes the exception."}
          onClose={() => setResolving(null)}
        >
          <FormGrid busy={action.busy} error={action.error} onSubmit={resolve} submitLabel="Resolve">
            <Field label="How it was resolved" full>
              <input
                required
                minLength={10}
                maxLength={500}
                value={resolving.resolution}
                onChange={(e) => setResolving({ ...resolving, resolution: e.target.value })}
              />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </>
  );
}

function Suspense({ session, notify, profile }) {
  const list = useResource(session, "/finance/suspense", []);
  const action = useAction(notify);
  const confirm = useConfirm();
  const [clearing, setClearing] = useState(null);
  const me = profile?.username;
  const ask = async () => {
    const done = await action.run(
      () =>
        request(session, `/finance/suspense/${clearing.id}/clearance`, {
          method: "POST",
          body: {
            action: clearing.action === "SPLIT" ? "ALLOCATE" : clearing.action,
            policyRef: clearing.action === "ALLOCATE" ? clearing.policyRef : null,
            // NS-SH04-003: split across policies or part-pay one; what is left stays unapplied in suspense.
            allocations:
              clearing.action === "SPLIT"
                ? clearing.lines.filter((l) => l.policyRef.trim()).map((l) => ({ policyRef: l.policyRef.trim(), amount: l.amount }))
                : undefined,
            // NS-SH04-005: a refund names where the money goes; the approver verifies it.
            payeeName: clearing.action === "REFUND" ? clearing.payeeName : undefined,
            payoutMethod: clearing.action === "REFUND" ? clearing.payoutMethod : undefined,
            accountRef: clearing.action === "REFUND" ? clearing.accountRef : undefined,
            reason: clearing.reason,
          },
        }),
      "Clearance sent for approval",
    );
    if (done) {
      setClearing(null);
      list.reload();
    }
  };
  const [verifying, setVerifying] = useState(null);
  const decide = async (r, verdict) => {
    if (verdict === "approve" && r.clearanceAction === "REFUND") {
      setVerifying({ id: r.id, providerRef: r.providerRef, requestedBy: r.requestedBy, reason: r.clearanceReason, verificationNote: "" });
      return;
    }
    const ok = await confirm({
      title: (verdict === "approve" ? "Approve" : "Reject") + " clearance of " + r.providerRef + "?",
      message: (
        <>
          {r.requestedBy} asked to{" "}
          {r.clearanceAction === "ALLOCATE"
            ? "allocate " + (splitLines(r) || "it to " + r.clearancePolicyRef)
            : "refund it"}
          :{" "}
          <em>{r.clearanceReason}</em>.
        </>
      ),
      confirmLabel: verdict === "approve" ? "Approve" : "Reject",
      tone: verdict === "approve" ? undefined : "danger",
    });
    if (!ok) return;
    const done = await action.run(
      () => request(session, `/finance/suspense/${r.id}/clearance/${verdict}`, { method: "POST" }),
      verdict === "approve" ? "Clearance approved" : "Clearance rejected",
    );
    if (done) list.reload();
  };
  const approveRefund = async () => {
    const done = await action.run(
      () =>
        request(session, `/finance/suspense/${verifying.id}/clearance/approve`, {
          method: "POST",
          body: { verificationNote: verifying.verificationNote || undefined },
        }),
      "Refund approved; payout instruction sent",
    );
    if (done) {
      setVerifying(null);
      list.reload();
    }
  };
  return (
    <>
      <Panel title="Suspense" subtitle="Receipts that could not be applied. Each clearance needs a reason and a second person.">
        <ErrorNote error={list.error || (!clearing && action.error)} />
        <DataTable
          rows={list.data}
          loading={list.loading}
          empty="Nothing in suspense"
          emptyDetail="A payment confirmation that does not match a policy or its premium lands here."
          searchPlaceholder="Search provider reference, policy…"
          columns={[
            { key: "providerRef", label: "Provider ref" },
            { key: "policyRef", label: "Quoted policy" },
            { key: "amount", label: "Amount", align: "right", render: (r) => pula(r.amount) },
            {
              key: "unapplied",
              label: "Unapplied",
              align: "right",
              render: (r) => (r.status === "SUSPENSE" ? pula(r.unapplied) : "—"),
            },
            { key: "detail", label: "Why / outcome" },
            {
              key: "status",
              label: "Status",
              render: (r) => <Badge>{r.clearanceAction && r.status === "SUSPENSE" ? "AWAITING APPROVAL" : r.status}</Badge>,
            },
            {
              key: "act",
              label: "",
              render: (r) =>
                r.status !== "SUSPENSE" ? (
                  r.clearedBy ? <small className="ws-hint">Approved by {r.clearedBy}</small> : null
                ) : !r.clearanceAction ? (
                  can(profile, "MANAGE_FINANCE") && (
                    <Button
                      variant="secondary"
                      onClick={() =>
                        setClearing({
                          id: r.id,
                          action: "REFUND",
                          policyRef: "",
                          reason: "",
                          unapplied: r.unapplied,
                          lines: [{ policyRef: "", amount: "" }],
                          payeeName: "",
                          payoutMethod: "Bank Account",
                          accountRef: "",
                        })
                      }
                    >
                      Request clearance
                    </Button>
                  )
                ) : r.requestedBy === me || !can(profile, "APPROVE_JOURNAL") ? (
                  <small className="ws-hint">Waiting for another approver</small>
                ) : (
                  <span className="ws-row-actions">
                    <Button variant="secondary" busy={action.busy} onClick={() => decide(r, "approve")}>
                      Approve
                    </Button>
                    <Button variant="secondary" onClick={() => decide(r, "reject")}>
                      Reject
                    </Button>
                  </span>
                ),
            },
          ]}
        />
      </Panel>
      {clearing && (
        <Drawer
          title="Clear a suspense receipt"
          description="Allocate it to the policy whose premium it pays, or refund it."
          onClose={() => setClearing(null)}
        >
          <FormGrid busy={action.busy} error={action.error} onSubmit={ask} submitLabel="Send for approval">
            <Field label="Action">
              <select value={clearing.action} onChange={(e) => setClearing({ ...clearing, action: e.target.value })}>
                <option value="REFUND">Refund to the payer</option>
                <option value="ALLOCATE">Allocate all of it to a policy</option>
                <option value="SPLIT">Split or part-pay (the rest stays unapplied)</option>
              </select>
            </Field>
            {clearing.action === "SPLIT" && (
              <Field
                label="Allocations"
                full
                hint={
                  "Unapplied " + CURRENCY + " " +
                  clearing.unapplied +
                  " · allocating " + CURRENCY + " " +
                  clearing.lines.reduce((sum, l) => sum + (Number(l.amount) || 0), 0).toFixed(2) +
                  ". A line below the policy's due amount part-pays its instalment."
                }
              >
                <div className="split-lines">
                  {clearing.lines.map((line, i) => (
                    <div key={i} className="split-line">
                      <input
                        required={i === 0}
                        placeholder="POL-…"
                        aria-label={"Policy " + (i + 1)}
                        value={line.policyRef}
                        onChange={(e) =>
                          setClearing({
                            ...clearing,
                            lines: clearing.lines.map((l, j) => (j === i ? { ...l, policyRef: e.target.value } : l)),
                          })
                        }
                      />
                      <input
                        required={Boolean(line.policyRef)}
                        type="number"
                        min="0.01"
                        step="0.01"
                        placeholder="Amount"
                        aria-label={"Amount " + (i + 1)}
                        value={line.amount}
                        onChange={(e) =>
                          setClearing({
                            ...clearing,
                            lines: clearing.lines.map((l, j) => (j === i ? { ...l, amount: e.target.value } : l)),
                          })
                        }
                      />
                    </div>
                  ))}
                  <Button
                    variant="secondary"
                    type="button"
                    onClick={() => setClearing({ ...clearing, lines: [...clearing.lines, { policyRef: "", amount: "" }] })}
                  >
                    Add a policy
                  </Button>
                </div>
              </Field>
            )}
            {clearing.action === "REFUND" && (
              <>
                <Field label="Payee">
                  <input required minLength={2} maxLength={150} value={clearing.payeeName} onChange={(e) => setClearing({ ...clearing, payeeName: e.target.value })} />
                </Field>
                <Field label="Payout method">
                  <select value={clearing.payoutMethod} onChange={(e) => setClearing({ ...clearing, payoutMethod: e.target.value })}>
                    <option>Bank Account</option>
                    <option>Mobile Wallet</option>
                  </select>
                </Field>
                <Field label="Account / wallet number" hint="The approver verifies it before the payout is sent">
                  <input required minLength={4} maxLength={60} value={clearing.accountRef} onChange={(e) => setClearing({ ...clearing, accountRef: e.target.value })} />
                </Field>
              </>
            )}
            {clearing.action === "ALLOCATE" && (
              <Field label="Policy">
                <input
                  required
                  value={clearing.policyRef}
                  placeholder="POL-…"
                  onChange={(e) => setClearing({ ...clearing, policyRef: e.target.value })}
                />
              </Field>
            )}
            <Field label="Reason" full>
              <input
                required
                minLength={10}
                value={clearing.reason}
                onChange={(e) => setClearing({ ...clearing, reason: e.target.value })}
              />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {verifying && (
        <Drawer title={"Approve refund of " + verifying.providerRef} description={verifying.requestedBy + " asked to refund it: " + verifying.reason} onClose={() => setVerifying(null)}>
          <FormGrid busy={action.busy} error={action.error} onSubmit={approveRefund} submitLabel="Approve and send payout">
            <Field label="How you verified the destination" full hint="Not needed when the account is the payment mandate on file for the policy">
              <input minLength={10} maxLength={250} value={verifying.verificationNote} onChange={(e) => setVerifying({ ...verifying, verificationNote: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </>
  );
}

// AT-SH10-01: a refund is raised with a reason and paid only when someone else approves it, whatever roles the maker
// holds. Approval settles it (RefundSettled).
const REFUND_SOURCES = {
  PREMIUM: "Premium",
  SUSPENSE: "Suspense receipt",
  CREDIT_EARLY_SETTLEMENT: "Credit life early settlement",
  GROUP_SETTLEMENT: "Group settlement",
  OTHER: "Other",
};

function Refunds({ session, notify, profile }) {
  const list = useResource(session, "/finance/refunds", []);
  const action = useAction(notify);
  const confirm = useConfirm();
  const [form, setForm] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const me = profile?.username;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const raise = async () => {
    const done = await action.run(
      () => request(session, "/finance/refunds", { method: "POST", body: form }),
      "Refund sent for approval",
    );
    if (done) {
      setForm(null);
      list.reload();
    }
  };
  const [approving, setApproving] = useState(null);
  const [destination, setDestination] = useState(null);
  const [confirming, setConfirming] = useState(null);
  const approve = async () => {
    const done = await action.run(
      () =>
        request(session, "/finance/refunds/" + approving.ref + "/approve", {
          method: "POST",
          body: { verificationNote: approving.verificationNote || undefined, note: approving.note || undefined },
        }),
      "Refund approved; payout instruction sent",
    );
    if (done) {
      setApproving(null);
      list.reload();
    }
  };
  const saveDestination = async () => {
    const done = await action.run(
      () => request(session, "/finance/refunds/" + destination.ref + "/destination", { method: "POST", body: destination }),
      "Destination recorded; someone else approves the refund",
    );
    if (done) {
      setDestination(null);
      list.reload();
    }
  };
  const confirmPayout = async () => {
    const done = await action.run(
      () => request(session, "/finance/refunds/" + confirming.ref + "/payout-confirmed", { method: "POST", body: { reference: confirming.reference } }),
      "Payout confirmed; refund settled",
    );
    if (done) {
      setConfirming(null);
      list.reload();
    }
  };
  const reject = async () => {
    const done = await action.run(
      () => request(session, "/finance/refunds/" + rejecting.ref + "/reject", { method: "POST", body: { note: rejecting.note } }),
      "Refund rejected",
    );
    if (done) {
      setRejecting(null);
      list.reload();
    }
  };
  return (
    <>
      <Panel
        title="Refunds"
        subtitle="Premium and settlement refunds. Each is raised with a reason and paid only when a different person approves it."
        action={
          can(profile, "MANAGE_FINANCE") && (
            <Button
              onClick={() =>
                setForm({ source: "PREMIUM", sourceRef: "", policyRef: "", payeeName: "", payoutMethod: "Bank Account", accountRef: "", amount: "", reason: "" })
              }
            >
              Raise refund
            </Button>
          )
        }
      >
        <ErrorNote error={list.error || (!form && !rejecting && action.error)} />
        <DataTable
          rows={list.data}
          loading={list.loading}
          rowKey={(r) => r.ref}
          empty="No refunds"
          searchPlaceholder="Search refund, policy, payee…"
          columns={[
            { key: "ref", label: "Refund" },
            { key: "source", label: "For", render: (r) => REFUND_SOURCES[r.source] || r.source },
            { key: "policyRef", label: "Policy", render: (r) => r.policyRef || "—" },
            { key: "payeeName", label: "Payee" },
            { key: "amount", label: "Amount", align: "right", render: (r) => pula(r.amount) },
            { key: "requestedBy", label: "Raised by" },
            { key: "status", label: "Status", render: (r) => <Badge>{r.status.replace("_", " ")}</Badge> },
            {
              key: "payoutRef",
              label: "Destination / payout",
              render: (r) =>
                r.payoutRef ? (
                  <small className="ws-hint">
                    {r.payoutRef} via {r.payoutProvider}
                    {r.payoutReference ? " · " + r.payoutReference : ""}
                    <br />
                    {r.destinationCheck}
                  </small>
                ) : (
                  <small className="ws-hint">{r.payoutMethod} {r.accountRef}</small>
                ),
            },
            {
              key: "act",
              label: "",
              render: (r) =>
                r.status === "PAYOUT_SENT" ? (
                  can(profile, "MANAGE_FINANCE") && (
                    <Button variant="secondary" onClick={() => setConfirming({ ref: r.ref, reference: "" })}>
                      Confirm payout
                    </Button>
                  )
                ) : r.status !== "PENDING_APPROVAL" ? (
                  <small className="ws-hint">
                    {r.decidedBy ? (r.status === "REJECTED" ? "Rejected by " : "Approved by ") + r.decidedBy : ""}
                    {r.decisionNote ? ": " + r.decisionNote : ""}
                  </small>
                ) : r.source === "SUSPENSE" ? (
                  <small className="ws-hint">Decided in the Suspense tab</small>
                ) : r.accountRef === "TO CONFIRM" ? (
                  can(profile, "MANAGE_FINANCE") && (
                    <Button variant="secondary" onClick={() => setDestination({ ref: r.ref, payeeName: r.payeeName, payoutMethod: "Bank Account", accountRef: "" })}>
                      Record destination
                    </Button>
                  )
                ) : r.requestedBy === me || r.destinationSetBy === me || !can(profile, "APPROVE_JOURNAL") ? (
                  <small className="ws-hint">Waiting for another approver</small>
                ) : (
                  <span className="ws-row-actions">
                    <Button variant="secondary" busy={action.busy} onClick={() => setApproving({ ref: r.ref, r, verificationNote: "", note: "" })}>
                      Approve
                    </Button>
                    <Button variant="secondary" onClick={() => setRejecting({ ref: r.ref, note: "" })}>
                      Reject
                    </Button>
                  </span>
                ),
            },
          ]}
        />
      </Panel>
      {form && (
        <Drawer title="Raise a refund" description="A second person approves it before it is paid." onClose={() => setForm(null)}>
          <FormGrid busy={action.busy} error={action.error} onSubmit={raise} submitLabel="Send for approval">
            <Field label="For">
              <select value={form.source} onChange={set("source")}>
                {Object.entries(REFUND_SOURCES).filter(([k]) => k !== "SUSPENSE").map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Source reference" hint="The loan, receipt or settlement it refunds">
              <input value={form.sourceRef} maxLength={60} onChange={set("sourceRef")} />
            </Field>
            <Field label="Policy">
              <input value={form.policyRef} maxLength={40} placeholder="POL-…" onChange={set("policyRef")} />
            </Field>
            <Field label={"Amount (" + CURRENCY + ")"}>
              <input type="number" min="0.01" step="0.01" required value={form.amount} onChange={set("amount")} />
            </Field>
            <Field label="Payee">
              <input required maxLength={150} value={form.payeeName} onChange={set("payeeName")} />
            </Field>
            <Field label="Payout method">
              <select value={form.payoutMethod} onChange={set("payoutMethod")}>
                <option>Bank Account</option>
                <option>Mobile Wallet</option>
              </select>
            </Field>
            <Field label="Account / wallet number">
              <input required maxLength={60} value={form.accountRef} onChange={set("accountRef")} />
            </Field>
            <Field label="Reason" full>
              <input required minLength={10} maxLength={500} value={form.reason} onChange={set("reason")} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {approving && (
        <Drawer
          title={"Approve refund " + approving.ref}
          description={"Pays " + pula(approving.r.amount) + " to " + approving.r.payeeName + " by " + approving.r.payoutMethod + " " + approving.r.accountRef + ", raised by " + approving.r.requestedBy + ": " + approving.r.reason}
          onClose={() => setApproving(null)}
        >
          <FormGrid busy={action.busy} error={action.error} onSubmit={approve} submitLabel="Approve and send payout">
            <Field label="How you verified the destination" full hint="Not needed when the account is the payment mandate on file for the policy">
              <input minLength={10} maxLength={250} value={approving.verificationNote} onChange={(e) => setApproving({ ...approving, verificationNote: e.target.value })} />
            </Field>
            <Field label="Note" full>
              <input maxLength={500} value={approving.note} onChange={(e) => setApproving({ ...approving, note: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {destination && (
        <Drawer title={"Destination for refund " + destination.ref} description="Where the refund is paid. Someone other than you approves it." onClose={() => setDestination(null)}>
          <FormGrid busy={action.busy} error={action.error} onSubmit={saveDestination} submitLabel="Record destination">
            <Field label="Payee">
              <input required maxLength={150} value={destination.payeeName} onChange={(e) => setDestination({ ...destination, payeeName: e.target.value })} />
            </Field>
            <Field label="Payout method">
              <select value={destination.payoutMethod} onChange={(e) => setDestination({ ...destination, payoutMethod: e.target.value })}>
                <option>Bank Account</option>
                <option>Mobile Wallet</option>
              </select>
            </Field>
            <Field label="Account / wallet number">
              <input required minLength={4} maxLength={60} value={destination.accountRef} onChange={(e) => setDestination({ ...destination, accountRef: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {confirming && (
        <Drawer title={"Confirm payout of " + confirming.ref} description="Record the bank's payment reference once the payout has been made." onClose={() => setConfirming(null)}>
          <FormGrid busy={action.busy} error={action.error} onSubmit={confirmPayout} submitLabel="Confirm payout">
            <Field label="Bank reference">
              <input required maxLength={60} value={confirming.reference} onChange={(e) => setConfirming({ ...confirming, reference: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {rejecting && (
        <Drawer title={"Reject refund " + rejecting.ref} description="The person who raised it sees why." onClose={() => setRejecting(null)}>
          <FormGrid busy={action.busy} error={action.error} onSubmit={reject} submitLabel="Reject refund">
            <Field label="Why" full>
              <input required maxLength={500} value={rejecting.note} onChange={(e) => setRejecting({ ...rejecting, note: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </>
  );
}

// SH04 collection run and instalment adjustments. The run goes to the background (spec §10) and is followed through
// GET /operations/{id}; an adjustment is a signed correction with a reason, made on the version on screen.
function Billing({ session, notify, profile }) {
  const action = useAction(notify);
  const [operation, setOperation] = useState(null);
  const [policyRef, setPolicyRef] = useState("");
  const [account, setAccount] = useState(null);
  const [adjusting, setAdjusting] = useState(null);
  const [reversing, setReversing] = useState(null);
  const [reversalVersion, setReversalVersion] = useState(0);
  const [moving, setMoving] = useState(null);
  const [reallocationVersion, setReallocationVersion] = useState(0);
  const manage = can(profile, "MANAGE_FINANCE");
  const applied = (account?.instalments || []).flatMap((i) =>
    i.allocations.filter((a) => !a.reversalRef).map((a) => ({ ...a, instalmentRef: i.ref, period: i.periodStart + " – " + i.periodEnd })),
  );
  const targetsFor = (a) =>
    (account?.instalments || []).filter((i) => i.ref !== a.instalmentRef && i.status !== "WAIVED" && Number(i.outstanding) >= Number(a.amount));
  const requestMove = async () => {
    const done = await action.run(
      () =>
        request(session, "/collections/allocations/" + encodeURIComponent(moving.ref) + "/reallocate", {
          method: "POST",
          body: { toInstalment: moving.toInstalment, reason: moving.reason },
        }),
      "Re-allocation sent for approval by a second person",
    );
    if (done) {
      setMoving(null);
      setReallocationVersion((v) => v + 1);
    }
  };
  const requestReversal = async () => {
    const done = await action.run(
      () =>
        request(session, "/collections/receipts/" + encodeURIComponent(reversing.receiptRef) + "/reverse", {
          method: "POST",
          body: { kind: reversing.kind, reason: reversing.reason },
        }),
      "Reversal sent for approval by a second person",
    );
    if (done) {
      setReversing(null);
      setReversalVersion((v) => v + 1);
    }
  };
  const follow = async (id) => {
    for (let i = 0; i < 120; i++) {
      const r = await request(session, "/operations/" + encodeURIComponent(id));
      setOperation(r.data);
      if (r.data.status === "SUCCEEDED" || r.data.status === "FAILED") return r.data;
      await new Promise((done) => setTimeout(done, 1000));
    }
    return null;
  };
  const run = async () => {
    const started = await action.run(() => request(session, "/collections/billing-run?async=true", { method: "POST" }));
    if (!started) return;
    setOperation(started.data);
    try {
      const done = await follow(started.data.id);
      if (done?.status === "SUCCEEDED") notify("Billing run finished: " + (done.result?.issued ?? 0) + " instalment(s) issued", "success");
      if (done?.status === "FAILED") notify(done.error, "error");
    } catch (error) {
      notify(error.message, "error");
    }
  };
  const load = async (ref) => {
    const done = await action.run(() => request(session, "/collections/policies/" + encodeURIComponent(ref.trim())));
    if (done) setAccount(done.data);
  };
  const adjust = async () => {
    const done = await action.run(
      () =>
        request(session, "/collections/instalments/" + encodeURIComponent(adjusting.ref) + "/adjustments", {
          method: "POST",
          version: adjusting.version,
          body: { amount: adjusting.amount, reason: adjusting.reason },
        }),
      "Adjustment recorded",
    );
    if (done) {
      setAdjusting(null);
      setAccount(done.data);
    }
  };
  return (
    <>
      <Panel
        title="Collection run"
        subtitle="Issues the instalment of every in-force policy whose premium falls due within the lead time. It also runs every morning; running it again issues nothing twice."
        action={
          manage && (
            <Button icon={RefreshCw} busy={action.busy || operation?.status === "PROCESSING" || operation?.status === "ACCEPTED"} onClick={run}>
              Run billing now
            </Button>
          )
        }
      >
        {operation ? (
          <div className="ws-kv">
            <div>
              <small>Operation</small>
              <strong>{operation.id}</strong>
            </div>
            <div>
              <small>Status</small>
              <strong>
                <Badge>{operation.status}</Badge>
              </strong>
            </div>
            <div>
              <small>Last update</small>
              <strong>{when(operation.updatedAt)}</strong>
            </div>
            {operation.status === "SUCCEEDED" && (
              <div>
                <small>Issued</small>
                <strong>
                  {operation.result?.issued ?? 0}
                  {operation.result?.instalments?.length ? " · " + operation.result.instalments.join(", ") : ""}
                </strong>
              </div>
            )}
            {operation.status === "FAILED" && (
              <div>
                <small>Error</small>
                <strong>{operation.error}</strong>
              </div>
            )}
          </div>
        ) : (
          <p className="ws-hint">No run started from this screen yet.</p>
        )}
      </Panel>
      <Panel title="Instalments and adjustments" subtitle="Open a policy's billing account to correct an instalment with a signed adjustment and a reason.">
        <FormGrid submitLabel="Open account" busy={action.busy} error={!adjusting && action.error} onSubmit={() => load(policyRef)}>
          <Field label="Policy">
            <input required value={policyRef} placeholder="POL-…" onChange={(e) => setPolicyRef(e.target.value)} />
          </Field>
        </FormGrid>
        {account && <MandatePanel session={session} notify={notify} profile={profile} account={account} onChange={() => load(account.policyRef)} />}
        {account && (
          <DataTable
            rows={account.instalments}
            rowKey={(r) => r.ref}
            searchFrom={99}
            empty="No instalments issued"
            columns={[
              { key: "ref", label: "Instalment" },
              { key: "periodStart", label: "Period", render: (r) => r.periodStart + " – " + r.periodEnd },
              { key: "dueDate", label: "Due" },
              { key: "billed", label: "Billed", align: "right", render: (r) => pula(r.billed) },
              { key: "adjustments", label: "Adjustments", align: "right", render: (r) => pula(r.adjustments) },
              { key: "allocated", label: "Paid", align: "right", render: (r) => pula(r.allocated) },
              { key: "outstanding", label: "Outstanding", align: "right", render: (r) => pula(r.outstanding) },
              { key: "status", label: "Status", render: (r) => <Badge>{r.status}</Badge> },
              {
                key: "act",
                label: "",
                render: (r) =>
                  manage && (
                    <Button variant="secondary" onClick={() => setAdjusting({ ref: r.ref, version: r.version, amount: "", reason: "" })}>
                      Adjust
                    </Button>
                  ),
              },
            ]}
          />
        )}
      </Panel>
      {account?.schedule?.length > 0 && (
        <Panel title={"Due schedule ahead · " + account.policyRef} subtitle="Projected from the contract frequency; a debit order falls due on its debit day, moved to the next working day of the business calendar.">
          <DataTable
            rows={account.schedule}
            rowKey={(r) => r.periodStart}
            searchFrom={99}
            empty="Nothing projected"
            columns={[
              { key: "periodStart", label: "Period", render: (r) => r.periodStart + " – " + r.periodEnd },
              { key: "dueDate", label: "Due" },
              { key: "amount", label: "Premium", align: "right", render: (r) => pula(r.amount) },
              { key: "currency", label: "Currency" },
            ]}
          />
        </Panel>
      )}
      {account && (
        <Panel title={"Receipts on " + account.policyRef} subtitle="A receipt the bank returned, reversed or charged back is reversed only when a second person approves.">
          <DataTable
            rows={account.receipts}
            rowKey={(r) => r.receiptRef}
            searchFrom={99}
            empty="No receipts"
            columns={[
              { key: "receiptRef", label: "Receipt" },
              { key: "periodStart", label: "Period", render: (r) => r.periodStart + " – " + r.periodEnd },
              { key: "amount", label: "Amount", align: "right", render: (r) => pula(r.amount) },
              { key: "method", label: "Method" },
              { key: "status", label: "Status", render: (r) => <Badge>{r.reversalKind ? r.reversalKind : r.status}</Badge> },
              {
                key: "act",
                label: "",
                render: (r) =>
                  manage && r.status === "SUCCESSFUL" ? (
                    <Button variant="secondary" onClick={() => setReversing({ receiptRef: r.receiptRef, kind: "RETURNED", reason: "" })}>
                      Request reversal
                    </Button>
                  ) : (
                    r.reversalReason && <small className="ws-hint">{r.reversalReason}</small>
                  ),
              },
            ]}
          />
        </Panel>
      )}
      {account && (
        <Panel title={"Applied money on " + account.policyRef} subtitle="Money applied to the wrong period is moved to another instalment of this policy only when a second person approves. The original allocation is kept, marked as moved.">
          <DataTable
            rows={applied}
            rowKey={(r) => r.ref}
            searchFrom={99}
            empty="Nothing applied yet"
            columns={[
              { key: "ref", label: "Allocation" },
              { key: "instalmentRef", label: "Instalment" },
              { key: "period", label: "Period" },
              { key: "sourceRef", label: "From", render: (r) => r.sourceRef + (r.sourceType === "SUSPENSE" ? " (suspense)" : "") },
              { key: "amount", label: "Amount", align: "right", render: (r) => pula(r.amount) },
              { key: "allocatedBy", label: "By" },
              {
                key: "act",
                label: "",
                render: (r) =>
                  manage &&
                  (targetsFor(r).length ? (
                    <Button variant="secondary" onClick={() => setMoving({ ...r, toInstalment: targetsFor(r)[0].ref, reason: "" })}>
                      Move
                    </Button>
                  ) : (
                    <small className="ws-hint">No other instalment owes this much</small>
                  )),
              },
            ]}
          />
        </Panel>
      )}
      <ReversalRequests session={session} notify={notify} profile={profile} version={reversalVersion} />
      <ReallocationRequests
        session={session}
        notify={notify}
        profile={profile}
        version={reallocationVersion}
        onDecided={() => account && load(account.policyRef)}
      />
      {moving && (
        <Drawer
          title={"Move " + moving.ref}
          description={CURRENCY + " " + Number(moving.amount).toFixed(2) + " from " + moving.instalmentRef + ". Nothing changes until a different person approves."}
          onClose={() => setMoving(null)}
        >
          <FormGrid busy={action.busy} error={action.error} onSubmit={requestMove} submitLabel="Send for approval">
            <Field label="To instalment">
              <select value={moving.toInstalment} onChange={(e) => setMoving({ ...moving, toInstalment: e.target.value })}>
                {targetsFor(moving).map((i) => (
                  <option key={i.ref} value={i.ref}>
                    {i.ref + " · " + i.periodStart + " – " + i.periodEnd + " · owes " + pula(i.outstanding)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Reason" full>
              <input required minLength={10} maxLength={500} value={moving.reason} onChange={(e) => setMoving({ ...moving, reason: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {reversing && (
        <Drawer title={"Reverse receipt " + reversing.receiptRef} description="Nothing changes until a different person approves the reversal." onClose={() => setReversing(null)}>
          <FormGrid busy={action.busy} error={action.error} onSubmit={requestReversal} submitLabel="Send for approval">
            <Field label="Kind">
              <select value={reversing.kind} onChange={(e) => setReversing({ ...reversing, kind: e.target.value })}>
                <option value="RETURNED">Returned unpaid</option>
                <option value="REVERSED">Reversed</option>
                <option value="CHARGEBACK">Chargeback</option>
              </select>
            </Field>
            <Field label="Bank's reason" full>
              <input required minLength={10} maxLength={500} value={reversing.reason} onChange={(e) => setReversing({ ...reversing, reason: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {adjusting && (
        <Drawer title={"Adjust " + adjusting.ref} description="A negative amount reduces what is owed; the billed amount itself never changes." onClose={() => setAdjusting(null)}>
          <FormGrid busy={action.busy} error={action.error} onSubmit={adjust} submitLabel="Record adjustment">
            <Field label={"Amount (" + CURRENCY + ", signed)"}>
              <input type="number" step="0.01" required value={adjusting.amount} onChange={(e) => setAdjusting({ ...adjusting, amount: e.target.value })} />
            </Field>
            <Field label="Reason" full>
              <input required minLength={10} maxLength={500} value={adjusting.reason} onChange={(e) => setAdjusting({ ...adjusting, reason: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </>
  );
}

// NS-SH04-002 payment mandate on a policy's billing account: the debit order or wallet a collection run pulls from.
const CHANNEL_LABELS = { DEBIT_ORDER: "Debit order", MOBILE_WALLET: "Mobile wallet" };

function MandatePanel({ session, notify, profile, account, onChange }) {
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const manage = can(profile, "MANAGE_FINANCE");
  const m = account.mandate;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const save = async () => {
    const done = await action.run(
      () => request(session, "/collections/mandates", { method: "POST", body: { ...form, policyRef: account.policyRef } }),
      "Mandate saved",
    );
    if (done) {
      setForm(null);
      onChange();
    }
  };
  const cancel = async () => {
    const done = await action.run(
      () => request(session, "/collections/mandates/" + m.ref + "/cancel", { method: "POST", body: { reason: cancelling } }),
      "Mandate cancelled",
    );
    if (done) {
      setCancelling(null);
      onChange();
    }
  };
  return (
    <div style={{ margin: "12px 0", display: "grid", gap: 8 }}>
      <div className="ws-kv">
        <div>
          <small>Payment mandate</small>
          <strong>{m ? CHANNEL_LABELS[m.channel] + " · " + m.institution + " " + m.accountMasked : "None — paid by checkout or receipt"}</strong>
        </div>
        {m?.debitDay && (
          <div>
            <small>Debit day</small>
            <strong>{m.debitDay}</strong>
          </div>
        )}
        {m && (
          <div>
            <small>Source</small>
            <strong>{m.source === "APPLICATION" ? "From the application" : "Recorded by " + m.createdBy}</strong>
          </div>
        )}
        {account.unresolvedPayments?.length > 0 && (
          <div>
            <small>Unresolved payments</small>
            <strong>{account.unresolvedPayments.join("; ")}</strong>
          </div>
        )}
      </div>
      {manage && (
        <span className="ws-row-actions">
          <Button variant="secondary" onClick={() => setForm({ channel: "DEBIT_ORDER", institution: "", accountNumber: "", accountHolder: "", debitDay: "" })}>
            {m ? "Replace mandate" : "Add mandate"}
          </Button>
          {m && (
            <Button variant="secondary" onClick={() => setCancelling("")}>
              Cancel mandate
            </Button>
          )}
        </span>
      )}
      {form && (
        <Drawer title={"Payment mandate for " + account.policyRef} description="Collection runs pull the premium from this account or wallet. It replaces any mandate on file." onClose={() => setForm(null)}>
          <FormGrid busy={action.busy} error={action.error} onSubmit={save} submitLabel="Save mandate">
            <Field label="Channel">
              <select value={form.channel} onChange={set("channel")}>
                <option value="DEBIT_ORDER">Debit order</option>
                <option value="MOBILE_WALLET">Mobile wallet</option>
              </select>
            </Field>
            <Field label={form.channel === "DEBIT_ORDER" ? "Bank" : "Wallet"}>
              {form.channel === "DEBIT_ORDER" ? (
                <input required minLength={2} maxLength={60} value={form.institution} onChange={set("institution")} />
              ) : (
                <select required value={form.institution} onChange={set("institution")}>
                  <option value="">Choose…</option>
                  <option>Orange Money</option>
                  <option>MyZaka</option>
                </select>
              )}
            </Field>
            <Field label={form.channel === "DEBIT_ORDER" ? "Account number" : "Wallet number"} hint="Demo simulator: ending in 99 is unpaid, 98 stays pending">
              <input required minLength={4} maxLength={30} value={form.accountNumber} onChange={set("accountNumber")} />
            </Field>
            <Field label="Account holder">
              <input maxLength={150} value={form.accountHolder} onChange={set("accountHolder")} />
            </Field>
            {form.channel === "DEBIT_ORDER" && (
              <Field label="Debit day (1–28)">
                <input type="number" min="1" max="28" required value={form.debitDay} onChange={set("debitDay")} />
              </Field>
            )}
          </FormGrid>
        </Drawer>
      )}
      {cancelling !== null && (
        <Drawer title={"Cancel mandate " + m.ref} description="No further collections are raised on it; the record is kept." onClose={() => setCancelling(null)}>
          <FormGrid busy={action.busy} error={action.error} onSubmit={cancel} submitLabel="Cancel mandate">
            <Field label="Reason" full>
              <input required minLength={10} maxLength={500} value={cancelling} onChange={(e) => setCancelling(e.target.value)} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </div>
  );
}

// NS-SH04-002 debit-order and mobile-money collection runs: prepared by Finance, approved by another person, sent to
// the (simulated) bank, whose response collects, fails or holds each instruction. Submission is not settlement.
const OUTCOME_CHOICES = [
  ["", "Bank decides (demo rule)"],
  ["CONFIRMED", "Collected"],
  ["FAILED", "Unpaid"],
  ["PENDING", "No answer yet"],
];

function DebitOrders({ session, notify, profile }) {
  const list = useResource(session, "/collections/batches", []);
  const action = useAction(notify);
  const [date, setDate] = useState(todayIso());
  const [open, setOpen] = useState(null);
  const [notes, setNotes] = useState([]);
  const [outcomes, setOutcomes] = useState({});
  const [returning, setReturning] = useState(null);
  const manage = can(profile, "MANAGE_FINANCE");
  const me = profile?.username;
  const show = (batch) => {
    // An error from the list (e.g. "Nothing is due for collection") is not about the run being opened.
    action.setError("");
    setOpen(batch);
    setOutcomes({});
  };
  const prepare = async () => {
    const done = await action.run(
      () => request(session, "/collections/batches", { method: "POST", body: { collectionDate: date } }),
      "Collection run prepared; a second person must approve it",
    );
    if (done) {
      setNotes(done.data.notes || []);
      show(done.data);
      list.reload();
    }
  };
  const step = async (path, body, message) => {
    const done = await action.run(() => request(session, "/collections/batches/" + open.ref + path, { method: "POST", body: body || {} }), message);
    if (done) {
      show(done.data);
      list.reload();
    }
  };
  const respond = () =>
    step(
      "/bank-response",
      { outcomes: Object.entries(outcomes).filter(([, o]) => o).map(([instructionRef, outcome]) => ({ instructionRef, outcome })) },
      "Bank response read",
    );
  const bankReturn = async () => {
    const done = await action.run(
      () =>
        request(session, "/collections/instructions/" + returning.ref + "/bank-return", {
          method: "POST",
          body: { kind: returning.kind, reason: returning.reason },
        }),
      "Return recorded; the receipt is reversed",
    );
    if (done) {
      setReturning(null);
      const r = await request(session, "/collections/batches/" + open.ref);
      show(r.data);
      list.reload();
    }
  };
  return (
    <>
      <Panel
        title="Debit-order and mobile-money runs"
        subtitle="One instruction per due instalment of an active policy with a mandate. Nothing is sent until a second person approves; only the bank's response collects money. The bank here is a SIMULATOR."
        action={
          manage && (
            <span className="ws-row-actions">
              <input type="date" aria-label="Collection date" value={date} onChange={(e) => setDate(e.target.value)} />
              <Button busy={action.busy} onClick={prepare}>
                Prepare run
              </Button>
            </span>
          )
        }
      >
        <ErrorNote error={list.error || (!open && action.error)} />
        <DataTable
          rows={list.data}
          loading={list.loading}
          rowKey={(r) => r.ref}
          empty="No collection runs yet"
          emptyDetail="Run billing, record a mandate on a policy's billing account, then prepare a run."
          onRowClick={(r) => request(session, "/collections/batches/" + r.ref).then((res) => show(res.data))}
          columns={[
            { key: "ref", label: "Run" },
            { key: "collectionDate", label: "Collect on" },
            { key: "status", label: "Status", render: (r) => <Badge>{r.status}</Badge> },
            { key: "instructionCount", label: "Instructions", align: "right" },
            { key: "totalAmount", label: "Control total", align: "right", render: (r) => pula(r.totalAmount) },
            { key: "preparedBy", label: "Prepared by" },
            { key: "approvedBy", label: "Approved by", render: (r) => r.approvedBy || "—" },
            {
              key: "byStatus",
              label: "Outcome",
              render: (r) =>
                Object.entries(r.byStatus || {})
                  .map(([k, v]) => v + " " + k.toLowerCase())
                  .join(", "),
            },
          ]}
        />
      </Panel>
      {open && (
        <Drawer size="lg" title={"Collection run " + open.ref} description={"Collect on " + open.collectionDate + " via " + open.provider + " (simulated bank)"} onClose={() => setOpen(null)}>
          <div className="ws-kv">
            <div>
              <small>Status</small>
              <strong>
                <Badge>{open.status}</Badge>
              </strong>
            </div>
            <div>
              <small>Control total</small>
              <strong>
                {open.instructionCount} · {pula(open.totalAmount)}
              </strong>
            </div>
            <div>
              <small>Prepared</small>
              <strong>
                {open.preparedBy} · {when(open.preparedAt)}
              </strong>
            </div>
            <div>
              <small>Approved</small>
              <strong>{open.approvedBy ? open.approvedBy + " · " + when(open.approvedAt) : "Waiting for a second person"}</strong>
            </div>
            {open.fileRef && (
              <div>
                <small>Bank file</small>
                <strong>{open.fileRef}</strong>
              </div>
            )}
            {open.note && (
              <div>
                <small>Note</small>
                <strong>{open.note}</strong>
              </div>
            )}
          </div>
          {notes.length > 0 && open.status === "PREPARED" && <p className="ws-hint">Left out: {notes.join("; ")}</p>}
          <ErrorNote error={!returning && action.error} />
          <span className="ws-row-actions">
            {open.status === "PREPARED" &&
              (can(profile, "APPROVE_JOURNAL") && open.preparedBy !== me ? (
                <Button busy={action.busy} onClick={() => step("/approve", null, "Run approved")}>
                  Approve run
                </Button>
              ) : (
                <small className="ws-hint">Waiting for another approver</small>
              ))}
            {open.status === "APPROVED" && manage && (
              <Button busy={action.busy} onClick={() => step("/submit", null, "Sent to the bank (simulated)")}>
                Send to bank
              </Button>
            )}
            {["PREPARED", "APPROVED"].includes(open.status) && manage && (
              <Button variant="secondary" busy={action.busy} onClick={() => step("/cancel", { reason: "Cancelled before submission from the workspace" }, "Run cancelled")}>
                Cancel run
              </Button>
            )}
            {open.status === "SUBMITTED" && manage && (
              <Button busy={action.busy} onClick={respond}>
                Read bank response (simulated)
              </Button>
            )}
          </span>
          <DataTable
            rows={open.instructions}
            rowKey={(r) => r.ref}
            searchFrom={8}
            empty="No instructions"
            columns={[
              // Instruction, policy and instalment share a column so the run fits its drawer.
              {
                key: "ref",
                label: "Instruction · policy",
                render: (r) => (
                  <>
                    {r.ref}
                    <br />
                    <small>{r.policyRef + " · " + r.instalmentRef}</small>
                  </>
                ),
              },
              { key: "institution", label: "From", render: (r) => CHANNEL_LABELS[r.channel] + " · " + r.institution + " " + r.accountMasked },
              { key: "amount", label: "Amount", align: "right", render: (r) => pula(r.amount) },
              { key: "status", label: "Status", render: (r) => <Badge>{r.status}</Badge> },
              {
                key: "resultText",
                label: "Bank says · receipt",
                render: (r) => (
                  <>
                    {r.resultText || r.providerReference || "—"}
                    {r.receiptRef && (
                      <>
                        <br />
                        <small>{r.receiptRef}</small>
                      </>
                    )}
                  </>
                ),
              },
              {
                key: "act",
                label: "",
                render: (r) =>
                  open.status === "SUBMITTED" && ["SUBMITTED", "PENDING"].includes(r.status) && manage ? (
                    <select aria-label={"Simulated outcome for " + r.ref} value={outcomes[r.ref] || ""} onChange={(e) => setOutcomes({ ...outcomes, [r.ref]: e.target.value })}>
                      {OUTCOME_CHOICES.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  ) : r.status === "CONFIRMED" && r.receiptRef && manage ? (
                    <Button variant="secondary" onClick={() => setReturning({ ref: r.ref, kind: "RETURNED", reason: "" })}>
                      Simulate bank return
                    </Button>
                  ) : null,
              },
            ]}
          />
        </Drawer>
      )}
      {returning && (
        <Drawer title={"Bank return of " + returning.ref} description="Simulated: the payer's bank takes the collected premium back. The receipt is reversed, the instalment reopens and the cover is reviewed." onClose={() => setReturning(null)}>
          <FormGrid busy={action.busy} error={action.error} onSubmit={bankReturn} submitLabel="Record return">
            <Field label="Kind">
              <select value={returning.kind} onChange={(e) => setReturning({ ...returning, kind: e.target.value })}>
                <option value="RETURNED">Returned unpaid</option>
                <option value="REVERSED">Reversed (disputed)</option>
              </select>
            </Field>
            <Field label="Bank's reason" full>
              <input required minLength={10} maxLength={400} value={returning.reason} onChange={(e) => setReturning({ ...returning, reason: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </>
  );
}

// SH04 re-allocations: money moved between instalments of one policy, asked for by one person, approved by another.
function ReallocationRequests({ session, notify, profile, version, onDecided }) {
  const list = useResource(session, "/collections/reallocation-requests?v=" + version, []);
  const action = useAction(notify);
  const [rejecting, setRejecting] = useState(null);
  const me = profile?.username;
  const decided = () => {
    list.reload();
    onDecided?.();
  };
  const approve = async (r) => {
    const done = await action.run(
      () => request(session, "/collections/reallocation-requests/" + r.ref + "/approve", { method: "POST", body: {} }),
      "Re-allocation approved: the money is on " + r.toInstalmentRef,
    );
    if (done) decided();
  };
  const reject = async () => {
    const done = await action.run(
      () => request(session, "/collections/reallocation-requests/" + rejecting.ref + "/reject", { method: "POST", body: { note: rejecting.note } }),
      "Re-allocation rejected",
    );
    if (done) {
      setRejecting(null);
      decided();
    }
  };
  return (
    <Panel title="Receipt re-allocations" subtitle="Approving moves the money and reviews the policy's paid-to date and cover when an earlier period is left unpaid.">
      <ErrorNote error={list.error || (!rejecting && action.error)} />
      <DataTable
        rows={list.data}
        loading={list.loading}
        rowKey={(r) => r.ref}
        empty="No re-allocation requests"
        columns={[
          { key: "ref", label: "Request" },
          { key: "policyRef", label: "Policy" },
          { key: "sourceRef", label: "Receipt" },
          { key: "move", label: "Move", render: (r) => r.fromInstalmentRef + " → " + r.toInstalmentRef },
          { key: "amount", label: "Amount", align: "right", render: (r) => pula(r.amount) },
          { key: "reason", label: "Reason" },
          { key: "requestedBy", label: "Requested by" },
          { key: "status", label: "Status", render: (r) => <Badge>{r.status.replace("_", " ")}</Badge> },
          {
            key: "act",
            label: "",
            render: (r) =>
              r.status !== "PENDING_APPROVAL" ? (
                <small className="ws-hint">
                  {r.decidedBy ? (r.status === "APPROVED" ? "Approved by " : "Rejected by ") + r.decidedBy : ""}
                  {r.newAllocationRef ? " · " + r.newAllocationRef : ""}
                  {r.decisionNote ? ": " + r.decisionNote : ""}
                </small>
              ) : r.requestedBy === me || !can(profile, "APPROVE_JOURNAL") ? (
                <small className="ws-hint">Waiting for another approver</small>
              ) : (
                <span className="ws-row-actions">
                  <Button variant="secondary" busy={action.busy} onClick={() => approve(r)}>
                    Approve
                  </Button>
                  <Button variant="secondary" onClick={() => setRejecting({ ref: r.ref, note: "" })}>
                    Reject
                  </Button>
                </span>
              ),
          },
        ]}
      />
      {rejecting && (
        <Drawer title={"Reject re-allocation " + rejecting.ref} description="The money stays where it is." onClose={() => setRejecting(null)}>
          <FormGrid busy={action.busy} error={action.error} onSubmit={reject} submitLabel="Reject re-allocation">
            <Field label="Why" full>
              <input required minLength={5} maxLength={500} value={rejecting.note} onChange={(e) => setRejecting({ ...rejecting, note: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </Panel>
  );
}

const LEDGER_FILTERS = [
  ["OPEN", "Still owed"],
  ["", "All"],
  ["DUE", "Due"],
  ["PART_PAID", "Part paid"],
  ["PAID", "Paid"],
  ["WAIVED", "Waived"],
];

/** SH04 Collections page: the instalment ledger across the book, worked out from allocations and adjustments. */
export function InstalmentLedger({ session }) {
  const [status, setStatus] = useState("OPEN");
  const [policy, setPolicy] = useState("");
  const [applied, setApplied] = useState("");
  const query = new URLSearchParams({ limit: "500" });
  if (status) query.set("status", status);
  if (applied) query.set("policyRef", applied);
  const list = useResource(session, "/collections/instalments?" + query, []);
  const rows = list.data || [];
  const owed = rows.reduce((sum, r) => sum + Math.max(0, Number(r.outstanding || 0)), 0);
  const overdue = rows.filter((r) => r.overdue);
  return (
    <>
      <div className="stat-grid three">
        <Stat label="Instalments shown" value={String(rows.length)} loading={list.loading} />
        <Stat label="Outstanding" value={pula(owed)} tone="amber" loading={list.loading} />
        <Stat
          label="Overdue"
          value={pula(overdue.reduce((sum, r) => sum + Number(r.outstanding || 0), 0))}
          note={overdue.length + " instalments past their due date"}
          tone="red"
          loading={list.loading}
        />
      </div>
      <Panel title="Instalment ledger" subtitle="Every billed period with what was applied, adjusted and is still owed. Open a policy's billing account under Finance → Billing to adjust, reverse or move money.">
        <FormGrid submitLabel="Filter" onSubmit={() => setApplied(policy.trim())}>
          <Field label="Show">
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              {LEDGER_FILTERS.map(([value, label]) => (
                <option key={value || "all"} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Policy">
            <input value={policy} placeholder="All policies" onChange={(e) => setPolicy(e.target.value)} />
          </Field>
        </FormGrid>
        <ErrorNote error={list.error} />
        <DataTable
          rows={rows}
          loading={list.loading}
          rowKey={(r) => r.ref}
          empty="No instalments match"
          columns={[
            { key: "ref", label: "Instalment" },
            { key: "policyRef", label: "Policy" },
            { key: "periodStart", label: "Period", render: (r) => r.periodStart + " – " + r.periodEnd },
            { key: "dueDate", label: "Due", render: (r) => (r.overdue ? <strong>{r.dueDate} · overdue</strong> : r.dueDate) },
            { key: "billed", label: "Billed", align: "right", render: (r) => pula(r.billed) },
            { key: "adjustments", label: "Adjustments", align: "right", render: (r) => pula(r.adjustments) },
            { key: "allocated", label: "Paid", align: "right", render: (r) => pula(r.allocated) },
            { key: "outstanding", label: "Outstanding", align: "right", render: (r) => pula(r.outstanding) },
            { key: "status", label: "Status", render: (r) => <Badge>{r.status.replace("_", " ")}</Badge> },
          ]}
        />
      </Panel>
    </>
  );
}

// NS-SH04-005 receipt reversals asked for by Finance and carried out only when a different person approves.
function ReversalRequests({ session, notify, profile, version }) {
  const list = useResource(session, "/collections/reversal-requests?v=" + version, []);
  const action = useAction(notify);
  const [rejecting, setRejecting] = useState(null);
  const me = profile?.username;
  const approve = async (r) => {
    const done = await action.run(
      () => request(session, "/collections/reversal-requests/" + r.ref + "/approve", { method: "POST", body: {} }),
      "Reversal approved: the receipt is reversed and the cover reviewed",
    );
    if (done) list.reload();
  };
  const reject = async () => {
    const done = await action.run(
      () => request(session, "/collections/reversal-requests/" + rejecting.ref + "/reject", { method: "POST", body: { note: rejecting.note } }),
      "Reversal rejected",
    );
    if (done) {
      setRejecting(null);
      list.reload();
    }
  };
  return (
    <Panel title="Receipt reversals" subtitle="Requested by one person with the bank's reason; approved by another, which reverses the receipt, reopens the instalment and reviews the cover.">
      <ErrorNote error={list.error || (!rejecting && action.error)} />
      <DataTable
        rows={list.data}
        loading={list.loading}
        rowKey={(r) => r.ref}
        empty="No reversal requests"
        columns={[
          { key: "ref", label: "Request" },
          { key: "receiptRef", label: "Receipt" },
          { key: "policyRef", label: "Policy" },
          { key: "kind", label: "Kind" },
          { key: "amount", label: "Amount", align: "right", render: (r) => pula(r.amount) },
          { key: "reason", label: "Reason" },
          { key: "requestedBy", label: "Requested by" },
          { key: "status", label: "Status", render: (r) => <Badge>{r.status.replace("_", " ")}</Badge> },
          {
            key: "act",
            label: "",
            render: (r) =>
              r.status !== "PENDING_APPROVAL" ? (
                <small className="ws-hint">
                  {r.decidedBy ? (r.status === "APPROVED" ? "Approved by " : "Rejected by ") + r.decidedBy : ""}
                  {r.reversalRef ? " · " + r.reversalRef : ""}
                  {r.decisionNote ? ": " + r.decisionNote : ""}
                </small>
              ) : r.requestedBy === me || !can(profile, "APPROVE_JOURNAL") ? (
                <small className="ws-hint">Waiting for another approver</small>
              ) : (
                <span className="ws-row-actions">
                  <Button variant="secondary" busy={action.busy} onClick={() => approve(r)}>
                    Approve
                  </Button>
                  <Button variant="secondary" onClick={() => setRejecting({ ref: r.ref, note: "" })}>
                    Reject
                  </Button>
                </span>
              ),
          },
        ]}
      />
      {rejecting && (
        <Drawer title={"Reject reversal " + rejecting.ref} description="The receipt stays as it is." onClose={() => setRejecting(null)}>
          <FormGrid busy={action.busy} error={action.error} onSubmit={reject} submitLabel="Reject reversal">
            <Field label="Why" full>
              <input required minLength={5} maxLength={500} value={rejecting.note} onChange={(e) => setRejecting({ ...rejecting, note: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </Panel>
  );
}

// NS-SH08-004 aged receivables and payables.
function Ageing({ session }) {
  const ageing = useResource(session, "/finance/ageing", null);
  const a = ageing.data;
  const table = (rows, totals, title, subtitle) => (
    <Panel title={title} subtitle={subtitle}>
      {totals && (
        <div className="ws-kv">
          {Object.entries(totals).map(([k, v]) => (
            <div key={k}>
              <small>{k === "TOTAL" ? "Total" : k + " days"}</small>
              <strong>{pula(v)}</strong>
            </div>
          ))}
        </div>
      )}
      <DataTable
        rows={rows}
        loading={ageing.loading}
        rowKey={(r) => r.kind + r.ref}
        empty="Nothing open"
        columns={[
          { key: "kind", label: "Type" },
          { key: "ref", label: "Reference" },
          { key: "party", label: "Party / policy" },
          { key: "dueDate", label: "Due" },
          { key: "ageDays", label: "Age (days)", align: "right" },
          { key: "bucket", label: "Bucket", render: (r) => <Badge tone={r.bucket === "90+" ? "red" : r.bucket === "0-30" ? "green" : "amber"}>{r.bucket}</Badge> },
          { key: "amount", label: "Amount", align: "right", render: (r) => pula(r.amount) },
        ]}
      />
    </Panel>
  );
  return (
    <>
      <ErrorNote error={ageing.error} />
      {table(a?.receivables, a?.receivableTotals, "Aged receivables", "Individual instalments and group invoices owed, and reinsurance recoveries still expected, as at " + (a?.asOf || "today") + ".")}
      {table(a?.payables, a?.payableTotals, "Aged payables", "Commission statements, refunds and approved claims not yet paid.")}
    </>
  );
}
