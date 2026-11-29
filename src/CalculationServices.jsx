import React, { useState } from "react";
import { request } from "./api";
import { Badge, Button, DataTable, Drawer, ErrorNote, Field, FormGrid, Panel, Stat, Tabs, can, useAction, useResource, when } from "./ui/workspace";

// SH03 calculation services (NS-SH03-002/005/006): golden vectors against the approved baseline, versioned formulas
// with a tester, immutable calculation traces with replay, and premium discounts, fees and taxes.

const SAMPLE = {
  "claim-benefit/1": { sumAssured: "50000", deductions: "450.00", limitRemaining: "100000" },
  "refund-pro-rata/1": { premiumPaid: "1200.00", coverFrom: "2028-01-01", coverTo: "2029-01-01", cancelledOn: "2028-03-01" },
  "proration-daily/1": { monthlyChange: "30.00", periodEnd: "2028-03-01", effective: "2028-02-15" },
  "age-basis/1": { dateOfBirth: "2000-02-29", on: "2026-03-01", basis: "LAST_BIRTHDAY" },
  "premium-charges/1": {
    riskPremium: "360.00",
    charges: [
      { code: "LOYALTY5", kind: "DISCOUNT", method: "PERCENT", value: "5" },
      { code: "ADMINFEE", kind: "FEE", method: "FIXED", value: "12.5" },
    ],
  },
  "carecash-benefit/1": { dailyBenefit: "500.00", wardDays: "8", icuDays: "2", icuPercent: "200" },
  "refund-cooling-off/1": { premiums: ["150.00", "150.00"] },
};

export default function CalculationServices({ session, notify, profile }) {
  const [tab, setTab] = useState("golden");
  return (
    <Panel
      title="Calculation services"
      subtitle="Versioned formulas, the approved golden vectors that gate the build and the deployment, replayable calculation traces, and premium charges."
    >
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          ["golden", "Golden vectors"],
          ["traces", "Calculation traces"],
          ["formulas", "Formula tester"],
          ["charges", "Discounts, fees and taxes"],
        ]}
      />
      {tab === "golden" && <Golden session={session} />}
      {tab === "traces" && <Traces session={session} />}
      {tab === "formulas" && <Formulas session={session} />}
      {tab === "charges" && <Charges session={session} notify={notify} profile={profile} />}
    </Panel>
  );
}

function Golden({ session }) {
  const g = useResource(session, "/calculations/golden-vectors", null);
  const d = g.data;
  return (
    <>
      <div className="stat-grid">
        <Stat label="Baseline" value={d ? "Revision " + d.baselineRevision : "—"} note={d ? d.approvedBy + " · " + d.approvedOn : ""} loading={g.loading} />
        <Stat label="Vectors" value={d?.total ?? "—"} note={d ? d.failed + " failing" : ""} tone={d?.failed ? "amber" : "green"} loading={g.loading} />
        <Stat label="Checksum" value={d ? (d.checksumMatches ? "Approved" : "CHANGED") : "—"} note={d ? d.checksum.slice(0, 16) + "…" : ""} tone={d?.checksumMatches ? "green" : "amber"} loading={g.loading} />
      </div>
      <p className="ws-hint">
        The build (GoldenVectorBaselineTest) and the application start-up refuse to proceed while any vector drifts from
        its approved result or the vectors change without a revised baseline. Edge ages, leap years and rounding are
        seeded.
      </p>
      <ErrorNote error={g.error} />
      <DataTable
        rows={d?.results || []}
        loading={g.loading}
        rowKey={(r) => r.id}
        columns={[
          { key: "id", label: "Vector" },
          { key: "formula", label: "Formula" },
          { key: "description", label: "Case" },
          { key: "expected", label: "Approved", align: "right" },
          { key: "actual", label: "Now", align: "right" },
          { key: "pass", label: "", render: (r) => <Badge tone={r.pass ? "green" : "amber"}>{r.pass ? "Pass" : "Drift"}</Badge> },
        ]}
      />
    </>
  );
}

function Traces({ session }) {
  const [filter, setFilter] = useState({ domain: "", sourceRef: "" });
  const query = "/calculations/traces?domain=" + encodeURIComponent(filter.domain) + "&sourceRef=" + encodeURIComponent(filter.sourceRef);
  const traces = useResource(session, query, []);
  const [open, setOpen] = useState(null);
  const [replay, setReplay] = useState(null);
  const action = useAction();
  const doReplay = async (t) => {
    const r = await action.run(() => request(session, "/calculations/traces/" + t.ref + "/replay"));
    if (r) setReplay(r.data);
  };
  return (
    <>
      <FormGrid submitLabel="Filter" onSubmit={() => traces.reload()}>
        <Field label="Kind">
          <select value={filter.domain} onChange={(e) => setFilter({ ...filter, domain: e.target.value })}>
            <option value="">All</option>
            {["CLAIM", "CARE_CASH", "PRORATION", "REFUND", "PREMIUM", "BILLING"].map((d) => (
              <option key={d} value={d}>
                {d.replace("_", " ").toLowerCase()}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Record" hint="Claim, Care Cash event, endorsement or refund ref">
          <input value={filter.sourceRef} onChange={(e) => setFilter({ ...filter, sourceRef: e.target.value })} />
        </Field>
      </FormGrid>
      <ErrorNote error={traces.error || action.error} />
      <DataTable
        rows={traces.data}
        loading={traces.loading}
        rowKey={(t) => t.ref}
        onRowClick={(t) => {
          setOpen(t);
          setReplay(null);
        }}
        empty="No calculation traces"
        columns={[
          { key: "ref", label: "Trace" },
          { key: "domain", label: "Kind" },
          { key: "sourceRef", label: "Record" },
          { key: "formulaId", label: "Formula", render: (t) => t.formulaId + "/" + t.formulaVersion },
          { key: "result", label: "Result", align: "right" },
          { key: "booked", label: "Booked", align: "right", render: (t) => t.booked || "—" },
          { key: "createdAt", label: "When", render: (t) => when(t.createdAt) },
        ]}
      />
      {open && (
        <Drawer title={"Trace " + open.ref} description={open.formulaId + "/" + open.formulaVersion + " · inputs " + open.inputHash.slice(0, 16) + "… · " + open.serviceVersion} onClose={() => setOpen(null)}>
          <DataTable
            rows={open.steps || []}
            rowKey={(s, i) => s.label + i}
            searchFrom={99}
            columns={[
              { key: "label", label: "Step" },
              { key: "value", label: "Value", align: "right" },
              { key: "rounding", label: "Rounding", render: (s) => s.rounding || "exact" },
            ]}
          />
          <pre className="ws-code">{JSON.stringify(open.inputs, null, 2)}</pre>
          <Button busy={action.busy} onClick={() => doReplay(open)}>
            Replay under {open.formulaId}/{open.formulaVersion}
          </Button>
          {replay && (
            <p>
              <Badge tone={replay.reproduced ? "green" : "amber"}>{replay.reproduced ? "Reproduced" : "Differs"}</Badge> {replay.note}
            </p>
          )}
        </Drawer>
      )}
    </>
  );
}

function Formulas({ session }) {
  const formulas = useResource(session, "/calculations/formulas", []);
  const [key, setKey] = useState("refund-pro-rata/1");
  const [inputs, setInputs] = useState(JSON.stringify(SAMPLE["refund-pro-rata/1"], null, 2));
  const [result, setResult] = useState(null);
  const action = useAction();
  const run = async () => {
    let parsed;
    try {
      parsed = JSON.parse(inputs);
    } catch {
      action.setError("The inputs are not valid JSON.");
      return;
    }
    const r = await action.run(() => request(session, "/calculations/evaluate", { method: "POST", body: { formula: key, inputs: parsed } }));
    if (r) setResult(r.data);
  };
  const chosen = (formulas.data || []).find((f) => f.key === key);
  return (
    <>
      <FormGrid submitLabel="Calculate" busy={action.busy} error={action.error} onSubmit={run}>
        <Field label="Formula">
          <select
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              setInputs(JSON.stringify(SAMPLE[e.target.value] || {}, null, 2));
              setResult(null);
            }}
          >
            {(formulas.data || []).map((f) => (
              <option key={f.key} value={f.key}>
                {f.key}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Inputs (JSON)" full hint={chosen ? chosen.description : ""}>
          <textarea rows={6} value={inputs} onChange={(e) => setInputs(e.target.value)} />
        </Field>
      </FormGrid>
      {result && (
        <>
          <p>
            <strong>Result {result.result}</strong> · {result.rounding} · input hash {result.inputHash.slice(0, 16)}… (not saved)
          </p>
          <DataTable
            rows={result.steps}
            rowKey={(s, i) => s.label + i}
            searchFrom={99}
            columns={[
              { key: "label", label: "Step" },
              { key: "value", label: "Value", align: "right" },
              { key: "rounding", label: "Rounding", render: (s) => s.rounding || "exact" },
            ]}
          />
        </>
      )}
    </>
  );
}

function Charges({ session, notify, profile }) {
  const list = useResource(session, "/calculations/charges", []);
  const products = useResource(session, "/public/products", []);
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const save = async () => {
    const body = { ...form };
    if (!body.plan) delete body.plan;
    const r = await action.run(() => request(session, "/calculations/charges", { method: "POST", body }), "Charge proposed; someone else approves it");
    if (r) {
      setForm(null);
      list.reload();
    }
  };
  const approve = async (c) => {
    const r = await action.run(() => request(session, "/calculations/charges/" + c.id + "/approve", { method: "POST" }), "Charge approved");
    if (r) list.reload();
  };
  return (
    <>
      <p className="ws-hint">
        Applied after the risk premium in order: discounts, fees, then taxes, each step rounded half-up to the cent and
        shown on the quote and its trace. Seeded charges on Whole of Life Gold are demo values.
      </p>
      {can(profile, "CREATE_RATE_TABLE") && !form && (
        <Button variant="secondary" onClick={() => setForm({ code: "", label: "", product: "", plan: "", kind: "DISCOUNT", method: "PERCENT", value: "", effectiveFrom: new Date().toISOString().slice(0, 10), note: "" })}>
          Propose a charge
        </Button>
      )}
      {form && (
        <FormGrid submitLabel="Propose" busy={action.busy} error={action.error} onSubmit={save}>
          <Field label="Code">
            <input required value={form.code} onChange={set("code")} />
          </Field>
          <Field label="Label">
            <input required value={form.label} onChange={set("label")} />
          </Field>
          <Field label="Product">
            <select required value={form.product} onChange={set("product")}>
              <option value="">Choose</option>
              {(products.data || []).map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Plan" hint="Empty: every plan">
            <input value={form.plan} onChange={set("plan")} />
          </Field>
          <Field label="Kind">
            <select value={form.kind} onChange={set("kind")}>
              <option value="DISCOUNT">Discount</option>
              <option value="FEE">Fee</option>
              <option value="TAX">Tax</option>
            </select>
          </Field>
          <Field label="Method">
            <select value={form.method} onChange={set("method")}>
              <option value="PERCENT">Percent</option>
              <option value="FIXED">Fixed amount</option>
            </select>
          </Field>
          <Field label="Value">
            <input type="number" min="0" step="0.0001" required value={form.value} onChange={set("value")} />
          </Field>
          <Field label="Effective from">
            <input type="date" value={form.effectiveFrom} onChange={set("effectiveFrom")} />
          </Field>
        </FormGrid>
      )}
      <ErrorNote error={list.error || action.error} />
      <DataTable
        rows={list.data}
        loading={list.loading}
        rowKey={(c) => c.id}
        empty="No charges: premiums are the risk premium alone"
        columns={[
          { key: "code", label: "Code" },
          { key: "label", label: "Charge" },
          { key: "product", label: "Product", render: (c) => c.product + (c.plan ? " · " + c.plan : "") },
          { key: "kind", label: "Kind" },
          { key: "value", label: "Value", align: "right", render: (c) => (c.method === "PERCENT" ? Number(c.value) + "%" : Number(c.value).toFixed(2)) },
          { key: "effectiveFrom", label: "From", render: (c) => c.effectiveFrom + (c.effectiveTo ? " – " + c.effectiveTo : "") },
          { key: "status", label: "Status", render: (c) => <Badge>{c.status}</Badge> },
          {
            key: "act",
            label: "",
            render: (c) =>
              c.status === "PROPOSED" &&
              can(profile, "PUBLISH_RATE_TABLE") &&
              (c.proposedBy === profile?.username ? (
                <small className="ws-hint">Needs another person</small>
              ) : (
                <Button variant="secondary" busy={action.busy} onClick={() => approve(c)}>
                  Approve
                </Button>
              )),
          },
        ]}
      />
    </>
  );
}
