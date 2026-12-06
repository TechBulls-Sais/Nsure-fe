import React, { useState } from "react";
import { Plus } from "lucide-react";
import { request } from "./api";
import { Badge, Button, DataTable, Drawer, ErrorNote, Field, FormGrid, Heading, Panel, Tabs, useAction, useResource } from "./ui/workspace";

// NS-MIG-001 / NS-DAT-001: staged legacy loads and the external identifier cross-reference.
const SAMPLES = {
  CUSTOMER: "legacyId,name,email,phone,dateOfBirth,partyKind\nL-1001,Kagiso Legacy,kagiso.legacy@example.com,+267 71 100 001,1980-02-01,PERSON",
  POLICY: "legacyId,customerLegacyId,product,sumAssured,premium,status,inceptionDate\nP-1001,L-1001,Tap Cover,10000,50,Active,2024-01-01",
  CLAIM: "legacyId,policyLegacyId,claimType,amount,status,eventDate\nC-1001,P-1001,Death,10000,Closed,2025-06-01",
};

/**
 * CSV records (RFC 4180): a quoted field may hold commas, line breaks and doubled quotes ("" for "), so a name such
 * as "Molefe, Kagiso" stays one field.
 */
export function csvRecords(text) {
  const records = [];
  let record = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"' && field.trim() === "") {
      quoted = true;
      field = "";
    } else if (c === ",") {
      record.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (field !== "" || record.length) {
    record.push(field);
    records.push(record);
  }
  return records.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function parseCsv(text) {
  const [head = [], ...lines] = csvRecords(text.trim());
  const keys = head.map((k) => k.trim());
  return lines.map((cells) => Object.fromEntries(keys.map((k, i) => [k, (cells[i] || "").trim()])));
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
    const body = { entityType: form.entityType, sourceSystem: form.sourceSystem, externalBatchId: form.externalBatchId, rows: parseCsv(form.csv) };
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
      subtitle="Customers, policies and claims load through the same checks as a new record. A policy or claim names a customer or policy already mapped. Rows already mapped are skipped."
      action={<Button icon={Plus} onClick={() => setForm({ entityType: "CUSTOMER", sourceSystem: "LEGACY-PAS", externalBatchId: "", csv: SAMPLES.CUSTOMER })}>Stage a file</Button>}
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
          { key: "status", label: "Status", render: (b) => <Badge tone={b.status === "COMMITTED" ? "green" : "amber"}>{b.status}</Badge> },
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
                <option value="CUSTOMER">Customers</option>
                <option value="POLICY">Policies</option>
                <option value="CLAIM">Claims</option>
              </select>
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
              { key: "targetRef", label: "Nsure record", render: (r) => r.targetRef || "—" },
            ]}
          />
        </Drawer>
      )}
    </Panel>
  );
}

function ExternalIds({ session, notify }) {
  const [query, setQuery] = useState({ system: "LEGACY-PAS", externalId: "", entityRef: "" });
  const [rows, setRows] = useState([]);
  const action = useAction(notify);
  const search = async () => {
    if (!query.entityRef.trim() && !(query.system.trim() && query.externalId.trim())) {
      await action.run(async () => {
        throw new Error("Enter a source system and an external id, or an Nsure reference.");
      });
      setRows([]);
      return;
    }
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
