import React, { useState } from "react";
import { Plus } from "lucide-react";
import { request } from "./api";
import { Badge, Button, DataTable, Drawer, ErrorNote, Field, FormGrid, Heading, Panel, Tabs, useAction, useResource } from "./ui/workspace";

// NS-MIG-001 / NS-DAT-001: staged legacy loads and the external identifier cross-reference.
const SAMPLES = {
  CUSTOMER: "legacyId,name,email,phone,dateOfBirth,partyKind\nL-1001,Kagiso Legacy,kagiso.legacy@example.com,+267 71 100 001,1980-02-01,PERSON",
  POLICY: "legacyId,customerLegacyId,product,sumAssured,premium,status,inceptionDate\nP-1001,L-1001,Tap Cover,10000,50,Active,2024-01-01",
  CLAIM: "legacyId,policyLegacyId,claimType,amount,status,eventDate\nC-1001,P-1001,Death,10000,Closed,2025-06-01",
  POLICY_BALANCE: "legacyId,policyLegacyId,paidToDate,arrearsAmount,suspenseAmount\nOB-1001,P-1001,2026-10-31,100.00,0.00",
  PREMIUM_SCHEDULE: "legacyId,policyLegacyId,periodStart,periodEnd,dueDate,amount,status\nI-1001,P-1001,2026-10-01,2026-10-31,2026-10-01,50.00,PAID\nI-1002,P-1001,2026-11-01,2026-11-30,2026-11-01,50.00,DUE",
  COVER_HISTORY: "legacyId,policyLegacyId,coverStatus,contractStatus,startedOn,endedOn,reason\nCV-1001,P-1001,IN_COVER,Active,2024-01-01,,Legacy cover from inception",
  BENEFIT_COUNTER: "legacyId,policyLegacyId,lifeKey,usedAmount\nBC-1001,P-1001,PRINCIPAL,2500.00",
  // A scheme carries its categories, so it is given as JSON rows.
  SCHEME: JSON.stringify(
    [
      {
        legacyId: "S-1001",
        name: "Legacy Mining Co",
        sector: "Mining",
        inceptionDate: "2026-01-01",
        renewalDate: "2027-01-01",
        categories: [{ code: "ALL", name: "All staff", benefitBasis: "SALARY_MULTIPLE", salaryMultiple: 3, freeCoverLimit: 1000000, ratePerMille: 2.5, minEntryAge: 18, maxEntryAge: 65 }],
      },
    ],
    null,
    2,
  ),
  MEMBER: "legacyId,schemeLegacyId,categoryCode,memberKey,firstName,lastName,dateOfBirth,joinDate,salary,coverAmount\nM-1001,S-1001,ALL,E001,Kabo,Sello,1980-03-01,2026-01-01,50000.00,150000.00",
};

const TYPES = [
  ["CUSTOMER", "Customers"],
  ["POLICY", "Policies"],
  ["CLAIM", "Claims"],
  ["POLICY_BALANCE", "Opening balances (paid-to, arrears, suspense)"],
  ["PREMIUM_SCHEDULE", "Premium schedules (instalments)"],
  ["COVER_HISTORY", "Cover history"],
  ["BENEFIT_COUNTER", "Benefit counters (amounts used)"],
  ["SCHEME", "Group schemes"],
  ["MEMBER", "Scheme members"],
];

function parseCsv(text) {
  if (text.trim().startsWith("[")) return JSON.parse(text);
  const [head, ...lines] = text.trim().split(/\r?\n/);
  const keys = head.split(",").map((k) => k.trim());
  return lines.filter((l) => l.trim()).map((l) => {
    const cells = l.split(",");
    return Object.fromEntries(keys.map((k, i) => [k, (cells[i] || "").trim()]));
  });
}

export default function Migration({ session, notify, profile }) {
  const [tab, setTab] = useState("batches");
  return (
    <>
      <Heading
        eyebrow="DATA MIGRATION"
        title="Migration and legacy identifiers"
        subtitle="A legacy file is staged and checked row by row (the rehearsal), committed by someone else, and reconciled. A legacy number always maps to one Nsure record."
      />
      <Tabs value={tab} onChange={setTab} tabs={[["batches", "Load batches"], ["ids", "External identifiers"]]} />
      {tab === "batches" ? <Batches session={session} notify={notify} profile={profile} /> : <ExternalIds session={session} notify={notify} />}
    </>
  );
}

function Batches({ session, notify, profile }) {
  const list = useResource(session, "/migration/batches", []);
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const [open, setOpen] = useState(null);
  const show = async (ref) => {
    const r = await action.run(() => request(session, `/migration/batches/${ref}`));
    if (r) setOpen(r.data);
  };
  const stage = async () => {
    let rows;
    try {
      rows = parseCsv(form.csv);
    } catch (e) {
      notify?.("The file is neither CSV nor a JSON array of rows: " + e.message, "error");
      return;
    }
    const control = {};
    if (form.rowCount !== "") control.rowCount = Number(form.rowCount);
    if (form.total !== "") control.total = form.total;
    const body = { entityType: form.entityType, sourceSystem: form.sourceSystem, externalBatchId: form.externalBatchId, control, rows };
    const r = await action.run(() => request(session, "/migration/batches", { method: "POST", body }), "Batch staged: nothing is live until it is committed");
    if (r) {
      setForm(null);
      list.reload();
      setOpen(r.data);
    }
  };
  const commit = async () => {
    const r = await action.run(() => request(session, `/migration/batches/${open.ref}/commit`, { method: "POST" }), "Batch committed");
    if (r) {
      setOpen(r.data);
      list.reload();
    }
  };
  const rec = (b) => b.reconciliation || {};
  return (
    <Panel
      title="Load batches"
      subtitle="Customers, policies, claims, opening balances, premium schedules, cover history, benefit counters, schemes and members load through the same checks as a new record. Each file declares its control record (rows and money total); a file that does not add up is never loaded, and the loaded total must reconcile."
      action={<Button icon={Plus} onClick={() => setForm({ entityType: "CUSTOMER", sourceSystem: "LEGACY-PAS", externalBatchId: "", csv: SAMPLES.CUSTOMER, rowCount: "", total: "" })}>Stage a file</Button>}
    >
      <ErrorNote error={list.error} />
      <DataTable
        rows={list.data}
        loading={list.loading}
        rowKey={(b) => b.ref}
        onRowClick={(b) => show(b.ref)}
        empty="No migration batches"
        columns={[
          { key: "ref", label: "Batch", render: (b) => <span className="ws-mono">{b.ref}</span> },
          { key: "sourceSystem", label: "Source" },
          { key: "externalBatchId", label: "Source batch" },
          { key: "entityType", label: "Holds" },
          { key: "status", label: "Status", render: (b) => <Badge tone={b.status === "COMMITTED" ? "green" : b.status === "CONTROL_BREAK" ? "red" : "amber"}>{b.status.replace("_", " ")}</Badge> },
          { key: "rows", label: "Rows", align: "right", render: (b) => rec(b).sourceRows },
          { key: "load", label: "To load / loaded", align: "right", render: (b) => (b.status === "COMMITTED" ? rec(b).loaded : rec(b).wouldLoad) },
          { key: "rejected", label: "Rejected", align: "right", render: (b) => rec(b).rejected },
          { key: "stagedBy", label: "Staged by" },
        ]}
      />
      {form && (
        <Drawer title="Stage a legacy file" description="Customers, then the policies that name them, then the claims that name those policies." size="lg" onClose={() => setForm(null)}>
          <FormGrid submitLabel="Stage and check" busy={action.busy} error={action.error} onSubmit={stage}>
            <Field label="What the file holds">
              <select value={form.entityType} onChange={(e) => setForm({ ...form, entityType: e.target.value, csv: SAMPLES[e.target.value] })}>
                {TYPES.map(([k, l]) => (
                  <option key={k} value={k}>{l}</option>
                ))}
              </select>
            </Field>
            <Field label="Control record: rows" hint="As declared by the legacy extract">
              <input type="number" min="0" value={form.rowCount} onChange={(e) => setForm({ ...form, rowCount: e.target.value })} />
            </Field>
            <Field label="Control record: money total" hint="Premium, amount, arrears + suspense, cover or amount used, by file type">
              <input inputMode="decimal" value={form.total} onChange={(e) => setForm({ ...form, total: e.target.value })} />
            </Field>
            <Field label="Source system">
              <input value={form.sourceSystem} onChange={(e) => setForm({ ...form, sourceSystem: e.target.value })} required />
            </Field>
            <Field label="Source batch id">
              <input value={form.externalBatchId} onChange={(e) => setForm({ ...form, externalBatchId: e.target.value })} required />
            </Field>
            <Field label="File" full>
              <textarea rows={10} value={form.csv} onChange={(e) => setForm({ ...form, csv: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {open && (
        <Drawer title={open.ref + " · " + open.status} description={open.sourceSystem + " " + open.externalBatchId + " · staged by " + open.stagedBy} size="lg" onClose={() => setOpen(null)}>
          <ErrorNote error={action.error} />
          <p>
            {rec(open).sourceRows} rows: {open.status === "COMMITTED"
              ? `${rec(open).loaded} loaded, ${rec(open).skipped} already present, ${rec(open).rejected} rejected — ${rec(open).balanced ? "reconciled" : "does not reconcile"}`
              : `${rec(open).wouldLoad} would load, ${rec(open).alreadyMapped} already mapped, ${rec(open).rejected} rejected`}
          </p>
          {rec(open).controlTotals && <ControlTotals c={rec(open).controlTotals} committed={open.status === "COMMITTED"} />}
          {open.status === "CONTROL_BREAK" && <p className="ws-hint">The file does not match its own control record, so it cannot be committed. Correct the extract and stage it again under a new batch id.</p>}
          {open.status === "STAGED" && open.stagedBy !== profile?.username && (
            <Button busy={action.busy} onClick={commit}>Commit batch</Button>
          )}
          {open.status === "STAGED" && open.stagedBy === profile?.username && <p className="ws-hint">Someone other than you commits this batch.</p>}
          <DataTable
            rows={open.rows || []}
            rowKey={(r) => r.lineNo}
            searchFrom={50}
            columns={[
              { key: "lineNo", label: "Line", align: "right" },
              { key: "legacyId", label: "Legacy id" },
              { key: "status", label: "Status", render: (r) => <Badge tone={r.status === "INVALID" ? "red" : r.status === "LOADED" ? "green" : "blue"}>{r.status.replace("_", " ")}</Badge> },
              { key: "error", label: "Problem", render: (r) => r.error || "—" },
              { key: "amount", label: "Amount", align: "right", render: (r) => r.amount ?? "—" },
              { key: "loadedAmount", label: "Loaded", align: "right", render: (r) => r.loadedAmount ?? "—" },
              { key: "targetRef", label: "Nsure record", render: (r) => r.targetRef || "—" },
            ]}
          />
        </Drawer>
      )}
    </Panel>
  );
}

/** NS-MIG-001: the batch's financial control totals: declared, in the extract, loaded, and whether they balance. */
function ControlTotals({ c, committed }) {
  const yes = (v) => (v == null ? "—" : v ? "yes" : "no");
  const items = [
    ["Control field", c.field || "row count only"],
    ["Rows declared / in file", `${c.declaredRowCount ?? "—"} / ${c.sourceRowCount}`],
  ];
  if (c.field) {
    items.push(["Declared total", c.declaredTotal ?? "—"], ["Extract total", c.extractTotal], ["Matches declared", yes(c.extractMatchesDeclared)], ["Rejected rows total", c.rejectedTotal]);
    if (committed) items.push(["Loaded rows total", c.loadedRowsTotal], ["Loaded in Nsure", c.loadedTotal], ["Difference", c.loadedDifference], ["Already present", c.skippedTotal]);
    else items.push(["Would load", c.wouldLoadTotal]);
  }
  items.push(["Balanced", yes(c.balanced)]);
  return (
    <div className="detail-grid">
      {items.map(([k, v]) => (
        <div className="detail-item" key={k}>
          <small>{k}</small>
          <strong>{String(v)}</strong>
        </div>
      ))}
    </div>
  );
}

function ExternalIds({ session, notify }) {
  const [query, setQuery] = useState({ system: "LEGACY-PAS", externalId: "", entityRef: "" });
  const [rows, setRows] = useState([]);
  const action = useAction(notify);
  const search = async () => {
    const params = query.entityRef
      ? "entityRef=" + encodeURIComponent(query.entityRef)
      : "system=" + encodeURIComponent(query.system) + "&externalId=" + encodeURIComponent(query.externalId);
    const r = await action.run(() => request(session, "/migration/external-ids?" + params));
    if (r) setRows(r.data);
  };
  return (
    <Panel title="External identifier lookup" subtitle="Find the Nsure record a legacy or partner identifier maps to, or every identifier a record has.">
      <FormGrid submitLabel="Look up" busy={action.busy} error={action.error} onSubmit={search}>
        <Field label="Source system">
          <input value={query.system} onChange={(e) => setQuery({ ...query, system: e.target.value })} />
        </Field>
        <Field label="External id">
          <input value={query.externalId} onChange={(e) => setQuery({ ...query, externalId: e.target.value })} />
        </Field>
        <Field label="…or Nsure reference">
          <input value={query.entityRef} onChange={(e) => setQuery({ ...query, entityRef: e.target.value })} />
        </Field>
      </FormGrid>
      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        searchFrom={99}
        empty="No identifiers found"
        columns={[
          { key: "sourceSystem", label: "System" },
          { key: "entityType", label: "Type" },
          { key: "externalId", label: "External id" },
          { key: "entityRef", label: "Nsure record" },
          { key: "origin", label: "From" },
          { key: "recordedBy", label: "By" },
        ]}
      />
    </Panel>
  );
}
