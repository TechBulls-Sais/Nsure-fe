import React, { useMemo, useState } from "react";
import { BadgeCheck, Banknote, FileText, Link2, Plus, UserPlus } from "lucide-react";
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
import "./fit-tables.css";
import { todayIso } from "./data";
import {
  assignmentBody,
  assignmentState,
  batchRelease,
  chosenProduct,
  needsChannelException,
  paymentBody,
  ruleBody,
  ruleDecision,
  ruleProblems,
  ruleProductChoices,
  ruleState,
  statementActions,
} from "./distribution/commissionControls";

// SH06 distribution and commissions: appointments, commission rules, policy assignments, the commission ledger
// (accrued from premium events, clawed back on cancellation) and commission statements.

const today = () => todayIso();
const inYears = (n) => {
  const d = new Date();
  d.setFullYear(d.getFullYear() + n);
  return d.toISOString().slice(0, 10);
};
const pct = (v) => (v === null || v === undefined ? "—" : Number(v).toFixed(2) + "%");
const blankAssignment = () => ({ policyRef: "", intermediaryRef: "", effectiveFrom: "" });

export default function Distribution({ session, notify, profile }) {
  const [tab, setTab] = useState("intermediaries");
  const intermediaries = useResource(session, "/distribution/intermediaries", []);
  const statements = useResource(session, "/distribution/statements", []);
  const list = intermediaries.data || [];
  const loading = intermediaries.loading && !list.length;
  const active = list.filter((i) => i.canTakeBusiness).length;
  const openAssignments = list.reduce((s, i) => s + (i.openAssignments || 0), 0);
  const unstatemented = list.reduce((s, i) => s + Number(i.unstatementedBalance || 0), 0);
  const awaiting = (statements.data || []).filter((s) => s.status === "ISSUED" || s.status === "APPROVED");

  return (
    <div className="fit-tables">
      <Heading
        eyebrow="DISTRIBUTION & COMMISSIONS"
        title="Distribution"
        subtitle="Agents and brokers, the policies they service and the commission they earn — accrued on every premium, clawed back on cancellation."
      />
      <div className="stat-grid">
        <Stat
          label="Intermediaries taking business"
          value={active}
          note={list.length + " appointed"}
          loading={loading}
        />
        <Stat label="Policies assigned" value={openAssignments} tone="blue" loading={loading} />
        <Stat label="Commission not yet statemented" value={pula(unstatemented)} tone="amber" loading={loading} />
        <Stat
          label="Statements awaiting payment"
          value={awaiting.length}
          note={pula(awaiting.reduce((s, x) => s + Number(x.netAmount || 0), 0))}
          tone={awaiting.length ? "amber" : "green"}
          loading={statements.loading && !statements.data?.length}
        />
      </div>
      <Tabs
        value={tab}
        onChange={(next) => {
          // Commission accrues from premium events outside this page, so balances are re-read on every tab change.
          setTab(next);
          intermediaries.reload();
          statements.reload();
        }}
        tabs={[
          ["intermediaries", "Intermediaries"],
          ["rules", "Commission rules"],
          ["assignments", "Assignments"],
          ["commissions", "Commission ledger"],
          ["exceptions", "Exceptions"],
          ["statements", "Statements"],
          ["batches", "Payment batches"],
          ["agreements", "Agreements"],
        ]}
      />
      {tab === "exceptions" && <CommissionExceptions session={session} notify={notify} profile={profile} />}
      {tab === "batches" && <PaymentBatches session={session} notify={notify} profile={profile} onChange={statements.reload} />}
      {tab === "agreements" && <Agreements session={session} notify={notify} profile={profile} intermediaries={list} />}
      {tab === "intermediaries" && (
        <Intermediaries session={session} notify={notify} profile={profile} resource={intermediaries} />
      )}
      {tab === "rules" && (
        <>
          <Rules session={session} notify={notify} profile={profile} />
          <OverrideRules session={session} notify={notify} profile={profile} />
        </>
      )}
      {tab === "assignments" && (
        <Assignments
          session={session}
          notify={notify}
          profile={profile}
          intermediaries={list}
          onChange={intermediaries.reload}
        />
      )}
      {tab === "commissions" && <Commissions session={session} notify={notify} profile={profile} intermediaries={list} />}
      {tab === "statements" && (
        <Statements
          session={session}
          notify={notify}
          profile={profile}
          intermediaries={list}
          resource={statements}
          onChange={intermediaries.reload}
        />
      )}
    </div>
  );
}

// ── intermediaries ──────────────────────────────────────────────────────────────────────────────

const blankAppointment = () => ({
  name: "",
  type: "AGENT",
  licenceNumber: "",
  appointmentExpiry: inYears(1),
  parentRef: "",
  email: "",
  mobile: "",
});

const STATUS_CHANGE = {
  SUSPENDED: "Suspend",
  LAPSED: "Lapse",
  ACTIVE: "Reinstate",
};

function Intermediaries({ session, notify, profile, resource }) {
  const manage = can(profile, "MANAGE_DISTRIBUTION");
  const [form, setForm] = useState(null);
  const [selected, setSelected] = useState(null);
  const [change, setChange] = useState(null);
  const appoint = useAction(notify);
  const update = useAction(notify);
  const confirm = useConfirm();
  const brokers = (resource.data || []).filter((i) => i.type === "BROKER");

  const save = async () => {
    const body = { ...form };
    if (!body.parentRef) delete body.parentRef;
    const done = await appoint.run(
      () => request(session, "/distribution/intermediaries", { method: "POST", body }),
      "Intermediary appointed",
    );
    if (done) {
      setForm(null);
      resource.reload();
    }
  };

  const select = (row) => {
    if (selected?.ref === row.ref) {
      setSelected(null);
      return;
    }
    setSelected(row);
    setChange({ status: row.status, reason: "", appointmentExpiry: row.appointmentExpiry });
    update.setError("");
  };

  const saveChange = async () => {
    const body = { appointmentExpiry: change.appointmentExpiry };
    if (change.status !== selected.status || change.reason) {
      body.status = change.status;
      if (change.reason) body.reason = change.reason;
    }
    if (change.status !== selected.status) {
      const verb = STATUS_CHANGE[change.status] || "Change";
      const ok = await confirm({
        title: verb + " " + selected.name + "?",
        message:
          change.status === "ACTIVE" ? (
            <>
              <strong>{selected.name}</strong> ({selected.ref}) can take new policies again until{" "}
              {change.appointmentExpiry}.
            </>
          ) : (
            <>
              <strong>{selected.name}</strong> ({selected.ref}) takes no new policies while{" "}
              {change.status === "SUSPENDED" ? "suspended" : "lapsed"}.
              {change.reason && <> Reason: {change.reason}.</>}
            </>
          ),
        confirmLabel: verb + " appointment",
        tone: change.status === "ACTIVE" ? undefined : "danger",
      });
      if (!ok) return;
    }
    const done = await update.run(
      () =>
        request(session, "/distribution/intermediaries/" + encodeURIComponent(selected.ref), {
          method: "PUT",
          body,
        }),
      "Appointment updated",
    );
    if (done) {
      setSelected(done.data);
      setChange({ status: done.data.status, reason: "", appointmentExpiry: done.data.appointmentExpiry });
      resource.reload();
    }
  };

  return (
    <>
      {form && (
        <Drawer
          title="Appoint an intermediary"
          description="A new appointment is active until its expiry date."
          onClose={() => setForm(null)}
        >
          <FormGrid submitLabel="Appoint" busy={appoint.busy} error={appoint.error} onSubmit={save}>
            <Field label="Name">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </Field>
            <Field label="Type">
              <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                <option value="AGENT">Agent</option>
                <option value="BROKER">Broker</option>
              </select>
            </Field>
            <Field label="Licence number">
              <input
                value={form.licenceNumber}
                onChange={(e) => setForm({ ...form, licenceNumber: e.target.value })}
                required
              />
            </Field>
            <Field label="Appointment expiry">
              <input
                type="date"
                min={today()}
                value={form.appointmentExpiry}
                onChange={(e) => setForm({ ...form, appointmentExpiry: e.target.value })}
                required
              />
            </Field>
            <Field label="Reports to (broker)" hint="Optional">
              <select value={form.parentRef} onChange={(e) => setForm({ ...form, parentRef: e.target.value })}>
                <option value="">None</option>
                {brokers.map((b) => (
                  <option key={b.ref} value={b.ref}>
                    {b.name} ({b.ref})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Email">
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Mobile">
              <input value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      <Panel
        title="Intermediaries"
        subtitle="Select a row to suspend, lapse, reinstate or renew an appointment. A suspended, lapsed or expired appointment takes no new policies."
        action={
          manage && (
            <Button icon={Plus} onClick={() => setForm(blankAppointment())}>
              Appoint intermediary
            </Button>
          )
        }
      >
        <ErrorNote error={resource.error} />
        <DataTable
          rows={resource.data}
          loading={resource.loading}
          rowKey={(r) => r.ref}
          onRowClick={select}
          empty="No intermediaries appointed"
          emptyDetail="Appoint an agent or broker to start assigning policies and earning commission."
          searchPlaceholder="Search name, ref, licence, broker…"
          columns={[
            { key: "ref", label: "Ref" },
            { key: "name", label: "Name" },
            { key: "type", label: "Type", render: (r) => (r.type === "BROKER" ? "Broker" : "Agent") },
            { key: "licenceNumber", label: "Licence" },
            {
              key: "status",
              label: "Status",
              sortValue: (r) => (r.status === "ACTIVE" && !r.canTakeBusiness ? "EXPIRED" : r.status),
              render: (r) => <Badge>{r.status === "ACTIVE" && !r.canTakeBusiness ? "EXPIRED" : r.status}</Badge>,
            },
            { key: "appointmentExpiry", label: "Expires" },
            { key: "parentName", label: "Reports to", render: (r) => r.parentName || "—" },
            { key: "openAssignments", label: "Policies", align: "right" },
            {
              key: "unstatementedBalance",
              label: "Unstatemented",
              align: "right",
              sortValue: (r) => Number(r.unstatementedBalance || 0),
              render: (r) => pula(r.unstatementedBalance),
            },
          ]}
        />
      </Panel>
      {selected && (
        <Drawer
          title={selected.name + " · " + selected.ref}
          description={selected.statusReason ? "Reason: " + selected.statusReason : undefined}
          onClose={() => setSelected(null)}
        >
          <div className="ws-kv">
            <div><small>Status</small><strong><Badge>{selected.status}</Badge></strong></div>
            <div><small>Licence</small><strong>{selected.licenceNumber}</strong></div>
            <div><small>Email</small><strong>{selected.email || "—"}</strong></div>
            <div><small>Mobile</small><strong>{selected.mobile || "—"}</strong></div>
            <div><small>Appointed by</small><strong>{selected.createdBy}</strong></div>
            <div><small>Last changed</small><strong>{when(selected.updatedAt)} · {selected.updatedBy}</strong></div>
          </div>
          {manage && change && (
            <FormGrid submitLabel="Save appointment" busy={update.busy} error={update.error} onSubmit={saveChange}>
              <Field label="Status">
                <select value={change.status} onChange={(e) => setChange({ ...change, status: e.target.value })}>
                  <option value="ACTIVE">Active</option>
                  <option value="SUSPENDED">Suspended</option>
                  <option value="LAPSED">Lapsed</option>
                </select>
              </Field>
              <Field label="Appointment expiry">
                <input
                  type="date"
                  value={change.appointmentExpiry || ""}
                  onChange={(e) => setChange({ ...change, appointmentExpiry: e.target.value })}
                  required
                />
              </Field>
              <Field
                label="Reason"
                full
                hint={change.status === "ACTIVE" ? "Optional" : "Required to suspend or lapse an appointment"}
              >
                <input
                  value={change.reason}
                  onChange={(e) => setChange({ ...change, reason: e.target.value })}
                  required={change.status !== "ACTIVE" && change.status !== selected.status}
                />
              </Field>
            </FormGrid>
          )}
        </Drawer>
      )}
    </>
  );
}

// ── commission rules ────────────────────────────────────────────────────────────────────────────

function Rules({ session, notify, profile }) {
  const rules = useResource(session, "/distribution/commission-rules", []);
  // NS-01: live products, and (for those who may propose or approve) configurations not on sale yet.
  const products = useResource(session, "/distribution/commission-rules/products", []);
  const [form, setForm] = useState(null);
  const [decide, setDecide] = useState(null);
  const action = useAction(notify);
  const choices = useMemo(() => ruleProductChoices(products.data), [products.data]);
  const chosen = form ? chosenProduct(choices, form.choice) : null;
  const problems = form ? ruleProblems(form, today()) : [];

  const save = async () => {
    if (problems.length) return;
    const done = await action.run(
      () => request(session, "/distribution/commission-rules", { method: "POST", body: ruleBody(form, choices) }),
      "Commission rule proposed; someone else approves it before it applies",
    );
    if (done) {
      setForm(null);
      rules.reload();
    }
  };

  const decideRule = async () => {
    const path = "/distribution/commission-rules/" + decide.rule.id + "/" + decide.verdict;
    const body = decide.note.trim() ? { note: decide.note.trim() } : {};
    const done = await action.run(
      () => request(session, path, { method: "POST", body }),
      decide.verdict === "approve" ? "Commission rule approved" : "Commission rule rejected",
    );
    if (done) {
      setDecide(null);
      rules.reload();
    }
  };

  return (
    <>
      {form && (
        <Drawer
          title="New commission rule"
          description="A proposal: someone else approves it before it applies. Rules are never edited or back-dated; a new rate takes over from its effective date."
          onClose={() => setForm(null)}
        >
          <FormGrid
            submitLabel="Propose rule"
            busy={action.busy}
            error={action.error || (problems.length && form.touched ? problems.join(" ") : "")}
            onSubmit={() => {
              setForm({ ...form, touched: true });
              save();
            }}
          >
            <Field label="Product" hint={chosen?.note || "A product not released yet is chosen by its configuration"}>
              <select value={form.choice} onChange={(e) => setForm({ ...form, choice: e.target.value })} required>
                <option value="">Choose a product</option>
                {choices.live.length > 0 && (
                  <optgroup label="On sale">
                    {choices.live.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {choices.drafts.length > 0 && (
                  <optgroup label="Not released yet">
                    {choices.drafts.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </Field>
            <Field label="Intermediary type">
              <select
                value={form.intermediaryType}
                onChange={(e) => setForm({ ...form, intermediaryType: e.target.value })}
              >
                <option value="AGENT">Agent</option>
                <option value="BROKER">Broker</option>
              </select>
            </Field>
            <Field label="First-premium rate (%)">
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={form.initialRatePercent}
                onChange={(e) => setForm({ ...form, initialRatePercent: e.target.value })}
                required
              />
            </Field>
            <Field label="Renewal rate (%)">
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={form.renewalRatePercent}
                onChange={(e) => setForm({ ...form, renewalRatePercent: e.target.value })}
                required
              />
            </Field>
            <Field label="Effective from" hint="Today or later; it applies only once approved">
              <input
                type="date"
                min={today()}
                value={form.effectiveFrom}
                onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })}
                required
              />
            </Field>
            <Field label="Reason" full>
              <input maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {decide && (
        <Drawer
          title={(decide.verdict === "approve" ? "Approve" : "Reject") + " rule #" + decide.rule.id}
          description={
            decide.rule.product +
            " · " +
            (decide.rule.intermediaryType === "BROKER" ? "Broker" : "Agent") +
            " · " +
            pct(decide.rule.initialRatePercent) +
            " / " +
            pct(decide.rule.renewalRatePercent) +
            " from " +
            decide.rule.effectiveFrom +
            " · proposed by " +
            decide.rule.createdBy
          }
          onClose={() => setDecide(null)}
        >
          <FormGrid
            submitLabel={decide.verdict === "approve" ? "Approve rule" : "Reject rule"}
            busy={action.busy}
            error={action.error}
            onSubmit={decideRule}
          >
            <Field label={decide.verdict === "approve" ? "Note" : "Why it is rejected"} full>
              <input
                maxLength={500}
                value={decide.note}
                required={decide.verdict === "reject"}
                onChange={(e) => setDecide({ ...decide, note: e.target.value })}
              />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      <Panel
        title="Commission rules"
        subtitle="Proposed by one person, approved by another. The rule in force is the latest approved one effective on the premium date, per product and intermediary type; a rule for a product not released yet applies from its release."
        action={
          can(profile, "MANAGE_DISTRIBUTION") && (
            <Button
              icon={Plus}
              onClick={() =>
                setForm({
                  choice: "",
                  intermediaryType: "AGENT",
                  initialRatePercent: "",
                  renewalRatePercent: "",
                  effectiveFrom: today(),
                  reason: "",
                })
              }
            >
              New rule
            </Button>
          )
        }
      >
        <ErrorNote error={rules.error || products.error} />
        <DataTable
          rows={rules.data}
          loading={rules.loading}
          rowKey={(r) => r.id}
          empty="No commission rules"
          emptyDetail="Propose a rule per product and intermediary type; until one is approved, premiums accrue no commission."
          searchPlaceholder="Search product, type, status, added by…"
          columns={[
            { key: "product", label: "Product", render: (r) => r.product + (r.configRef ? " (" + r.configRef + ")" : "") },
            { key: "intermediaryType", label: "Type", render: (r) => (r.intermediaryType === "BROKER" ? "Broker" : "Agent") },
            {
              key: "initialRatePercent",
              label: "First premium",
              align: "right",
              sortValue: (r) => Number(r.initialRatePercent),
              render: (r) => pct(r.initialRatePercent),
            },
            {
              key: "renewalRatePercent",
              label: "Renewal",
              align: "right",
              sortValue: (r) => Number(r.renewalRatePercent),
              render: (r) => pct(r.renewalRatePercent),
            },
            { key: "effectiveFrom", label: "Effective", render: (r) => r.effectiveFrom + (r.effectiveTo ? " – " + r.effectiveTo : "") },
            {
              key: "status",
              label: "State",
              sortValue: (r) => ruleState(r, today()).label,
              render: (r) => {
                const state = ruleState(r, today());
                return <Badge tone={state.tone}>{state.label}</Badge>;
              },
            },
            {
              key: "createdBy",
              label: "Proposed / decided",
              render: (r) => r.createdBy + (r.approvedBy ? " / " + r.approvedBy : "") + (r.versionNo ? " · v" + r.versionNo : ""),
            },
            {
              key: "act",
              label: "",
              render: (r) => {
                const d = ruleDecision(r, profile, today());
                return (
                  <span className="ws-row-actions">
                    {d.approve && (
                      <Button variant="secondary" icon={BadgeCheck} onClick={() => setDecide({ rule: r, verdict: "approve", note: "" })}>
                        Approve
                      </Button>
                    )}
                    {d.reject && (
                      <Button variant="secondary" onClick={() => setDecide({ rule: r, verdict: "reject", note: "" })}>
                        Reject
                      </Button>
                    )}
                    {d.hint && <small className="ws-hint">{d.hint}</small>}
                  </span>
                );
              },
            },
          ]}
        />
      </Panel>
    </>
  );
}

// ── override commission (NS-SH06-004) ───────────────────────────────────────────────────────────

function OverrideRules({ session, notify, profile }) {
  const rules = useResource(session, "/distribution/commission-override-rules", []);
  const products = useResource(session, "/public/products", []);
  const [form, setForm] = useState(null);
  const action = useAction(notify);
  const names = (products.data || []).map((p) => p.name);

  const save = async () => {
    const done = await action.run(
      () => request(session, "/distribution/commission-override-rules", { method: "POST", body: form }),
      "Override rule added",
    );
    if (done) {
      setForm(null);
      rules.reload();
    }
  };

  const ruleState = (r) => (r.current ? "In force" : r.effectiveFrom > today() ? "Scheduled" : "Superseded");

  return (
    <>
      {form && (
        <Drawer
          title="New override rule"
          description="An override is extra commission for the upline; the intermediary that wrote the business keeps its own rate in full."
          onClose={() => setForm(null)}
        >
          <FormGrid submitLabel="Add rule" busy={action.busy} error={action.error} onSubmit={save}>
            <Field label="Product">
              <select value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })} required>
                <option value="">Choose a product</option>
                {names.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Earned by">
              <select
                value={form.intermediaryType}
                onChange={(e) => setForm({ ...form, intermediaryType: e.target.value })}
              >
                <option value="AGENT">Agent</option>
                <option value="BROKER">Broker</option>
              </select>
            </Field>
            <Field label="Tier">
              <select value={form.tier} onChange={(e) => setForm({ ...form, tier: e.target.value })}>
                <option value="1">1 — the writing intermediary's parent</option>
                <option value="2">2 — one level above that</option>
                <option value="3">3</option>
                <option value="4">4</option>
              </select>
            </Field>
            <Field label="First-premium rate (%)">
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={form.initialRatePercent}
                onChange={(e) => setForm({ ...form, initialRatePercent: e.target.value })}
                required
              />
            </Field>
            <Field label="Renewal rate (%)">
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={form.renewalRatePercent}
                onChange={(e) => setForm({ ...form, renewalRatePercent: e.target.value })}
                required
              />
            </Field>
            <Field label="Effective from">
              <input
                type="date"
                value={form.effectiveFrom}
                onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })}
                required
              />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      <Panel
        title="Override commission"
        subtitle="Paid up the hierarchy on business written below, in addition to the writing intermediary's own commission. Rates are a configuration boundary; the contractual terms sit with decision D08."
        action={
          can(profile, "MANAGE_DISTRIBUTION") && (
            <Button
              icon={Plus}
              onClick={() =>
                setForm({
                  product: "",
                  intermediaryType: "AGENT",
                  tier: "1",
                  initialRatePercent: "",
                  renewalRatePercent: "",
                  effectiveFrom: today(),
                })
              }
            >
              New override
            </Button>
          )
        }
      >
        <ErrorNote error={rules.error} />
        <DataTable
          rows={rules.data}
          loading={rules.loading}
          rowKey={(r) => r.id}
          empty="No override rules"
          emptyDetail="Without one, a parent earns nothing on business its downline writes."
          searchPlaceholder="Search product, type, added by…"
          columns={[
            { key: "product", label: "Product" },
            {
              key: "tier",
              label: "Tier",
              align: "right",
              sortValue: (r) => Number(r.tier),
              render: (r) => r.tier,
            },
            {
              key: "intermediaryType",
              label: "Earned by",
              render: (r) => (r.intermediaryType === "BROKER" ? "Broker" : "Agent"),
            },
            {
              key: "initialRatePercent",
              label: "First premium",
              align: "right",
              sortValue: (r) => Number(r.initialRatePercent),
              render: (r) => pct(r.initialRatePercent),
            },
            {
              key: "renewalRatePercent",
              label: "Renewal",
              align: "right",
              sortValue: (r) => Number(r.renewalRatePercent),
              render: (r) => pct(r.renewalRatePercent),
            },
            { key: "effectiveFrom", label: "Effective from" },
            {
              key: "current",
              label: "State",
              sortValue: ruleState,
              render: (r) =>
                r.current ? <Badge tone="green">In force</Badge> : r.effectiveFrom > today() ? <Badge tone="blue">Scheduled</Badge> : <Badge tone="amber">Superseded</Badge>,
            },
            { key: "createdBy", label: "Added by" },
          ]}
        />
      </Panel>
    </>
  );
}

// ── assignments ─────────────────────────────────────────────────────────────────────────────────

function Assignments({ session, notify, profile, intermediaries, onChange }) {
  const [filter, setFilter] = useState("");
  const assignments = useResource(
    session,
    "/distribution/assignments" + (filter ? "?policyRef=" + encodeURIComponent(filter) : ""),
    [],
  );
  const [form, setForm] = useState(null);
  const action = useAction(notify);
  const confirm = useConfirm();
  const eligible = intermediaries.filter((i) => i.canTakeBusiness);

  const save = async () => {
    // NS-21: a product not sold through intermediaries needs an exception, which a second person approves.
    const body = assignmentBody(form);
    if (form.exception && !body.exceptionReason) {
      setForm({ ...form, channelRefused: true });
      return;
    }
    const current = (assignments.data || []).find(
      (a) => a.open && a.policyRef.toUpperCase() === body.policyRef.toUpperCase(),
    );
    const target = eligible.find((i) => i.ref === body.intermediaryRef);
    // The list may be filtered to another policy, so an existing assignment cannot be ruled out.
    const unknown = !current && filter && filter.toUpperCase() !== body.policyRef.toUpperCase();
    if ((current || unknown) && !body.exceptionReason) {
      const ok = await confirm({
        title: "Transfer " + body.policyRef + "?",
        message: current ? (
          <>
            <strong>{body.policyRef}</strong> is serviced by {current.intermediaryName} ({current.intermediaryRef}). Once a
            second person approves the transfer, that assignment ends on its date and later premiums earn commission for{" "}
            {target?.name || body.intermediaryRef}.
          </>
        ) : (
          <>
            If <strong>{body.policyRef}</strong> already has an intermediary, that assignment ends and later premiums
            earn commission for {target?.name || body.intermediaryRef}.
          </>
        ),
        confirmLabel: "Assign policy",
      });
      if (!ok) return;
    }
    let refused = null;
    const done = await action.run(
      () =>
        request(session, "/distribution/assignments", { method: "POST", body }).catch((e) => {
          refused = e;
          throw e;
        }),
      body.exceptionReason
        ? "Exception for " + body.policyRef + " sent for approval; no commission until it is approved"
        : current || unknown
          ? "Transfer of " + body.policyRef + " sent for approval"
          : "Policy " + body.policyRef + " assigned",
    );
    if (done) {
      setForm(null);
      assignments.reload();
      onChange?.();
    } else if (refused && needsChannelException(refused)) {
      setForm({ ...form, exception: true, channelRefused: true });
    }
  };

  const decideTransfer = async (r, verdict) => {
    const done = await action.run(
      () => request(session, "/distribution/assignments/" + r.id + "/" + verdict, { method: "POST" }),
      (r.channelCheck === "EXCEPTION" ? "Exception " : "Transfer ") +
        (verdict === "approve" ? "approved from " + r.effectiveFrom : "rejected"),
    );
    if (done) {
      assignments.reload();
      onChange?.();
    }
  };

  return (
    <>
      {form && (
        <Drawer
          title="Assign a policy"
          description="Assigning a policy that already has an intermediary asks for a transfer: once someone else approves it, the old assignment ends on the effective date and later premiums earn commission for the new one."
          onClose={() => setForm(null)}
        >
          <FormGrid submitLabel="Assign" busy={action.busy} error={action.error} onSubmit={save}>
            <Field label="Policy number">
              <input
                value={form.policyRef}
                placeholder="POL-10841"
                onChange={(e) => setForm({ ...form, policyRef: e.target.value })}
                required
              />
            </Field>
            <Field label="Intermediary" hint="Only active, unexpired appointments are listed">
              <select
                value={form.intermediaryRef}
                onChange={(e) => setForm({ ...form, intermediaryRef: e.target.value })}
                required
              >
                <option value="">Choose an intermediary</option>
                {eligible.map((i) => (
                  <option key={i.ref} value={i.ref}>
                    {i.name} ({i.type === "BROKER" ? "Broker" : "Agent"}, {i.ref})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Effective from" hint="Defaults to today; a transfer moves access and commission only from this date">
              <input
                type="date"
                value={form.effectiveFrom}
                onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })}
              />
            </Field>
            <Field label="Reason for a transfer" full>
              <input maxLength={500} value={form.reason || ""} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </Field>
            {form.channelRefused && (
              <p className="ws-hint" role="alert">
                This product is not sold through intermediaries, so the policy cannot simply be assigned. Ask for an
                exception: a second person approves it, and no commission accrues until then.
              </p>
            )}
            {(form.exception || form.channelRefused) && (
              <Field label="Why an exception is needed" full>
                <input
                  maxLength={500}
                  value={form.exceptionReason || ""}
                  required
                  onChange={(e) => setForm({ ...form, exception: true, exceptionReason: e.target.value })}
                />
              </Field>
            )}
          </FormGrid>
        </Drawer>
      )}
      <Panel
        title="Policy assignments"
        subtitle="Ended assignments stay as history."
        action={
          <div className="ws-row-actions">
            <input
              aria-label="Filter by policy"
              placeholder="Filter by policy"
              value={filter}
              onChange={(e) => setFilter(e.target.value.trim())}
            />
            {can(profile, "MANAGE_DISTRIBUTION") && (
              <Button icon={UserPlus} onClick={() => setForm(blankAssignment())}>
                Assign a policy
              </Button>
            )}
          </div>
        }
      >
        <ErrorNote error={assignments.error} />
        <DataTable
          rows={assignments.data}
          loading={assignments.loading}
          rowKey={(r) => r.id}
          empty="No policies assigned"
          emptyDetail={
            filter
              ? "No assignment matches this policy number; clear the filter to see them all."
              : "Assign a policy to an intermediary so its premiums earn them commission."
          }
          searchPlaceholder="Search policy, customer, intermediary…"
          columns={[
            { key: "policyRef", label: "Policy" },
            { key: "customerName", label: "Customer", render: (r) => r.customerName || "—" },
            { key: "product", label: "Product", render: (r) => r.product || "—" },
            { key: "intermediaryName", label: "Intermediary", render: (r) => r.intermediaryName + " (" + r.intermediaryRef + ")" },
            { key: "effectiveFrom", label: "From" },
            { key: "endedOn", label: "Ended", render: (r) => r.endedOn || "—" },
            {
              key: "open",
              label: "State",
              sortValue: (r) => assignmentState(r).label,
              render: (r) => {
                const state = assignmentState(r);
                return (
                  <span title={r.channelNote || undefined}>
                    <Badge tone={state.tone}>{state.label}</Badge>
                  </span>
                );
              },
            },
            { key: "assignedBy", label: "By", render: (r) => r.assignedBy + (r.approvedBy ? " / " + r.approvedBy : "") },
            {
              key: "act",
              label: "",
              render: (r) =>
                r.status === "PENDING" &&
                can(profile, "MANAGE_DISTRIBUTION") &&
                (r.assignedBy === profile?.username ? (
                  <small className="ws-hint">Needs another approver</small>
                ) : (
                  <span className="ws-row-actions">
                    <Button variant="secondary" busy={action.busy} onClick={() => decideTransfer(r, "approve")}>
                      Approve
                    </Button>
                    <Button variant="secondary" busy={action.busy} onClick={() => decideTransfer(r, "reject")}>
                      Reject
                    </Button>
                  </span>
                )),
            },
          ]}
        />
      </Panel>
    </>
  );
}

// ── commission ledger ───────────────────────────────────────────────────────────────────────────

function Commissions({ session, notify, profile, intermediaries }) {
  const [intermediary, setIntermediary] = useState("");
  const [status, setStatus] = useState("");
  const [disputing, setDisputing] = useState(null);
  const action = useAction(notify);
  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (intermediary) p.set("intermediaryRef", intermediary);
    if (status) p.set("status", status);
    const s = p.toString();
    return "/distribution/commissions" + (s ? "?" + s : "");
  }, [intermediary, status]);
  const ledger = useResource(session, query, []);
  const net = (ledger.data || []).reduce((s, c) => s + Number(c.amount || 0), 0);
  const saveDispute = async () => {
    const path = disputing.resolving ? "/resolve-dispute" : "/dispute";
    const done = await action.run(
      () =>
        request(session, "/distribution/commissions/" + disputing.ref + path, {
          method: "POST",
          body: disputing.resolving ? { note: disputing.text } : { reason: disputing.text },
        }),
      disputing.resolving ? "Dispute resolved" : "Line held as disputed",
    );
    if (done) {
      setDisputing(null);
      ledger.reload();
    }
  };

  return (
    <Panel
      title="Commission ledger"
      subtitle={"One line per premium or cancellation event · net " + pula(net)}
      action={
        <div className="ws-row-actions">
          <select aria-label="Intermediary" value={intermediary} onChange={(e) => setIntermediary(e.target.value)}>
            <option value="">All intermediaries</option>
            {intermediaries.map((i) => (
              <option key={i.ref} value={i.ref}>
                {i.name}
              </option>
            ))}
          </select>
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="ACCRUED">Accrued</option>
            <option value="DISPUTED">Disputed</option>
            <option value="STATEMENTED">On a statement</option>
            <option value="PAID">Paid</option>
          </select>
        </div>
      }
    >
      <ErrorNote error={ledger.error} />
      <DataTable
        rows={ledger.data}
        loading={ledger.loading}
        rowKey={(r) => r.ref}
        empty="No commission yet"
        emptyDetail="A line accrues when a premium is received on an assigned policy, and is clawed back if the policy is cancelled."
        searchPlaceholder="Search line, policy, intermediary, statement…"
        columns={[
          { key: "ref", label: "Line · date", sortValue: (r) => r.createdAt, render: (r) => <>{r.ref}<br /><small>{when(r.createdAt)}</small></> },
          { key: "intermediaryName", label: "Intermediary" },
          { key: "policyRef", label: "Policy" },
          { key: "product", label: "Product" },
          {
            key: "kind",
            label: "Kind",
            render: (r) =>
              r.kind === "CLAWBACK" ? <Badge tone="red">Clawback of {r.reversesRef}</Badge> : <Badge tone="blue">Accrual</Badge>,
          },
          {
            // The premium and the rate applied to it share a column so the ledger fits its panel.
            key: "basisAmount",
            label: "Premium · rate",
            align: "right",
            sortValue: (r) => Number(r.basisAmount),
            render: (r) => (
              <>
                {pula(r.basisAmount)}
                <br />
                {pct(r.ratePercent)}
              </>
            ),
          },
          {
            key: "amount",
            label: "Commission",
            align: "right",
            sortValue: (r) => Number(r.amount),
            render: (r) => pula(r.amount),
          },
          { key: "status", label: "Status", render: (r) => <Badge>{r.status}</Badge> },
          { key: "statementRef", label: "Statement", render: (r) => r.statementRef || "—" },
          {
            key: "calcTrace",
            label: "How it was worked out",
            render: (r) => <small className="ws-hint">{r.calcTrace || (r.receiptRef ? "Receipt " + r.receiptRef : "—")}{r.disputeReason ? " · dispute: " + r.disputeReason : ""}</small>,
          },
          {
            key: "act",
            label: "",
            render: (r) =>
              can(profile, "MANAGE_DISTRIBUTION") &&
              (r.status === "ACCRUED" && !r.statementRef ? (
                <Button variant="secondary" onClick={() => setDisputing({ ref: r.ref, text: "", resolving: false })}>
                  Dispute
                </Button>
              ) : r.status === "DISPUTED" ? (
                <Button variant="secondary" onClick={() => setDisputing({ ref: r.ref, text: "", resolving: true })}>
                  Resolve
                </Button>
              ) : null),
          },
        ]}
      />
      {disputing && (
        <Drawer
          title={(disputing.resolving ? "Resolve dispute on " : "Dispute ") + disputing.ref}
          description={disputing.resolving ? "The line returns to accrued; a correction is a separate accrual or clawback." : "A disputed line stays off statements until it is resolved."}
          onClose={() => setDisputing(null)}
        >
          <FormGrid submitLabel={disputing.resolving ? "Resolve" : "Hold as disputed"} busy={action.busy} error={action.error} onSubmit={saveDispute}>
            <Field label={disputing.resolving ? "Outcome" : "What is disputed"} full>
              <input required minLength={disputing.resolving ? 5 : 10} maxLength={disputing.resolving ? 90 : 400} value={disputing.text} onChange={(e) => setDisputing({ ...disputing, text: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </Panel>
  );
}

// ── statements ──────────────────────────────────────────────────────────────────────────────────

function Statements({ session, notify, profile, intermediaries, resource, onChange }) {
  // NS-22: issuing, approving and paying are three authorities held by three people.
  const issuer = can(profile, "ISSUE_COMMISSION_STATEMENT");
  const [intermediaryRef, setIntermediaryRef] = useState(null);
  const [open, setOpen] = useState(null);
  const [paying, setPaying] = useState(null);
  const issue = useAction(notify);
  const settle = useAction(notify);
  const confirm = useConfirm();
  const due = intermediaries.filter((i) => Number(i.unstatementedBalance || 0) !== 0);

  const issueStatement = async () => {
    const who = due.find((i) => i.ref === intermediaryRef);
    const ok = await confirm({
      title: "Issue a statement for " + (who?.name || intermediaryRef) + "?",
      message: (
        <>
          Every accrued line for <strong>{who?.name || intermediaryRef}</strong>, clawbacks included, moves onto one
          statement netting {pula(who?.unstatementedBalance)}. Those lines can no longer go on another statement.
        </>
      ),
      confirmLabel: "Issue statement",
    });
    if (!ok) return;
    const done = await issue.run(
      () => request(session, "/distribution/statements", { method: "POST", body: { intermediaryRef } }),
      "Statement issued",
    );
    if (done) {
      setIntermediaryRef(null);
      setOpen(done.data);
      resource.reload();
      onChange?.();
    }
  };

  const approveStatement = async (statement) => {
    const done = await settle.run(
      () => request(session, `/distribution/statements/${encodeURIComponent(statement.ref)}/approve`, { method: "POST" }),
      "Statement " + statement.ref + " approved for payment",
    );
    if (done) {
      setOpen(done.data);
      resource.reload();
    }
  };

  const payStatement = async () => {
    const body = paymentBody(paying.reference);
    if (!body) {
      settle.setError("Enter the bank or EFT reference of the payment (up to 80 characters).");
      return;
    }
    const ref = paying.statement.ref;
    const done = await settle.run(
      () => request(session, `/distribution/statements/${encodeURIComponent(ref)}/pay`, { method: "POST", body }),
      "Statement " + ref + " paid · ref " + body.paymentReference,
    );
    if (done) {
      setPaying(null);
      setOpen(done.data);
      resource.reload();
    }
  };

  return (
    <>
      {intermediaryRef !== null && (
        <Drawer
          title="Issue a statement"
          description="Collects every accrued line for the intermediary, clawbacks included, into one net statement."
          onClose={() => setIntermediaryRef(null)}
        >
          <FormGrid submitLabel="Issue statement" busy={issue.busy} error={issue.error} onSubmit={issueStatement}>
            <Field label="Intermediary">
              <select value={intermediaryRef} onChange={(e) => setIntermediaryRef(e.target.value)} required>
                <option value="">Choose an intermediary</option>
                {due.map((i) => (
                  <option key={i.ref} value={i.ref}>
                    {i.name} · {pula(i.unstatementedBalance)}
                  </option>
                ))}
              </select>
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {paying && (
        <Drawer
          title={"Pay statement " + paying.statement.ref}
          description={
            "Records " +
            pula(paying.statement.netAmount) +
            " as paid to " +
            paying.statement.intermediaryName +
            " for " +
            paying.statement.lineCount +
            " commission lines. A paid statement is never changed; sending the same reference again changes nothing."
          }
          onClose={() => setPaying(null)}
        >
          <FormGrid submitLabel="Mark as paid" busy={settle.busy} error={settle.error} onSubmit={payStatement}>
            <Field label="Payment reference" hint="The bank or EFT reference; each payment has its own" full>
              <input
                maxLength={80}
                value={paying.reference}
                onChange={(e) => setPaying({ ...paying, reference: e.target.value })}
                required
              />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      <Panel
        title="Commission statements"
        subtitle="Issued by one person, approved by another, then paid (alone or in a payment batch). A paid statement is never changed; a negative one is carried onto the intermediary's next statement."
        action={
          issuer && (
            <Button
              icon={FileText}
              onClick={() => {
                issue.setError("");
                setIntermediaryRef("");
              }}
            >
              Issue a statement
            </Button>
          )
        }
      >
        <ErrorNote error={resource.error || settle.error} />
        <DataTable
          rows={resource.data}
          loading={resource.loading}
          rowKey={(r) => r.ref}
          onRowClick={(r) => setOpen(open?.ref === r.ref ? null : r)}
          empty="No statements issued"
          emptyDetail="Issue a statement to gather an intermediary's accrued commission for payment."
          searchPlaceholder="Search statement, intermediary, status…"
          columns={[
            { key: "ref", label: "Statement" },
            { key: "intermediaryName", label: "Intermediary" },
            { key: "lineCount", label: "Lines", align: "right" },
            {
              key: "netAmount",
              label: "Net",
              align: "right",
              sortValue: (r) => Number(r.netAmount),
              render: (r) => pula(r.netAmount),
            },
            { key: "status", label: "Status", render: (r) => <Badge>{r.status.replace("_", " ")}</Badge> },
            { key: "issuedAt", label: "Issued", render: (r) => when(r.issuedAt) + " · " + r.issuedBy },
            {
              key: "approvedBy",
              label: "Approved / carried",
              render: (r) =>
                (r.approvedBy ? r.approvedBy : "—") + (r.carriedFromRef ? " · includes " + pula(r.carriedAmount) + " from " + r.carriedFromRef : ""),
            },
            {
              key: "paidAt",
              label: "Paid",
              render: (r) =>
                r.paidAt ? when(r.paidAt) + " · " + r.paidBy + (r.paymentReference ? " · " + r.paymentReference : "") : "—",
            },
            {
              key: "act",
              label: "",
              render: (r) => {
                const act = statementActions(r, profile);
                if (act.approve) {
                  return (
                    <Button
                      variant="secondary"
                      icon={BadgeCheck}
                      busy={settle.busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        approveStatement(r);
                      }}
                    >
                      Approve
                    </Button>
                  );
                }
                if (act.pay) {
                  return (
                    <Button
                      variant="secondary"
                      icon={Banknote}
                      busy={settle.busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        settle.setError("");
                        setPaying({ statement: r, reference: "" });
                      }}
                    >
                      Pay
                    </Button>
                  );
                }
                return act.hint ? <small className="ws-hint">{act.hint}</small> : null;
              },
            },
          ]}
        />
      </Panel>
      {open && (
        <Drawer
          size="lg"
          title={
            <>
              <FileText className="icon icon-sm" aria-hidden="true" /> {open.ref} · {open.intermediaryName}
            </>
          }
          description={"Net " + pula(open.netAmount) + " over " + open.lineCount + " lines"}
          onClose={() => setOpen(null)}
        >
          <div className="ws-row-actions">
            {open.status === "PAID" ? <Badge tone="green"><BadgeCheck className="icon icon-sm" /> Paid</Badge> : <Badge>{open.status}</Badge>}
          </div>
          <DataTable
            rows={open.lines}
            rowKey={(l) => l.ref}
            empty="No lines on this statement"
            searchPlaceholder="Search line, policy, product…"
            columns={[
              { key: "ref", label: "Line" },
              { key: "policyRef", label: "Policy", render: (l) => <><Link2 className="icon icon-sm" aria-hidden="true" /> {l.policyRef}</> },
              { key: "product", label: "Product" },
              { key: "kind", label: "Kind", render: (l) => <Badge tone={l.kind === "CLAWBACK" ? "red" : "blue"}>{l.kind === "CLAWBACK" ? "Clawback" : "Accrual"}</Badge> },
              {
                key: "basisAmount",
                label: "Premium",
                align: "right",
                sortValue: (l) => Number(l.basisAmount),
                render: (l) => pula(l.basisAmount),
              },
              {
                key: "ratePercent",
                label: "Rate",
                align: "right",
                sortValue: (l) => Number(l.ratePercent),
                render: (l) => pct(l.ratePercent),
              },
              {
                key: "amount",
                label: "Commission",
                align: "right",
                sortValue: (l) => Number(l.amount),
                render: (l) => pula(l.amount),
              },
            ]}
          />
        </Drawer>
      )}
    </>
  );
}

// ── commission exceptions (NS-SH06-003) ─────────────────────────────────────────────────────────

const EXCEPTION_REASONS = {
  NO_ASSIGNMENT: "Sold by an intermediary, not assigned",
  NO_RULE: "No commission rule",
  NOT_IN_AGREEMENT: "Outside the agreement",
  CHANNEL_NOT_ELIGIBLE: "Product not sold through intermediaries",
  OVER_MAX_RATE: "Over the permitted total rate",
};

function CommissionExceptions({ session, notify, profile }) {
  const list = useResource(session, "/distribution/exceptions", []);
  const action = useAction(notify);
  const [resolving, setResolving] = useState(null);
  const manage = can(profile, "MANAGE_DISTRIBUTION");
  const retry = async (r) => {
    const done = await action.run(() => request(session, "/distribution/exceptions/" + r.ref + "/retry", { method: "POST" }));
    if (done) {
      notify(done.data.status === "RESOLVED" ? "Commission accrued" : "Still not payable: " + done.data.reason, done.data.status === "RESOLVED" ? "success" : "error");
      list.reload();
    }
  };
  const resolve = async () => {
    const done = await action.run(
      () => request(session, "/distribution/exceptions/" + resolving.ref + "/resolve", { method: "POST", body: { resolution: resolving.text } }),
      "Exception closed",
    );
    if (done) {
      setResolving(null);
      list.reload();
    }
  };
  return (
    <Panel
      title="Commission exceptions"
      subtitle="Premiums that should have earned commission and did not. Fix the cause (assignment, rule or agreement) and retry, or close it with a note."
    >
      <ErrorNote error={list.error || (!resolving && action.error)} />
      <DataTable
        rows={list.data}
        loading={list.loading}
        rowKey={(r) => r.ref}
        empty="No exceptions"
        emptyDetail="Every premium on an intermediary's business earned commission."
        columns={[
          { key: "ref", label: "Exception" },
          { key: "premiumDate", label: "Premium date" },
          { key: "policyRef", label: "Policy" },
          { key: "product", label: "Product" },
          { key: "intermediaryRef", label: "Intermediary", render: (r) => r.intermediaryRef || "—" },
          { key: "premiumAmount", label: "Premium", align: "right", render: (r) => pula(r.premiumAmount) },
          { key: "reasonCode", label: "Why", render: (r) => <span title={r.reason}>{EXCEPTION_REASONS[r.reasonCode] || r.reasonCode}</span> },
          { key: "reason", label: "Detail" },
          { key: "status", label: "Status", render: (r) => <Badge>{r.status}</Badge> },
          {
            key: "act",
            label: "",
            render: (r) =>
              r.status === "OPEN" && manage ? (
                <span className="ws-row-actions">
                  <Button variant="secondary" busy={action.busy} onClick={() => retry(r)}>
                    Retry
                  </Button>
                  <Button variant="secondary" onClick={() => setResolving({ ref: r.ref, text: "" })}>
                    Close
                  </Button>
                </span>
              ) : (
                r.resolution && <small className="ws-hint">{r.resolvedBy + ": " + r.resolution}</small>
              ),
          },
        ]}
      />
      {resolving && (
        <Drawer title={"Close " + resolving.ref} description="No commission is paid on this premium." onClose={() => setResolving(null)}>
          <FormGrid submitLabel="Close exception" busy={action.busy} error={action.error} onSubmit={resolve}>
            <Field label="Why no commission is due" full>
              <input required minLength={10} maxLength={500} value={resolving.text} onChange={(e) => setResolving({ ...resolving, text: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </Panel>
  );
}

// ── payment batches (NS-SH06-006) ───────────────────────────────────────────────────────────────

function PaymentBatches({ session, notify, profile, onChange }) {
  const list = useResource(session, "/distribution/payment-batches", []);
  const action = useAction(notify);
  const [open, setOpen] = useState(null);
  const [releasing, setReleasing] = useState(null);
  const pay = can(profile, "PAY_COMMISSION");
  const prepare = async () => {
    const done = await action.run(() => request(session, "/distribution/payment-batches", { method: "POST" }), "Payment batch prepared; someone else releases it");
    if (done) {
      setOpen(done.data);
      list.reload();
      onChange?.();
    }
  };
  // NS-22: the release carries the bank's reference for the whole file; each statement is paid under it.
  const release = async () => {
    const body = paymentBody(releasing.reference, 60);
    if (!body) {
      action.setError("Enter the bank's reference for this payment file (up to 60 characters).");
      return;
    }
    const b = releasing.batch;
    const done = await action.run(
      () => request(session, "/distribution/payment-batches/" + b.ref + "/release", { method: "POST", body }),
      "Batch released and paid · ref " + body.paymentReference,
    );
    if (done) {
      setReleasing(null);
      setOpen(done.data);
      list.reload();
      onChange?.();
    }
  };
  return (
    <Panel
      title="Payment batches"
      subtitle="Every approved statement with a positive net goes into one batch with a control total and a bank file. Statements of intermediaries whose payments are held wait. The bank here is a SIMULATOR."
      action={
        pay && (
          <Button icon={Banknote} busy={action.busy} onClick={prepare}>
            Prepare batch
          </Button>
        )
      }
    >
      <ErrorNote error={list.error || (!releasing && action.error)} />
      <DataTable
        rows={list.data}
        loading={list.loading}
        rowKey={(r) => r.ref}
        onRowClick={(r) => setOpen(r)}
        empty="No payment batches"
        emptyDetail="Approve statements, then prepare a batch."
        columns={[
          { key: "ref", label: "Batch" },
          { key: "status", label: "Status", render: (r) => <Badge>{r.status}</Badge> },
          { key: "statementCount", label: "Statements", align: "right" },
          { key: "totalAmount", label: "Control total", align: "right", render: (r) => pula(r.totalAmount) },
          { key: "preparedBy", label: "Prepared by" },
          {
            key: "releasedBy",
            label: "Released by",
            render: (r) => (r.releasedBy ? r.releasedBy + (r.paymentReference ? " · " + r.paymentReference : "") : "—"),
          },
          { key: "bankFileRef", label: "Bank file", render: (r) => r.bankFileRef + " (" + r.provider + ")" },
          {
            key: "act",
            label: "",
            render: (r) => {
              const act = batchRelease(r, profile);
              if (act.hint) return <small className="ws-hint">{act.hint}</small>;
              return (
                act.release && (
                  <Button
                    variant="secondary"
                    busy={action.busy}
                    onClick={(e) => {
                      e.stopPropagation();
                      action.setError("");
                      setReleasing({ batch: r, reference: "" });
                    }}
                  >
                    Release
                  </Button>
                )
              );
            },
          },
        ]}
      />
      {releasing && (
        <Drawer
          title={"Release batch " + releasing.batch.ref}
          description={
            releasing.batch.statementCount +
            " payments · " +
            pula(releasing.batch.totalAmount) +
            ". Every statement in it is marked paid under this reference; sending it again changes nothing."
          }
          onClose={() => setReleasing(null)}
        >
          <FormGrid submitLabel="Release and pay" busy={action.busy} error={action.error} onSubmit={release}>
            <Field label="Bank payment reference" hint="The reference the bank gave this payment file" full>
              <input
                maxLength={60}
                value={releasing.reference}
                onChange={(e) => setReleasing({ ...releasing, reference: e.target.value })}
                required
              />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {open && (
        <Drawer title={"Bank file " + open.bankFileRef} description={open.statementCount + " payments · " + pula(open.totalAmount)} onClose={() => setOpen(null)}>
          <DataTable
            rows={open.lines}
            rowKey={(l) => l.statementRef}
            searchFrom={99}
            empty="No payments"
            columns={[
              { key: "statementRef", label: "Statement" },
              { key: "intermediaryName", label: "Pay to" },
              { key: "bankName", label: "Bank", render: (l) => (l.bankName ? l.bankName + " " + (l.accountMasked || "") + (l.branch ? " · " + l.branch : "") : "No bank details on the agreement") },
              { key: "amount", label: "Amount", align: "right", render: (l) => pula(l.amount) },
              { key: "status", label: "Statement", render: (l) => <Badge>{l.status}</Badge> },
            ]}
          />
        </Drawer>
      )}
    </Panel>
  );
}

// ── agreements (NS-SH06-001/002) ────────────────────────────────────────────────────────────────

function Agreements({ session, notify, profile, intermediaries }) {
  const list = useResource(session, "/distribution/agreements", []);
  const products = useResource(session, "/public/products", []);
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const manage = can(profile, "MANAGE_DISTRIBUTION");
  const names = (products.data || []).map((p) => p.name);
  const save = async () => {
    const done = await action.run(() => request(session, "/distribution/agreements", { method: "POST", body: form }), "Agreement drafted; someone else activates it");
    if (done) {
      setForm(null);
      list.reload();
    }
  };
  const activate = async (a) => {
    const done = await action.run(() => request(session, "/distribution/agreements/" + a.ref + "/activate", { method: "POST" }), "Agreement " + a.ref + " active");
    if (done) list.reload();
  };
  const toggle = (name) =>
    setForm({ ...form, products: form.products.includes(name) ? form.products.filter((p) => p !== name) : [...form.products, name] });
  return (
    <Panel
      title="Agreements"
      subtitle="What each intermediary may sell, the commission clawback period and where commission is paid. Each change is a new version, active once someone else approves it."
      action={
        manage && (
          <Button icon={FileText} onClick={() => setForm({ intermediaryRef: "", products: [], channels: "", clawbackMonths: "12", bankName: "", bankAccount: "", bankBranch: "", effectiveFrom: "", note: "" })}>
            Draft agreement
          </Button>
        )
      }
    >
      <ErrorNote error={list.error || (!form && action.error)} />
      <DataTable
        rows={list.data}
        loading={list.loading}
        rowKey={(r) => r.ref}
        empty="No agreements"
        columns={[
          { key: "ref", label: "Agreement", render: (r) => r.ref + " v" + r.version },
          { key: "intermediaryName", label: "Intermediary" },
          { key: "products", label: "Products", render: (r) => (r.products?.length ? r.products.join(", ") : "All products") },
          { key: "clawbackMonths", label: "Clawback", render: (r) => r.clawbackMonths + " months" },
          { key: "bankName", label: "Paid to", render: (r) => (r.bankName ? r.bankName + " " + (r.accountMasked || "") : "—") },
          { key: "effectiveFrom", label: "From" },
          { key: "status", label: "Status", render: (r) => <Badge>{r.status}</Badge> },
          { key: "createdBy", label: "Drafted / approved", render: (r) => r.createdBy + (r.approvedBy ? " / " + r.approvedBy : "") },
          {
            key: "act",
            label: "",
            render: (r) =>
              r.status === "DRAFT" &&
              manage &&
              (r.createdBy === profile?.username ? (
                <small className="ws-hint">Needs another approver</small>
              ) : (
                <Button variant="secondary" busy={action.busy} onClick={() => activate(r)}>
                  Activate
                </Button>
              )),
          },
        ]}
      />
      {form && (
        <Drawer title="Draft an agreement" description="The next version for the intermediary. Leave products empty for all products." onClose={() => setForm(null)}>
          <FormGrid submitLabel="Save draft" busy={action.busy} error={action.error} onSubmit={save}>
            <Field label="Intermediary">
              <select required value={form.intermediaryRef} onChange={(e) => setForm({ ...form, intermediaryRef: e.target.value })}>
                <option value="">Choose…</option>
                {intermediaries.map((i) => (
                  <option key={i.ref} value={i.ref}>
                    {i.name} ({i.ref})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Clawback period (months)">
              <input type="number" min="0" max="60" required value={form.clawbackMonths} onChange={(e) => setForm({ ...form, clawbackMonths: e.target.value })} />
            </Field>
            <Field label="Bank">
              <input maxLength={60} value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
            </Field>
            <Field label="Account number">
              <input maxLength={60} value={form.bankAccount} onChange={(e) => setForm({ ...form, bankAccount: e.target.value })} />
            </Field>
            <Field label="Branch">
              <input maxLength={60} value={form.bankBranch} onChange={(e) => setForm({ ...form, bankBranch: e.target.value })} />
            </Field>
            <Field label="Effective from" hint="Defaults to today">
              <input type="date" value={form.effectiveFrom} onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })} />
            </Field>
            <div className="form-label full" role="group" aria-label="Products">
              <span>Products it may sell</span>
              <div className="ws-row-actions">
                {names.map((n) => (
                  <label key={n}>
                    <input type="checkbox" checked={form.products.includes(n)} onChange={() => toggle(n)} /> {n}
                  </label>
                ))}
              </div>
            </div>
            <Field label="Note" full>
              <input maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </Panel>
  );
}
