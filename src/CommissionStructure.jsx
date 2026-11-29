import React, { useState } from "react";
import { BadgeCheck, FileText, Plus, Scale, Users } from "lucide-react";
import { fetchFile, request, uploadFile } from "./api";
import {
  Badge,
  Button,
  DataTable,
  Drawer,
  ErrorNote,
  Field,
  FormGrid,
  Panel,
  Stat,
  can,
  pula,
  useAction,
  useResource,
} from "./ui/workspace";

// SH06 commission structure (NS-SH06-001/004/006, RFP-PERS): licence and appointment evidence, the downline, commission
// splits, overrides within the maximum permitted total, persistency terms and runs, and the reconciliation of the
// commission ledger to the subledger and the (simulated) bank.

const today = () => new Date().toISOString().slice(0, 10);
const pct = (v) => (v === null || v === undefined || v === "" ? "—" : Number(v).toFixed(2) + "%");

// ── licence and appointment evidence, downline (in the intermediary drawer) ─────────────────────

export function IntermediaryEvidence({ session, notify, profile, intermediary }) {
  const ref = intermediary.ref;
  const evidence = useResource(session, "/distribution/intermediaries/" + encodeURIComponent(ref) + "/licence-evidence", null);
  const downline = useResource(session, "/distribution/intermediaries/" + encodeURIComponent(ref) + "/downline", []);
  const action = useAction(notify);
  const manage = can(profile, "MANAGE_DISTRIBUTION");
  const [form, setForm] = useState({ kind: "LICENCE", referenceNo: "", issuedOn: "", expiresOn: "", file: null });

  const upload = async () => {
    const done = await action.run(
      () =>
        uploadFile(session, "/distribution/intermediaries/" + encodeURIComponent(ref) + "/licence-evidence", form.file, {
          kind: form.kind,
          referenceNo: form.referenceNo,
          issuedOn: form.issuedOn,
          expiresOn: form.expiresOn,
        }),
      "Evidence uploaded; someone else verifies it",
    );
    if (done) {
      evidence.setData(done.data);
      setForm({ kind: "LICENCE", referenceNo: "", issuedOn: "", expiresOn: "", file: null });
    }
  };
  const decide = async (doc, verify) => {
    const note = verify ? "" : window.prompt("Why is this evidence rejected?") || "";
    if (!verify && note.trim().length < 5) return;
    const done = await action.run(
      () =>
        request(session, "/distribution/licence-evidence/" + doc.id + "/" + (verify ? "verify" : "reject"), {
          method: "POST",
          body: verify ? {} : { note },
        }),
      verify ? "Evidence verified" : "Evidence rejected",
    );
    if (done) evidence.setData(done.data);
  };
  const open = async (doc) => {
    try {
      const blob = await fetchFile(session, "/distribution/licence-evidence/" + doc.id + "/file");
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
    } catch (e) {
      notify?.(e.message, "error");
    }
  };
  const status = evidence.data?.evidenceStatus;

  return (
    <>
      <h3 className="section-title">Licence and appointment evidence</h3>
      <p className="ws-hint">
        Evidence status:{" "}
        <Badge tone={status === "CURRENT" ? "green" : "amber"}>{status || "…"}</Badge> · files are not malware-scanned (no
        scanner is connected); a second person checks each against the regulator's register before it counts.
      </p>
      <ErrorNote error={evidence.error || action.error} />
      <DataTable
        rows={evidence.data?.documents || []}
        loading={evidence.loading}
        rowKey={(d) => d.id}
        searchFrom={99}
        empty="No evidence on file"
        columns={[
          { key: "kind", label: "Kind" },
          { key: "referenceNo", label: "Reference", render: (d) => d.referenceNo || "—" },
          { key: "expiresOn", label: "Expires", render: (d) => d.expiresOn || "—" },
          { key: "status", label: "Status", render: (d) => <Badge>{d.status}</Badge> },
          { key: "uploadedBy", label: "Uploaded by" },
          {
            key: "act",
            label: "",
            render: (d) => (
              <span className="ws-actions">
                <Button variant="secondary" icon={FileText} onClick={() => open(d)}>
                  Open
                </Button>
                {manage && d.status === "PENDING" && d.uploadedBy !== profile?.username && (
                  <>
                    <Button variant="secondary" icon={BadgeCheck} busy={action.busy} onClick={() => decide(d, true)}>
                      Verify
                    </Button>
                    <Button variant="secondary" busy={action.busy} onClick={() => decide(d, false)}>
                      Reject
                    </Button>
                  </>
                )}
              </span>
            ),
          },
        ]}
      />
      {manage && (
        <FormGrid submitLabel="Upload evidence" busy={action.busy} onSubmit={upload}>
          <Field label="Kind">
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
              <option value="LICENCE">Licence</option>
              <option value="APPOINTMENT">Appointment letter</option>
              <option value="FIT_AND_PROPER">Fit and proper</option>
              <option value="INDEMNITY_COVER">Indemnity cover</option>
            </select>
          </Field>
          <Field label="Reference" hint="Optional">
            <input value={form.referenceNo} onChange={(e) => setForm({ ...form, referenceNo: e.target.value })} />
          </Field>
          <Field label="Issued on" hint="Optional">
            <input type="date" value={form.issuedOn} onChange={(e) => setForm({ ...form, issuedOn: e.target.value })} />
          </Field>
          <Field label="Expires on" hint="A verified appointment letter moves the appointment expiry">
            <input type="date" value={form.expiresOn} onChange={(e) => setForm({ ...form, expiresOn: e.target.value })} />
          </Field>
          <Field label="File (PDF, PNG or JPEG, up to 5 MB)" full>
            <input
              type="file"
              accept="application/pdf,image/png,image/jpeg"
              onChange={(e) => setForm({ ...form, file: e.target.files?.[0] || null })}
              required
            />
          </Field>
        </FormGrid>
      )}
      <h3 className="section-title">
        <Users size={16} /> Downline
      </h3>
      <DataTable
        rows={downline.data}
        loading={downline.loading}
        rowKey={(d) => d.ref}
        searchFrom={99}
        empty="No intermediaries report to this one"
        columns={[
          { key: "ref", label: "Ref" },
          { key: "name", label: "Name" },
          { key: "level", label: "Level" },
          { key: "depth", label: "Depth", align: "right" },
          { key: "status", label: "Status", render: (d) => <Badge>{d.status}</Badge> },
          { key: "openPolicies", label: "Policies", align: "right" },
          { key: "commissionAccrued", label: "Their commission", align: "right", render: (d) => pula(d.commissionAccrued) },
          { key: "overrideEarned", label: "Override earned", align: "right", render: (d) => pula(d.overrideEarned) },
        ]}
      />
    </>
  );
}

// ── commission splits (NS-SH06-004) ─────────────────────────────────────────────────────────────

export function CommissionSplits({ session, notify, profile, intermediaries }) {
  const [policyRef, setPolicyRef] = useState("");
  const [loaded, setLoaded] = useState(null);
  const [shares, setShares] = useState([{ intermediaryRef: "", percent: "" }]);
  const [effectiveFrom, setEffectiveFrom] = useState(today());
  const action = useAction(notify);
  const manage = can(profile, "MANAGE_DISTRIBUTION");
  const total = shares.reduce((s, x) => s + Number(x.percent || 0), 0);

  const load = async () => {
    const done = await action.run(() =>
      request(session, "/distribution/policies/" + encodeURIComponent(policyRef.trim()) + "/commission-splits"),
    );
    if (done) setLoaded({ policyRef: policyRef.trim(), rows: done.data });
  };
  const save = async () => {
    const body = {
      policyRef: loaded?.policyRef || policyRef.trim(),
      effectiveFrom,
      shares: shares.filter((s) => s.intermediaryRef).map((s) => ({ ...s, percent: Number(s.percent) })),
    };
    const done = await action.run(
      () => request(session, "/distribution/commission-splits", { method: "POST", body }),
      "Commission split saved",
    );
    if (done) setLoaded({ policyRef: body.policyRef, rows: done.data });
  };
  return (
    <Panel
      title="Commission splits"
      subtitle="Share one policy's commission between intermediaries from a date. Shares must total 100%; each share accrues its own line, and overrides follow each sharer's hierarchy."
    >
      <ErrorNote error={action.error} />
      <FormGrid submitLabel="Show splits" busy={action.busy} onSubmit={load}>
        <Field label="Policy">
          <input value={policyRef} onChange={(e) => setPolicyRef(e.target.value)} placeholder="POL-…" required />
        </Field>
      </FormGrid>
      {loaded && (
        <>
          <DataTable
            rows={loaded.rows}
            rowKey={(r) => r.intermediaryRef}
            searchFrom={99}
            empty={"No split on " + loaded.policyRef + ": the assigned intermediary earns it all"}
            columns={[
              { key: "intermediaryRef", label: "Intermediary" },
              { key: "percent", label: "Share", align: "right", render: (r) => pct(r.percent) },
            ]}
          />
          {manage && (
            <FormGrid
              submitLabel={"Save split (" + total.toFixed(2) + "%)"}
              busy={action.busy}
              onSubmit={save}
              extra={
                <Button variant="secondary" icon={Plus} onClick={() => setShares([...shares, { intermediaryRef: "", percent: "" }])}>
                  Add share
                </Button>
              }
            >
              <Field label="Effective from">
                <input type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} required />
              </Field>
              {shares.map((s, i) => (
                <React.Fragment key={i}>
                  <Field label={"Share " + (i + 1) + " intermediary"}>
                    <select
                      value={s.intermediaryRef}
                      onChange={(e) => setShares(shares.map((x, j) => (j === i ? { ...x, intermediaryRef: e.target.value } : x)))}
                    >
                      <option value="">Choose</option>
                      {intermediaries.map((it) => (
                        <option key={it.ref} value={it.ref}>
                          {it.name} ({it.ref})
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Percent">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={s.percent}
                      onChange={(e) => setShares(shares.map((x, j) => (j === i ? { ...x, percent: e.target.value } : x)))}
                    />
                  </Field>
                </React.Fragment>
              ))}
              <Field label="Total" full>
                <Badge tone={Math.abs(total - 100) < 0.001 ? "green" : "amber"}>{total.toFixed(2)}% of 100%</Badge>
              </Field>
            </FormGrid>
          )}
        </>
      )}
    </Panel>
  );
}

// ── overrides (NS-SH06-004) ─────────────────────────────────────────────────────────────────────

export function Overrides({ session, notify, profile, intermediaries }) {
  const list = useResource(session, "/distribution/overrides", null);
  const products = useResource(session, "/public/products", []);
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const manage = can(profile, "MANAGE_DISTRIBUTION");
  const save = async () => {
    const body = { ...form };
    if (!body.product) delete body.product;
    const done = await action.run(
      () => request(session, "/distribution/overrides", { method: "POST", body }),
      "Override proposed; someone else approves it",
    );
    if (done) {
      setForm(null);
      list.reload();
    }
  };
  const decide = async (o, approve) => {
    const note = approve ? "" : window.prompt("Why is the override rejected?") || "";
    if (!approve && note.trim().length < 5) return;
    const done = await action.run(
      () =>
        request(session, "/distribution/overrides/" + o.recordRef + "/" + (approve ? "approve" : "reject"), {
          method: "POST",
          body: approve ? {} : { note },
        }),
      approve ? "Override approved" : "Override rejected",
    );
    if (done) list.reload();
  };
  return (
    <>
      <div className="stat-grid">
        <Stat label="Maximum initial total" value={pct(list.data?.maxInitialPercent)} note="rate + overrides (demo, D08)" />
        <Stat label="Maximum renewal total" value={pct(list.data?.maxRenewalPercent)} tone="blue" note="rate + overrides (demo, D08)" />
      </div>
      {form && (
        <Drawer title="Propose an override" description="Paid to an upline intermediary on its downline's business." onClose={() => setForm(null)}>
          <FormGrid submitLabel="Propose" busy={action.busy} error={action.error} onSubmit={save}>
            <Field label="Upline intermediary">
              <select value={form.intermediaryRef} onChange={(e) => setForm({ ...form, intermediaryRef: e.target.value })} required>
                <option value="">Choose</option>
                {intermediaries.map((i) => (
                  <option key={i.ref} value={i.ref}>
                    {i.name} ({i.ref}) · {i.level || "STANDARD"}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Product" hint="Empty: every product">
              <select value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })}>
                <option value="">All products</option>
                {(products.data || []).map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Basis">
              <select value={form.basis} onChange={(e) => setForm({ ...form, basis: e.target.value })}>
                <option value="INITIAL">Initial commission</option>
                <option value="RENEWAL">Renewal commission</option>
                <option value="BOTH">Both</option>
              </select>
            </Field>
            <Field label="Override rate (% of premium)">
              <input type="number" min="0" max="100" step="0.01" value={form.ratePercent} onChange={(e) => setForm({ ...form, ratePercent: e.target.value })} required />
            </Field>
            <Field label="Effective from">
              <input type="date" value={form.effectiveFrom} onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })} required />
            </Field>
            <Field label="Reason" full>
              <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required minLength={5} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      <Panel
        title="Overrides"
        subtitle="Approved by someone other than the proposer, and only if the highest rate in force plus every override in the chain stays within the maximum permitted total. Accruals that would exceed it go to the exception queue instead."
        action={
          manage && (
            <Button icon={Plus} onClick={() => setForm({ intermediaryRef: "", product: "", basis: "INITIAL", ratePercent: "", effectiveFrom: today(), reason: "" })}>
              Propose override
            </Button>
          )
        }
      >
        <ErrorNote error={list.error || action.error} />
        <DataTable
          rows={list.data?.overrides || []}
          loading={list.loading}
          rowKey={(o) => o.recordRef}
          empty="No overrides"
          columns={[
            { key: "recordRef", label: "Ref" },
            { key: "intermediaryName", label: "Upline", render: (o) => (o.intermediaryName || "") + " (" + o.intermediaryRef + ")" },
            { key: "product", label: "Product", render: (o) => o.product || "All" },
            { key: "basis", label: "Basis" },
            { key: "ratePercent", label: "Rate", align: "right", render: (o) => pct(o.ratePercent) },
            { key: "effectiveFrom", label: "From" },
            { key: "status", label: "Status", render: (o) => <Badge>{o.status}</Badge> },
            { key: "proposedBy", label: "Proposed by" },
            {
              key: "act",
              label: "",
              render: (o) =>
                manage &&
                o.status === "PROPOSED" &&
                (o.proposedBy === profile?.username ? (
                  <small className="ws-hint">Needs another person</small>
                ) : (
                  <span className="ws-actions">
                    <Button variant="secondary" busy={action.busy} onClick={() => decide(o, true)}>
                      Approve
                    </Button>
                    <Button variant="secondary" busy={action.busy} onClick={() => decide(o, false)}>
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

// ── persistency (RFP-PERS) ──────────────────────────────────────────────────────────────────────

export function Persistency({ session, notify, profile }) {
  const data = useResource(session, "/distribution/persistency", null);
  const action = useAction(notify);
  const [terms, setTerms] = useState(null);
  const [open, setOpen] = useState(null);
  const manage = can(profile, "MANAGE_DISTRIBUTION");
  const pay = can(profile, "PAY_COMMISSION");
  const approved = (data.data?.terms || []).find((t) => t.status === "APPROVED");

  const run = async () => {
    const done = await action.run(
      () => request(session, "/distribution/persistency/runs", { method: "POST", body: {} }),
      "Persistency measured; someone else posts it",
    );
    if (done) {
      setOpen(done.data);
      data.reload();
    }
  };
  const post = async (r) => {
    const done = await action.run(
      () => request(session, "/distribution/persistency/runs/" + r.recordRef + "/post", { method: "POST" }),
      "Bonus and clawback lines posted to the commission ledger",
    );
    if (done) {
      setOpen(done.data);
      data.reload();
    }
  };
  const propose = async () => {
    const done = await action.run(
      () => request(session, "/distribution/persistency/terms", { method: "POST", body: terms }),
      "Terms proposed; someone else approves them",
    );
    if (done) {
      setTerms(null);
      data.reload();
    }
  };
  const approve = async (t) => {
    const done = await action.run(
      () => request(session, "/distribution/persistency/terms/" + t.versionNo + "/approve", { method: "POST" }),
      "Terms approved",
    );
    if (done) data.reload();
  };
  return (
    <>
      <div className="stat-grid">
        <Stat label="Terms in force" value={approved ? "v" + approved.versionNo : "None"} note={approved ? approved.measureMonths + "-month persistency" : "Needs approved terms"} />
        <Stat label="Bonus at or above" value={pct(approved?.bonusThresholdPercent)} note={approved ? pct(approved.bonusPercent) + " of initial commission" : ""} tone="green" />
        <Stat label="Clawback below" value={pct(approved?.clawbackThresholdPercent)} note={approved ? pct(approved.clawbackPercent) + " of initial commission" : ""} tone="amber" />
      </div>
      {terms && (
        <Drawer title="Propose persistency terms" description="DEMO terms stand in for decision D08. Someone else approves them." onClose={() => setTerms(null)}>
          <FormGrid submitLabel="Propose" busy={action.busy} error={action.error} onSubmit={propose}>
            {[
              ["measureMonths", "Measured at (months)"],
              ["cohortMonths", "Cohort length (months)"],
              ["minPolicies", "Minimum policies"],
              ["bonusThresholdPercent", "Bonus at or above (%)"],
              ["bonusPercent", "Bonus (% of initial commission)"],
              ["clawbackThresholdPercent", "Clawback below (%)"],
              ["clawbackPercent", "Clawback (% of initial commission)"],
            ].map(([key, label]) => (
              <Field key={key} label={label}>
                <input type="number" min="0" step="0.01" value={terms[key]} onChange={(e) => setTerms({ ...terms, [key]: e.target.value })} required />
              </Field>
            ))}
            <Field label="Note" full>
              <input value={terms.note} onChange={(e) => setTerms({ ...terms, note: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      <Panel
        title="Persistency terms"
        subtitle="13-month persistency of the policies each intermediary wrote in the cohort year: a bonus or a clawback as a share of the initial commission earned on them."
        action={
          manage && (
            <Button
              icon={Plus}
              variant="secondary"
              onClick={() =>
                setTerms({
                  measureMonths: 13,
                  cohortMonths: 12,
                  minPolicies: 1,
                  bonusThresholdPercent: approved?.bonusThresholdPercent ?? 85,
                  bonusPercent: approved?.bonusPercent ?? 10,
                  clawbackThresholdPercent: approved?.clawbackThresholdPercent ?? 60,
                  clawbackPercent: approved?.clawbackPercent ?? 15,
                  note: "",
                })
              }
            >
              Propose terms
            </Button>
          )
        }
      >
        <ErrorNote error={data.error || action.error} />
        <DataTable
          rows={data.data?.terms || []}
          loading={data.loading}
          rowKey={(t) => t.versionNo}
          searchFrom={99}
          empty="No terms"
          columns={[
            { key: "versionNo", label: "Version" },
            { key: "measureMonths", label: "Months", align: "right" },
            { key: "bonusThresholdPercent", label: "Bonus at", align: "right", render: (t) => pct(t.bonusThresholdPercent) },
            { key: "bonusPercent", label: "Bonus", align: "right", render: (t) => pct(t.bonusPercent) },
            { key: "clawbackThresholdPercent", label: "Clawback below", align: "right", render: (t) => pct(t.clawbackThresholdPercent) },
            { key: "clawbackPercent", label: "Clawback", align: "right", render: (t) => pct(t.clawbackPercent) },
            { key: "status", label: "Status", render: (t) => <Badge>{t.status}</Badge> },
            { key: "approvedBy", label: "Approved by", render: (t) => t.approvedBy || "—" },
            {
              key: "act",
              label: "",
              render: (t) =>
                manage &&
                t.status === "PROPOSED" &&
                t.proposedBy !== profile?.username && (
                  <Button variant="secondary" busy={action.busy} onClick={() => approve(t)}>
                    Approve
                  </Button>
                ),
            },
          ]}
        />
      </Panel>
      <Panel
        title="Persistency runs"
        subtitle="A run measures every intermediary; nothing is paid or clawed back until someone else posts it."
        action={
          manage && (
            <Button icon={Scale} busy={action.busy} onClick={run}>
              Measure persistency
            </Button>
          )
        }
      >
        <DataTable
          rows={data.data?.runs || []}
          loading={data.loading}
          rowKey={(r) => r.recordRef}
          onRowClick={setOpen}
          empty="No runs yet"
          columns={[
            { key: "recordRef", label: "Run" },
            { key: "asOf", label: "As of" },
            { key: "cohortFrom", label: "Cohort", render: (r) => r.cohortFrom + " – " + r.cohortTo },
            { key: "termsVersion", label: "Terms", render: (r) => "v" + r.termsVersion },
            { key: "status", label: "Status", render: (r) => <Badge>{r.status}</Badge> },
            { key: "runBy", label: "Run by" },
            {
              key: "act",
              label: "",
              render: (r) =>
                pay &&
                r.status === "CALCULATED" &&
                (r.runBy === profile?.username ? (
                  <small className="ws-hint">Needs another person to post</small>
                ) : (
                  <Button
                    variant="secondary"
                    busy={action.busy}
                    onClick={(e) => {
                      e.stopPropagation();
                      post(r);
                    }}
                  >
                    Post
                  </Button>
                )),
            },
          ]}
        />
      </Panel>
      {open && (
        <Drawer title={"Persistency run " + open.recordRef} description={"Cohort " + open.cohortFrom + " – " + open.cohortTo + " · " + open.status} onClose={() => setOpen(null)}>
          <DataTable
            rows={open.measures}
            rowKey={(m) => m.intermediaryRef}
            searchFrom={99}
            empty="No intermediary wrote business in the cohort"
            columns={[
              { key: "intermediaryRef", label: "Intermediary", render: (m) => (m.intermediaryName ? m.intermediaryName + " " : "") + m.intermediaryRef },
              { key: "issuedCount", label: "Issued", align: "right" },
              { key: "inForceCount", label: "Persisting", align: "right" },
              { key: "persistencyPercent", label: "Persistency", align: "right", render: (m) => pct(m.persistencyPercent) },
              { key: "outcome", label: "Outcome", render: (m) => <Badge tone={m.outcome === "BONUS" ? "green" : m.outcome === "CLAWBACK" ? "amber" : undefined}>{m.outcome}</Badge> },
              { key: "adjustmentAmount", label: "Adjustment", align: "right", render: (m) => pula(m.adjustmentAmount) },
              { key: "commissionRef", label: "Ledger line", render: (m) => m.commissionRef || "—" },
            ]}
          />
        </Drawer>
      )}
    </>
  );
}

// ── reconciliation (NS-SH06-006) ────────────────────────────────────────────────────────────────

export function Reconciliation({ session }) {
  const [range, setRange] = useState({ from: "", to: "" });
  const query = "/distribution/reconciliation" + (range.from || range.to ? "?from=" + (range.from || "") + "&to=" + (range.to || "") : "");
  const recon = useResource(session, query, null);
  const r = recon.data;
  return (
    <>
      <div className="stat-grid">
        <Stat label="Ledger accrued" value={pula(r?.ledgerAccrued)} note={"journals " + pula(r?.journalAccrued)} loading={recon.loading} />
        <Stat label="Ledger clawed back" value={pula(r?.ledgerReversed)} note={"journals " + pula(r?.journalReversed)} tone="blue" loading={recon.loading} />
        <Stat label="Lines matched" value={r?.matchedLines ?? "—"} tone="green" loading={recon.loading} />
        <Stat label="Breaks" value={r?.breaks?.length ?? "—"} tone={r?.breaks?.length ? "amber" : "green"} note={r?.reconciled ? "Reconciled" : "Investigate"} loading={recon.loading} />
      </div>
      <Panel title="Commission reconciliation" subtitle={r?.bankNote || "Ledger lines against subledger journals; paid statements against CommissionPaid; batches against the bank's settlement."}>
        <ErrorNote error={recon.error} />
        <FormGrid submitLabel="Reconcile" onSubmit={() => recon.reload()}>
          <Field label="From">
            <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          </Field>
          <Field label="To">
            <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
          </Field>
        </FormGrid>
        <h3 className="section-title">Breaks</h3>
        <DataTable
          rows={r?.breaks || []}
          rowKey={(b, i) => b.kind + b.ref + i}
          searchFrom={99}
          empty="No breaks: every line, statement and batch agrees"
          columns={[
            { key: "kind", label: "Kind", render: (b) => <Badge tone="amber">{b.kind}</Badge> },
            { key: "ref", label: "Ref" },
            { key: "ledger", label: "Ledger", align: "right", render: (b) => pula(b.ledger) },
            { key: "journal", label: "Journal", align: "right", render: (b) => (b.journal === undefined ? "—" : pula(b.journal)) },
            { key: "detail", label: "Detail" },
          ]}
        />
        <h3 className="section-title">Payment batches against the bank</h3>
        <DataTable
          rows={r?.batches || []}
          rowKey={(b) => b.batchRef}
          searchFrom={99}
          empty="No batch released in the period"
          columns={[
            { key: "batchRef", label: "Batch" },
            { key: "controlTotal", label: "Control total", align: "right", render: (b) => pula(b.controlTotal) },
            { key: "statementsTotal", label: "Statements", align: "right", render: (b) => pula(b.statementsTotal) },
            { key: "bankSettled", label: "Bank settled", align: "right", render: (b) => (b.bankSettled == null ? "Not settled" : pula(b.bankSettled)) },
            { key: "bankReference", label: "Bank reference", render: (b) => (b.bankReference || "—") + " (" + b.provider + ")" },
            { key: "matched", label: "", render: (b) => <Badge tone={b.matched ? "green" : "amber"}>{b.matched ? "Matched" : "Break"}</Badge> },
          ]}
        />
        <h3 className="section-title">Paid statements against CommissionPaid journals</h3>
        <DataTable
          rows={r?.statements || []}
          rowKey={(s) => s.statementRef}
          searchFrom={99}
          empty="No statement paid in the period"
          columns={[
            { key: "statementRef", label: "Statement" },
            { key: "net", label: "Net", align: "right", render: (s) => pula(s.net) },
            { key: "journal", label: "Journal", align: "right", render: (s) => pula(s.journal) },
            { key: "matched", label: "", render: (s) => <Badge tone={s.matched ? "green" : "amber"}>{s.matched ? "Matched" : "Break"}</Badge> },
          ]}
        />
      </Panel>
    </>
  );
}

