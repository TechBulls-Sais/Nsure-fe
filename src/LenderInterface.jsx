import React, { useState } from "react";
import { KeyRound, Upload } from "lucide-react";
import { request } from "./api";
import { Badge, Button, DataTable, Drawer, ErrorNote, Field, FormGrid, Panel, can, pula, useAction, useResource, when } from "./ui/workspace";

// NS-IL05-004: the lender interface. A lender's own system sends balance and settlement files to the lender API with
// an API key; a lender portal user submits the same files here. Each file is checked whole (records, control total,
// dates, no loan twice) and processed by the system: no staff re-keying. Staff see every file and manage the keys.

const STATUS = { PROCESSED: ["Processed", "green"], REJECTED: ["Rejected: nothing applied", "red"] };
const badge = (s) => {
  const [label, tone] = STATUS[s] || [s];
  return <Badge tone={tone}>{label}</Badge>;
};
const today = () => new Date().toISOString().slice(0, 10);

const fileColumns = (withLender) => [
  { key: "ref", label: "Receipt" },
  ...(withLender ? [{ key: "lenderRef", label: "Lender" }] : []),
  { key: "fileType", label: "File", render: (r) => (r.fileType === "BALANCE" ? "Balances" : "Settlements") + " · " + r.fileReference },
  { key: "channel", label: "Sent by", render: (r) => (r.channel === "API" ? "Lender system (API)" : "Lender portal") + " · " + r.submittedBy },
  { key: "receivedAt", label: "Received", render: (r) => when(r.receivedAt) },
  { key: "effectiveDate", label: "As at", render: (r) => r.effectiveDate || "—" },
  { key: "recordCount", label: "Records", align: "right" },
  { key: "controlTotal", label: "Control total", align: "right", render: (r) => (r.controlTotal == null ? "—" : pula(r.controlTotal)) },
  { key: "status", label: "Status", render: (r) => badge(r.status) },
  {
    key: "outcome",
    label: "Outcome",
    render: (r) =>
      r.status === "REJECTED"
        ? r.rejectionReason
        : r.applied + " applied · " + r.duplicates + " duplicate · " + r.held + " held · " + r.unknown + " unknown",
  },
];

/** The rows of one file and what happened to each. */
function Results({ file }) {
  const rows = Array.isArray(file.results) ? file.results : [];
  return (
    <DataTable
      rows={rows}
      rowKey={(r, i) => i}
      searchFrom={99}
      empty={file.status === "REJECTED" ? "Nothing applied: " + file.rejectionReason : "No row results"}
      columns={[
        { key: "lenderLoanId", label: "Loan id" },
        {
          key: "outcome",
          label: "Outcome",
          render: (r) => <Badge tone={["APPLIED", "SETTLED"].includes(r.outcome) ? "green" : r.outcome === "DUPLICATE" ? undefined : "amber"}>{r.outcome}</Badge>,
        },
        { key: "note", label: "Detail", render: (r) => r.note || "—" },
      ]}
    />
  );
}

/** Staff: every file lenders sent (CreditLife "Lender files" tab), with each file's row outcomes. */
export function LenderFiles({ session }) {
  const files = useResource(session, "/credit/lender-files", []);
  const [open, setOpen] = useState(null);
  return (
    <Panel
      title="Lender files"
      subtitle="Balance and settlement files sent by lenders' systems (API) and lender portal users, checked and processed by the system. A rejected file applied nothing; the lender corrects and sends it again."
    >
      <ErrorNote error={files.error} />
      <DataTable rows={files.data} loading={files.loading} rowKey={(r) => r.ref} onRowClick={setOpen} empty="No lender files yet" columns={fileColumns(true)} />
      {open && (
        <Drawer title={open.ref + " · " + open.fileReference} description={open.lenderRef + " · " + open.message} onClose={() => setOpen(null)}>
          <Results file={open} />
        </Drawer>
      )}
    </Panel>
  );
}

/** Staff: one lender's API keys (issue shows the secret once; revoke stops it at once). */
export function LenderKeys({ session, notify, profile, lenderRef }) {
  const keys = useResource(session, lenderRef ? "/credit/lenders/" + encodeURIComponent(lenderRef) + "/api-keys" : null, []);
  const action = useAction(notify);
  const [issued, setIssued] = useState(null);
  const manage = can(profile, "MANAGE_CREDIT_RULE");
  const issue = async () => {
    const done = await action.run(
      () => request(session, "/credit/lenders/" + encodeURIComponent(lenderRef) + "/api-keys", { method: "POST", body: { label: "Lender system" } }),
      "API key issued",
    );
    if (done) {
      setIssued(done.data);
      keys.reload();
    }
  };
  const revoke = async (keyId) => {
    const done = await action.run(() => request(session, "/credit/api-keys/" + encodeURIComponent(keyId) + "/revoke", { method: "POST" }), "API key revoked");
    if (done) keys.reload();
  };
  return (
    <Panel
      title={"API keys · " + lenderRef}
      subtitle="The lender's own system sends files to POST /api/lender-api/v1/files with the headers X-Lender-Key-Id and X-Lender-Key. Only a hash of the secret is kept."
      action={
        manage && (
          <Button variant="secondary" icon={KeyRound} busy={action.busy} onClick={issue}>
            Issue key
          </Button>
        )
      }
    >
      <ErrorNote error={keys.error || action.error} />
      {issued && (
        <p className="ws-hint">
          <Badge tone="amber">Shown once</Badge> Key id <strong>{issued.keyId}</strong>, secret <code>{issued.secret}</code>. Give it to the lender
          securely; it cannot be shown again.
        </p>
      )}
      <DataTable
        rows={keys.data}
        loading={keys.loading}
        rowKey={(r) => r.keyId}
        searchFrom={99}
        empty="No keys: this lender sends files through the portal only"
        columns={[
          { key: "keyId", label: "Key id" },
          { key: "label", label: "Label" },
          { key: "status", label: "Status", render: (r) => <Badge tone={r.status === "ACTIVE" ? "green" : undefined}>{r.status}</Badge> },
          { key: "createdBy", label: "Issued", render: (r) => r.createdBy + " · " + when(r.createdAt) },
          { key: "lastUsedAt", label: "Last used", render: (r) => (r.lastUsedAt ? when(r.lastUsedAt) : "Never") },
          {
            key: "act",
            label: "",
            render: (r) =>
              manage &&
              r.status === "ACTIVE" && (
                <Button variant="secondary" onClick={() => revoke(r.keyId)}>
                  Revoke
                </Button>
              ),
          },
        ]}
      />
    </Panel>
  );
}

/**
 * Lender portal: send a balance or settlement file (one record per line) and see each file's receipt. The control
 * total is worked out from the lines, as the lender's own system would state it.
 */
export function LenderFileSubmit({ session, notify }) {
  const files = useResource(session, "/ops/portal/lender-files", []);
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const [open, setOpen] = useState(null);
  const records = (form) =>
    String(form.lines || "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const parts = l.split(",").map((x) => x.trim());
        return form.fileType === "BALANCE"
          ? { lenderLoanId: parts[0], effectiveDate: parts[1], balance: parts[2] }
          : { lenderLoanId: parts[0], settlementReference: parts[1], settlementDate: parts[2], settlementAmount: parts[3] };
      });
  const send = async () => {
    const rows = records(form);
    const total = rows.reduce((s, r) => s + Number((form.fileType === "BALANCE" ? r.balance : r.settlementAmount) || 0), 0);
    const done = await action.run(() =>
      request(session, "/ops/portal/lender-files", {
        method: "POST",
        body: {
          fileType: form.fileType,
          fileReference: form.fileReference,
          effectiveDate: form.effectiveDate,
          recordCount: rows.length,
          controlTotal: total.toFixed(2),
          records: rows,
        },
      }),
    );
    if (done) {
      notify(done.data.ref + ": " + done.data.message, done.data.status === "PROCESSED" ? "success" : "error");
      setForm(null);
      setOpen(done.data);
      files.reload();
    } else {
      files.reload();
    }
  };
  return (
    <Panel
      title="Balance and settlement files"
      subtitle="Send your balances or settlements here (or from your own system through the lender API). Each file is checked and processed straight away; the receipt shows what happened to every loan."
      action={
        <Button icon={Upload} onClick={() => setForm({ fileType: "BALANCE", fileReference: "", effectiveDate: today(), lines: "" })}>
          Send a file
        </Button>
      }
    >
      <ErrorNote error={files.error} />
      <DataTable rows={files.data} loading={files.loading} rowKey={(r) => r.ref} onRowClick={setOpen} empty="No files sent yet" columns={fileColumns(false)} />
      {form && (
        <Drawer title="Send a file" description="Nothing is applied if any line fails the checks." onClose={() => setForm(null)}>
          <FormGrid submitLabel="Send" busy={action.busy} error={action.error} onSubmit={send}>
            <Field label="File">
              <select value={form.fileType} onChange={(e) => setForm({ ...form, fileType: e.target.value })}>
                <option value="BALANCE">Balances</option>
                <option value="SETTLEMENT">Early settlements</option>
              </select>
            </Field>
            <Field label="Your file reference">
              <input value={form.fileReference} onChange={(e) => setForm({ ...form, fileReference: e.target.value })} required />
            </Field>
            <Field label="Figures as at">
              <input type="date" value={form.effectiveDate} onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })} required />
            </Field>
            <Field
              label="Records, one per line"
              full
              hint={
                form.fileType === "BALANCE"
                  ? "loan id, balance date, balance — e.g. LSH-1001, " + today() + ", 104000.00"
                  : "loan id, settlement reference, settlement date, amount — e.g. LSH-1001, STL-77, " + today() + ", 98000.00"
              }
            >
              <textarea rows={6} value={form.lines} onChange={(e) => setForm({ ...form, lines: e.target.value })} required />
            </Field>
            <small className="ws-hint full">
              {records(form).length} record(s) · control total{" "}
              {pula(records(form).reduce((s, r) => s + Number((form.fileType === "BALANCE" ? r.balance : r.settlementAmount) || 0), 0))}
            </small>
          </FormGrid>
        </Drawer>
      )}
      {open && (
        <Drawer title={open.ref + " · " + open.fileReference} description={open.message} onClose={() => setOpen(null)}>
          <Results file={open} />
        </Drawer>
      )}
    </Panel>
  );
}
