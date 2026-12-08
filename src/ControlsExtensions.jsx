import React, { useMemo, useState } from "react";
import { request } from "./api";
import { Badge, Button, DataTable, ErrorNote, Field, FormGrid, Heading, Panel, Tabs, can, useAction, useResource } from "./ui/workspace";
import { SIGN_OFF_FUNCTIONS, functionLabel, policyProposal, policyScopeLabel, signableFunctions, signOffPayload, signOffRows, signOffSummary } from "./configuration/signoffs";

// The controls and extensions that close the 28 Nov 2026 audit gaps: one workspace page with a tab per area. Each
// tab lists its records from the API, offers the form that creates them, and the row actions (approve, reject,
// verify, replay …) the API allows. Permissions are enforced by the API; a refused action shows its message.

const fmt = (v) => (v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** A long unbroken value (a hash or id) shortened so it cannot run into the next column; hover shows all of it. */
const cell = (v) => {
  const text = fmt(v);
  const stamp = text.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/); // an ISO timestamp: date and minute are enough
  if (stamp) return <span title={text}>{stamp[1] + " " + stamp[2]}</span>;
  return text.length > 28 && !/\s/.test(text) ? <span title={text}>{text.slice(0, 12) + "…" + text.slice(-6)}</span> : text;
};

/** "use_case", "USE_CASE" or "useCase" → "Use case". */
const label = (key) => {
  const words = /^[A-Z0-9_]+$/.test(key) ? key.toLowerCase().replace(/_/g, " ") : key.replace(/([A-Z])/g, " $1").replace(/_/g, " ");
  return words.trim().toLowerCase().replace(/^./, (c) => c.toUpperCase());
};

/** Columns from the first row's keys (up to `max`), unless given. */
function autoColumns(rows, keys, max = 8) {
  const k = keys || Object.keys((rows || [])[0] || {}).slice(0, max);
  return k.map((key) => ({ key, label: label(key), render: (r) => cell(r[key]) }));
}

/** A form from field specs: [name, label, type?, options?]. */
function SpecForm({ spec, submitLabel, onSubmit, busy, error }) {
  const [values, setValues] = useState({});
  const set = (k, v) => setValues((s) => ({ ...s, [k]: v }));
  return (
    <FormGrid submitLabel={submitLabel} busy={busy} error={error} onSubmit={() => onSubmit(values, () => setValues({}))}>
      {spec.map(([name, label, type, options]) => (
        <Field key={name} label={label} full={type === "textarea"}>
          {type === "select" ? (
            <select value={values[name] ?? ""} onChange={(e) => set(name, e.target.value)} aria-label={label}>
              <option value="">Choose…</option>
              {/* The code is what is sent; a person reads it as words (ACCEPT_WITH_TERMS → Accept with terms). */}
              {options.map((o) => (
                <option key={o} value={o}>
                  {/^[A-Z0-9_]+$/.test(o) ? o.charAt(0) + o.slice(1).toLowerCase().replace(/_/g, " ") : o}
                </option>
              ))}
            </select>
          ) : type === "textarea" ? (
            <textarea rows={3} value={values[name] ?? ""} onChange={(e) => set(name, e.target.value)} aria-label={label} />
          ) : type === "checkbox" ? (
            <input type="checkbox" checked={Boolean(values[name])} onChange={(e) => set(name, e.target.checked)} aria-label={label} />
          ) : type === "file" ? (
            <input
              type="file"
              aria-label={label}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const reader = new FileReader();
                reader.onload = () => {
                  set(name, String(reader.result).split(",")[1]);
                  set("fileName", f.name);
                  set("contentType", f.type || "application/octet-stream");
                };
                reader.readAsDataURL(f);
              }}
            />
          ) : (
            <input type={type || "text"} value={values[name] ?? ""} onChange={(e) => set(name, e.target.value)} aria-label={label} />
          )}
        </Field>
      ))}
    </FormGrid>
  );
}

/**
 * A list with an optional create form and row actions.
 *   path: GET list; form: { title, spec, method, path(values), body(values) }; actions: [{ label, run(row, ctx) }]
 */
function ResourceTab({ session, notify, title, subtitle, path, keys, form, actions = [], extra, onChanged }) {
  const list = useResource(session, path, []);
  const action = useAction(notify);
  const [result, setResult] = useState(null);
  const rows = Array.isArray(list.data) ? list.data : list.data ? [list.data] : [];
  const call = async (method, url, body, success) => {
    const r = await action.run(() => request(session, url, body === undefined ? { method } : { method, body }), success);
    if (r) {
      setResult(r.data);
      list.reload();
      onChanged?.(method, url, body);
    }
    return r;
  };
  const columns = useMemo(() => {
    const cols = autoColumns(rows, keys);
    if (actions.length) {
      cols.push({
        key: "_actions",
        label: "Actions",
        render: (row) => (
          <span className="ws-inline-actions">
            {actions
              .filter((a) => !a.when || a.when(row))
              .map((a) => (
                <Button key={a.label} variant="secondary" onClick={(e) => (e.stopPropagation(), a.run(row, { call }))}>
                  {a.label}
                </Button>
              ))}
          </span>
        ),
      });
    }
    return cols;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, keys, actions.length]);
  return (
    <>
      {form && (
        <Panel title={form.title} subtitle={form.subtitle}>
          <SpecForm
            spec={form.spec}
            submitLabel={form.submitLabel || "Save"}
            busy={action.busy}
            error={action.error}
            onSubmit={async (values, reset) => {
              const r = await call(form.method || "POST", form.path(values), form.body ? form.body(values, rows) : values, form.success || "Saved");
              if (r) reset();
            }}
          />
        </Panel>
      )}
      {extra && extra({ call, action })}
      <Panel title={title} subtitle={subtitle}>
        <ErrorNote error={list.error || (!form && action.error)} />
        <DataTable columns={columns} rows={rows} loading={list.loading} empty="Nothing here yet" />
      </Panel>
      {result && (
        <Panel title="Last result">
          <pre className="ws-pre" style={{ whiteSpace: "pre-wrap", maxHeight: 320, overflow: "auto" }}>
            {JSON.stringify(result, null, 2)}
          </pre>
        </Panel>
      )}
    </>
  );
}

const decide = (url, flag = "approve") => [
  { label: "Approve", when: (r) => ["REQUESTED", "AWAITING_APPROVAL", "PROPOSED", "DRAFT"].includes(r.status), run: (r, { call }) => call("POST", url(r), { [flag]: true, note: prompt("Approval note") || "Approved after review" }, "Approved") },
  { label: "Reject", when: (r) => ["REQUESTED", "AWAITING_APPROVAL"].includes(r.status), run: (r, { call }) => call("POST", url(r), { [flag]: false, note: prompt("Why is it rejected?") || "Rejected after review" }, "Rejected") },
];

function Copilot({ session, notify }) {
  const action = useAction(notify);
  const [q, setQ] = useState("How many policies are in force and what is the claims position?");
  const [a, setA] = useState(null);
  const ask = async () => {
    const r = await action.run(() => request(session, "/platform/assistant/copilot", { method: "POST", body: { message: q } }));
    if (r) setA(r.data);
  };
  return (
    <Panel title="Executive copilot" subtitle="Aggregate figures only, each with its source. Read only; personal data is refused.">
      <Field label="Question" full>
        <textarea rows={2} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Question" />
      </Field>
      <div className="ws-form-actions">
        <Button onClick={ask} busy={action.busy}>
          Ask
        </Button>
      </div>
      <ErrorNote error={action.error} />
      {a && (
        <div className="ws-answer" role="status">
          <p>{a.answer}</p>
          <p>
            <Badge tone={a.refused ? "warn" : a.fallback ? "danger" : "ok"}>{a.intent}</Badge> Sources: {(a.sources || []).join("; ")}
          </p>
        </div>
      )}
    </Panel>
  );
}

const TABS = [
  ["underwriting", "Underwriting"],
  ["servicing", "Servicing"],
  ["products", "Product controls"],
  ["claims", "Claims & group"],
  ["distribution", "Distribution"],
  ["payments", "Payment details"],
  ["documents", "Documents & OCR"],
  ["integration", "Integration"],
  ["investments", "Investments"],
  ["ai", "AI assistants"],
  ["data", "Data & exit"],
  ["decisions", "Decisions D01–D18"],
];

export default function ControlsExtensions({ session, notify, profile }) {
  const [tab, setTab] = useState("underwriting");
  const [sub, setSub] = useState({});
  const pick = (key, def) => sub[tab] || def;
  const subTabs = (items) => <Tabs value={pick(tab, items[0][0])} onChange={(v) => setSub((s) => ({ ...s, [tab]: v }))} tabs={items} />;
  const p = { session, notify, profile };

  let body = null;
  if (tab === "underwriting") {
    const s = pick(tab, "overrides");
    body = (
      <>
        {subTabs([["overrides", "Overrides"], ["authority", "Authority"]])}
        {s === "overrides" ? (
          <ResourceTab
            {...p}
            key="ovr"
            title="Underwriting overrides"
            subtitle="A decision outside the decider's authority, with its reason, approved by someone else (NS-IL02-004)."
            path="/underwriting/overrides"
            keys={["ref", "caseRef", "decision", "breach", "reason", "status", "requestedBy", "decidedBy", "usedAt"]}
            form={{ title: "Ask for an override", spec: [["caseRef", "Case"], ["decision", "Decision", "select", ["ACCEPT_STANDARD", "ACCEPT_WITH_TERMS", "POSTPONE", "DECLINE"]], ["breach", "Authority exceeded"], ["reason", "Reason", "textarea"]], path: (v) => `/underwriting/cases/${v.caseRef}/overrides`, submitLabel: "Request override", success: "Override requested" }}
            actions={decide((r) => `/underwriting/overrides/${r.ref}/decision`)}
          />
        ) : (
          <ResourceTab
            {...p}
            key="auth"
            title="Underwriting authorities"
            subtitle="By amount, loading, decision type, product and highest risk class (NS-IL02-004)."
            path="/underwriting/authorities"
            keys={["roleId", "role", "maxSumAssured", "maxLoadingPercent", "decisionTypes", "products", "maxRiskClass"]}
            form={{
              title: "Set an authority",
              subtitle: "Fill in only what changes: a blank field keeps the role's current value. To remove a limit, use Underwriting → Authority limits.",
              method: "PUT",
              spec: [["roleId", "Role id", "number"], ["maxSumAssured", "Max sum assured", "number"], ["maxLoadingPercent", "Max loading %", "number"], ["decisionTypes", "Decision types (comma-separated: ACCEPT_STANDARD, ACCEPT_WITH_TERMS, POSTPONE, DECLINE)"], ["products", "Products (comma-separated)"], ["maxRiskClass", "Highest risk class", "select", ["STANDARD", "RATED", "HEAVILY_RATED", "DECLINED"]]],
              path: (v) => `/underwriting/authorities/${v.roleId}`,
              // The API replaces the whole authority (a blank amount even removes it), so start from the current row.
              body: (v, rows) => {
                const current = rows.find((r) => String(r.roleId) === String(v.roleId)) || {};
                const pick = (k) => (v[k] === undefined || String(v[k]).trim() === "" ? current[k] ?? undefined : v[k]);
                return { maxSumAssured: pick("maxSumAssured"), maxLoadingPercent: pick("maxLoadingPercent"), decisionTypes: pick("decisionTypes"), products: pick("products"), maxRiskClass: pick("maxRiskClass") };
              },
            }}
          />
        )}
      </>
    );
  } else if (tab === "servicing") {
    const s = pick(tab, "corrections");
    body = (
      <>
        {subTabs([["corrections", "Corrections"], ["rules", "Benefit rule changes"], ["dependants", "Dependant rules"]])}
        {s === "corrections" ? (
          <ResourceTab
            {...p}
            key="cor"
            title="Corrective events"
            subtitle="Someone else approves. A corrected endorsement has everything it changed put back (sum assured, premium and plan, payer, owner, payment frequency, contact details, and any life, rider or beneficiary it added or removed), and a paid benefit posts the opposite journal (NS-IL03-006)."
            path="/servicing/corrections"
            keys={["ref", "targetType", "targetRef", "policyRef", "reason", "status", "effect", "requestedBy", "decidedBy"]}
            form={{ title: "Ask for a correction", subtitle: "Approval puts back what the endorsement changed: its sum assured, premium and plan, the payer, owner, payment frequency or contact details, and any life, rider or beneficiary it added or removed. Someone else approves it.",spec: [["targetType", "What", "select", ["ENDORSEMENT", "BENEFIT_PAYMENT"]], ["targetRef", "Reference"], ["reason", "What was wrong", "textarea"]], path: () => "/servicing/corrections", submitLabel: "Request correction", success: "Correction requested" }}
            actions={decide((r) => `/servicing/corrections/${r.ref}/decision`)}
          />
        ) : s === "rules" ? (
          <ResourceTab
            {...p}
            key="brc"
            title="Benefit rule changes"
            subtitle="Maturity, cashback, surrender and paid-up rules take effect only when a second person approves (NS-IL03-005)."
            path="/servicing/benefit-rule-changes"
            keys={["ref", "product", "benefitType", "status", "requestedBy", "decidedBy", "decisionNote"]}
            actions={decide((r) => `/servicing/benefit-rule-changes/${r.ref}/decision`)}
          />
        ) : (
          <ResourceTab
            {...p}
            key="dep"
            title="Dependant rules"
            subtitle="Student, disabled-child, stillbirth and extended-family rules exist only where the product supplies them (NS-IL04-005)."
            path="/servicing/dependant-rules"
            keys={["product", "type", "maxAge", "coverPercent", "evidence", "relationships", "description", "active"]}
            form={{ title: "Save a dependant rule", method: "PUT", spec: [["product", "Product"], ["ruleType", "Rule", "select", ["STUDENT", "DISABLED_CHILD", "STILLBIRTH", "EXTENDED_FAMILY"]], ["maxAge", "Max age", "number"], ["coverPercent", "Cover %", "number"], ["evidence", "Evidence needed"], ["relationships", "Relationships (comma-separated)"], ["description", "Description", "textarea"]], path: () => "/servicing/dependant-rules" }}
          />
        )}
      </>
    );
  } else if (tab === "products") {
    const s = pick(tab, "signoffs");
    body = (
      <>
        {subTabs([["signoffs", "Release sign-offs"], ["formulas", "Formulas"], ["price", "Discounts, fees, taxes"], ["traces", "Calculation traces"], ["vectors", "Golden vectors"], ["settings", "Settings catalogue"]])}
        {s === "signoffs" ? (
          <SignOffs {...p} />
        ) : s === "formulas" ? (
          <ResourceTab
            {...p}
            key="frm"
            title="Calculation formula versions"
            subtitle="Each release manifest names the approved version of every formula (NS-SH02-002)."
            path="/portfolio/formulas"
            keys={["formulaCode", "versionNo", "expression", "status", "createdBy", "approvedBy"]}
            form={{ title: "Propose a formula version", spec: [["formulaCode", "Formula"], ["expression", "Expression", "textarea"]], path: () => "/portfolio/formulas" }}
            actions={[{ label: "Approve", when: (r) => r.status === "DRAFT", run: (r, { call }) => call("POST", `/portfolio/formulas/${r.formulaCode}/versions/${r.versionNo}/approve`, {}, "Approved") }]}
          />
        ) : s === "price" ? (
          <ResourceTab
            {...p}
            key="pc"
            title="Price components"
            subtitle="Discounts, fees and taxes applied in the one quote calculation, each traced (NS-SH03-002)."
            path="/portfolio/price-components"
            keys={["id", "product", "componentType", "name", "basis", "componentValue", "channel", "effectiveFrom", "active"]}
            form={{ title: "Add a component", method: "PUT", spec: [["product", "Product"], ["componentType", "Type", "select", ["DISCOUNT", "FEE", "TAX"]], ["name", "Name"], ["basis", "Basis", "select", ["PERCENT", "FIXED"]], ["value", "Value", "number"], ["effectiveFrom", "Effective from", "date"]], path: () => "/portfolio/price-components" }}
            actions={[{ label: "End", when: (r) => r.active, run: (r, { call }) => call("DELETE", `/portfolio/price-components/${r.id}`, undefined, "Ended") }]}
          />
        ) : s === "traces" ? (
          <ResourceTab
            {...p}
            key="tr"
            title="Calculation traces"
            subtitle="Loadings, refunds and price components with their inputs; replay shows the same inputs give the same result (NS-SH03-005)."
            path="/portfolio/calculation-traces"
            keys={["traceRef", "calcType", "subjectRef", "formulaCode", "formulaVersion", "result", "traceText", "createdAt"]}
            actions={[{ label: "Replay", run: (r, { call }) => call("POST", `/portfolio/calculation-traces/${r.traceRef}/replay`, {}, "Replayed") }]}
          />
        ) : s === "vectors" ? (
          <ResourceTab {...p} key="gv" title="Golden vectors (deployment gate)" subtitle="Leap-year and birthday ages, rounding, loading, proration and refund; the build refuses to start if any fails (NS-SH03-006)." path="/portfolio/golden-vectors" />
        ) : (
          <ResourceTab {...p} key="set" title="Product settings catalogue" subtitle="Every setting with its type, bounds and owning function (NS-SH02-001)." path="/portfolio/product-settings" keys={["settingKey", "label", "valueType", "unit", "minValue", "maxValue", "ownerFunction", "sourceColumn"]} />
        )}
      </>
    );
  } else if (tab === "claims") {
    const s = pick(tab, "limits");
    body = (
      <>
        {subTabs([["limits", "Per-event limits"], ["income", "Income instalments"], ["rehab", "Rehabilitation"], ["fraud", "Hand-offs"]])}
        {s === "income" ? (
          <IncomeInstalments {...p} />
        ) : s === "limits" ? (
          <ResourceTab
            {...p}
            key="cl"
            title="Per-event claim limits"
            subtitle="The most one event pays per product and claim type; an 'Accidental …' claim uses the multiplier (NS-SH05-005, double accidental benefit)."
            path="/portfolio/claim-limits"
            keys={["product", "claimType", "maxPerEvent", "accidentMultiplier", "description", "active"]}
            form={{ title: "Save a limit", method: "PUT", spec: [["product", "Product"], ["claimType", "Claim type"], ["maxPerEvent", "Max per event", "number"], ["accidentMultiplier", "Accident multiplier", "number"], ["description", "Description", "textarea"]], path: () => "/portfolio/claim-limits" }}
          />
        ) : s === "rehab" ? (
          <Rehabilitation {...p} />
        ) : (
          <ResourceTab {...p} key="ho" title="Chatbot hand-offs" subtitle="Customers who asked the chatbot for a person." path="/platform/assistant/handoffs" />
        )}
      </>
    );
  } else if (tab === "distribution") {
    const s = pick(tab, "bands");
    body = (
      <>
        {subTabs([["bands", "Commission bands"], ["persistency", "Persistency"], ["recon", "Reconciliation"]])}
        {s === "bands" ? (
          <ResourceTab
            {...p}
            key="bd"
            title="Commission bands"
            subtitle="Rates by intermediary level, premium basis, months in force and agreement version (NS-SH06-002)."
            path="/distribution/commission-bands"
            keys={["id", "product", "intermediaryType", "intermediaryLevel", "premiumBasis", "fromMonth", "toMonth", "agreementVersion", "ratePercent"]}
            form={{ title: "Add a band", spec: [["product", "Product"], ["intermediaryType", "Intermediary type", "select", ["AGENT", "BROKER", "BANK"]], ["intermediaryLevel", "Level"], ["premiumBasis", "Premium basis", "select", ["MONTHLY", "ANNUAL", "SINGLE"]], ["fromMonth", "From month", "number"], ["toMonth", "To month", "number"], ["agreementVersion", "Agreement version", "number"], ["ratePercent", "Rate %", "number"]], path: () => "/distribution/commission-bands" }}
          />
        ) : s === "persistency" ? (
          <ResourceTab
            {...p}
            key="ps"
            title="Persistency commission rules"
            subtitle="A bonus on initial commission when enough of an intermediary's business stays in force (FR-099)."
            path="/distribution/persistency-rules"
            form={{ title: "Save a rule", method: "PUT", spec: [["product", "Product"], ["intermediaryType", "Intermediary type", "select", ["AGENT", "BROKER", "BANK"]], ["monthsInForce", "Months in force", "number"], ["minPersistencyPercent", "Minimum persistency %", "number"], ["bonusPercent", "Bonus %", "number"]], path: () => "/distribution/persistency-rules" }}
            extra={({ call, action }) => (
              <Panel title="Run persistency">
                <Button busy={action.busy} onClick={() => call("POST", "/distribution/persistency-run", {}, "Persistency run done")}>
                  Run for today
                </Button>
              </Panel>
            )}
          />
        ) : (
          <ResourceTab
            {...p}
            key="rc"
            title="Commission reconciliation"
            subtitle="Accrued and paid commission against the subledger, and paid batches against the bank's confirmations (NS-SH06-006)."
            path="/distribution/reconciliation"
            form={{ title: "Record a bank confirmation (mock bank file)", spec: [["batchRef", "Batch"], ["bankReference", "Bank reference"], ["amount", "Amount", "number"], ["valueDate", "Value date", "date"]], path: () => "/distribution/bank-confirmations" }}
          />
        )}
      </>
    );
  } else if (tab === "payments") {
    body = (
      <ResourceTab
        {...p}
        key="mch"
        title="Payment-detail changes"
        subtitle="New bank or wallet details are confirmed by the policyholder with a code to their registered mobile and approved by someone else (NS-SH01-005)."
        path="/collections/mandate-changes"
        keys={["ref", "policyRef", "account", "reason", "status", "requestedBy", "verifiedAt", "decidedBy", "mandateRef"]}
        form={{ title: "Request a change", spec: [["policyRef", "Policy"], ["channel", "Channel", "select", ["DEBIT_ORDER", "MOBILE_WALLET"]], ["institution", "Bank or wallet"], ["accountNumber", "Account number"], ["accountHolder", "Account holder"], ["debitDay", "Debit day", "number"], ["reason", "Reason", "textarea"]], path: () => "/collections/mandate-changes", submitLabel: "Request change", success: "Code sent to the policyholder" }}
        actions={[
          { label: "Enter code", when: (r) => r.status === "AWAITING_CODE", run: (r, { call }) => call("POST", `/collections/mandate-changes/${r.ref}/verification`, { challenge: prompt("Challenge (from the request result)"), code: prompt("Code the policyholder received") }, "Verified") },
          ...decide((r) => `/collections/mandate-changes/${r.ref}/decision`),
        ]}
      />
    );
  } else if (tab === "documents") {
    const s = pick(tab, "extract");
    body = (
      <>
        {subTabs([["extract", "OCR"], ["sign", "E-signature"]])}
        {s === "sign" ? (
          <ResourceTab
            {...p}
            key="sig"
            title="Signature requests"
            subtitle="Bound to a document already on file. The mock signing provider completes or declines it and records the hash that was signed (section 11)."
            path="/documents/signatures"
            keys={["ref", "documentRef", "signerName", "signerEmail", "purpose", "status", "provider", "providerRef", "documentSha256"]}
            form={{ title: "Request a signature", spec: [["documentRef", "Document (extraction ref)"], ["signerName", "Signer"], ["signerEmail", "Email"], ["purpose", "Purpose"]], path: () => "/documents/signatures" }}
            actions={[
              { label: "Mock complete", when: (r) => r.status === "REQUESTED", run: (r, { call }) => call("POST", `/documents/signatures/${r.ref}/complete`, { outcome: "COMPLETED" }, "Signed") },
              { label: "Mock decline", when: (r) => r.status === "REQUESTED", run: (r, { call }) => call("POST", `/documents/signatures/${r.ref}/complete`, { outcome: "DECLINED" }, "Declined") },
            ]}
          />
        ) : (
          <ResourceTab
            {...p}
            key="ext"
            title="Extractions"
            subtitle="OCR and typed fields with source spans and confidence; low confidence goes to review; a person verifies before use (FR-157, NS-SH09A-004). Mock OCR engine until a vendor is chosen."
            path="/documents/extractions"
            keys={["ref", "documentType", "fileName", "method", "overallConfidence", "status", "fields", "verifiedBy"]}
            form={{ title: "Read a document", spec: [["documentType", "Type", "select", ["IDENTITY", "DEATH_CERTIFICATE", "MEDICAL_REPORT", "BANK_STATEMENT", "PAYSLIP", "OTHER"]], ["ownerRef", "Belongs to (claim, customer …)"], ["contentBase64", "File", "file"]], path: () => "/documents/extractions", submitLabel: "Extract" }}
            actions={[{ label: "Verify as read", when: (r) => r.status !== "VERIFIED", run: (r, { call }) => call("POST", `/documents/extractions/${r.ref}/verification`, { fields: Object.fromEntries((r.fields || []).map((f) => [f.name, f.value])), note: "Checked against the document" }, "Verified") }]}
          />
        )}
      </>
    );
  } else if (tab === "integration") {
    const s = pick(tab, "mappings");
    body = (
      <>
        {subTabs([["mappings", "Mapping versions"], ["messages", "Mock messages"], ["webhooks", "Mock partner webhooks"]])}
        {s === "mappings" ? (
          <ResourceTab
            {...p}
            key="map"
            title="Interface mapping versions"
            subtitle="Additions are minor versions; removing or retyping a field is breaking and needs a new major (NS-SH12-006)."
            path="/integration/mappings"
            keys={["id", "interfaceCode", "version", "status", "breakingChanges", "fields", "createdBy", "activatedBy"]}
            form={{ title: "Propose a mapping", spec: [["interfaceCode", "Interface"], ["fields", 'Fields JSON, e.g. {"memberKey":"string"}', "textarea"], ["major", "New major version", "checkbox"]], path: () => "/integration/mappings", body: (v) => ({ ...v, fields: JSON.parse(v.fields || "{}") }) }}
            actions={[
              { label: "Activate", when: (r) => r.status === "PROPOSED", run: (r, { call }) => call("POST", `/integration/mappings/${r.id}/activate`, {}, "Activated") },
              { label: "Contract test", run: (r, { call }) => call("POST", `/integration/mappings/${r.id}/contract-test`, { payload: JSON.parse(prompt("Sample payload JSON") || "{}") }) },
            ]}
          />
        ) : s === "messages" ? (
          <ResourceTab {...p} key="mm" title="Mock messaging provider outbox" subtitle="Codes and messages the dummy SMS/e-mail provider 'delivered' (NS-SH11-001, NS-SH09B-002)." path="/integration/mock-messages" />
        ) : (
          <ResourceTab {...p} key="wh" title="Mock partner webhook receipts" subtitle="Signed HTTP deliveries received by the mock partner endpoint (NS-SH12-002)." path="/integration/mock-partner/webhooks" />
        )}
      </>
    );
  } else if (tab === "investments") {
    body = <Investments {...p} />;
  } else if (tab === "ai") {
    body = (
      <>
        <Copilot {...p} />
        <ResourceTab
          {...p}
          key="ai"
          title="Validation and fairness runs"
          subtitle="The chatbot against its validation dataset, and the same questions for different personas (NS-AIG-004/005)."
          path="/platform/assistant/validation-runs"
          extra={({ call, action }) => (
            <Panel title="Run and outage test">
              <span className="ws-inline-actions">
                <Button busy={action.busy} onClick={() => call("POST", "/platform/assistant/validation-run", {}, "Validation run done")}>
                  Run validation
                </Button>
                <Button variant="secondary" onClick={() => call("POST", "/platform/assistant/model-availability", { available: false }, "Model marked unavailable")}>
                  Simulate outage
                </Button>
                <Button variant="secondary" onClick={() => call("POST", "/platform/assistant/model-availability", { available: true }, "Model available")}>
                  Restore model
                </Button>
              </span>
            </Panel>
          )}
        />
      </>
    );
  } else if (tab === "data") {
    const s = pick(tab, "ifrs");
    body = (
      <>
        {subTabs([["ifrs", "IFRS 17"], ["exit", "Exit export"], ["cessions", "Member cessions"]])}
        {s === "exit" ? (
          <ExitExportPanel {...p} />
        ) : s === "cessions" ? (
          <ResourceTab
            {...p}
            key="mcs"
            title="Member and benefit cessions"
            subtitle="Each scheme premium line and each paid group claim is ceded per member and benefit under the treaty in force (NS-SH07-003)."
            path="/reinsurance/member-cessions"
            keys={["ref", "schemeRef", "memberKey", "benefit", "sourceKind", "sourceRef", "grossAmount", "cededAmount", "treatyRef", "eventDate"]}
          />
        ) : (
          <ResourceTab
            {...p}
            key="ifrs"
            title="IFRS 17 illustration"
            subtitle="The labelled building-block formula writes BEL, risk adjustment and CSM from the book, submits them for a second person's approval, and posts each amount to the subledger (FR-126–135)."
            path="/platform/actuarial-results"
            keys={["ref", "resultType", "valuationDate", "controlTotal", "status", "submittedBy", "basis"]}
            extra={({ call, action }) => (
              <Panel title="Run the valuation">
                <Button busy={action.busy} onClick={() => call("POST", "/platform/ifrs17/valuations", {}, "Valuation submitted and posted")}>
                  Run valuation
                </Button>
              </Panel>
            )}
            actions={[
              { label: "Approve", when: (r) => r.status === "SUBMITTED", run: (r, { call }) => call("POST", `/platform/actuarial-results/${r.ref}/decision`, { approve: true, note: prompt("Approval note") || "Approved" }, "Approved") },
              { label: "Reject", when: (r) => r.status === "SUBMITTED", run: (r, { call }) => call("POST", `/platform/actuarial-results/${r.ref}/decision`, { approve: false, note: prompt("Why is it rejected?") || "Rejected" }, "Rejected") },
            ]}
          />
        )}
      </>
    );
  } else if (tab === "decisions") {
    const s = pick(tab, "decisions");
    body = (
      <>
        {subTabs([["decisions", "D01–D18"], ["partials", "164 partials"], ["promote", "This service"], ["opening", "Opening balances"]])}
        {s === "partials" ? (
          <ResourceTab
            {...p}
            key="partials"
            title="Partial items closed"
            subtitle="Each item the 30 November audit left partial, with the evidence that closes it on the D18 baseline."
            path="/platform/partial-closures"
            keys={["id", "module", "status", "feature", "evidence"]}
          />
        ) : s === "promote" ? (
          <ResourceTab
            {...p}
            key="promote"
            title="This service"
            subtitle="Nsure is one service. Record the build that this service is running."
            path="/ops/promotions"
            keys={["buildRef", "stage", "note", "recordedBy", "recordedAt"]}
            form={{
              title: "Record the build",
              spec: [["buildRef", "Build reference"], ["stage", "Stage", "select", ["SERVICE"]], ["note", "Note"]],
              path: () => "/ops/promotions",
              success: "Stage recorded",
            }}
          />
        ) : s === "opening" ? (
          <ResourceTab
            {...p}
            key="opening"
            title="Opening-balance reconciliation"
            subtitle="The source system's opening premium, sum assured and claims against what was loaded. A difference is kept as a break."
            path="/migration/opening-balances"
            keys={["system", "status", "premiumGap", "sumGap", "claimGap", "actualPremium", "actualSumAssured", "actualClaims"]}
            form={{
              title: "Reconcile a source system",
              spec: [["system", "Source system"], ["expectedPremium", "Expected premium"], ["expectedSumAssured", "Expected sum assured"], ["expectedClaims", "Expected claims"]],
              path: () => "/migration/opening-balances",
              success: "Reconciliation stored",
            }}
          />
        ) : (
          <ResourceTab
            {...p}
            key="decisions"
            title="Release decisions D01 to D18"
            subtitle="Each decision is a dated approval. The resolution is the configuration this baseline runs."
            path="/platform/decisions"
            keys={["code", "title", "status", "effectiveFrom", "owner", "resolution"]}
          />
        )}
      </>
    );
  }

  return (
    <>
      <Heading eyebrow="CONTROLS" title="Controls & extensions" subtitle="Approvals, rules, mock integrations and data controls added to close the audit gaps. External services run against mock providers until the insurer connects real ones." />
      <Tabs value={tab} onChange={setTab} tabs={TABS} />
      {body}
    </>
  );
}

function SignOffs({ session, notify, profile }) {
  const [ref, setRef] = useState("");
  const list = useResource(session, ref ? `/portfolio/product-configs/${ref}/signoffs` : null, []);
  const status = useResource(session, ref ? `/portfolio/product-configs/${ref}/signoff-status` : null, null);
  const action = useAction(notify);
  // NS-03: only the functions the server says this user may give now (never the maker, the approver, or a second
  // function of the same revision). The release drawer offers the same buttons.
  const mine = signableFunctions(status.data);
  return (
    <>
      <Panel title="Release sign-offs" subtitle="Each required function signs off the approved release, each by a different person who neither made nor approved it (NS-SH02-003, NS-03). The release drawer shows the same sign-offs.">
        <Field label="Configuration reference">
          <input value={ref} onChange={(e) => setRef(e.target.value.trim())} aria-label="Configuration reference" />
        </Field>
        {status.data && (
          <>
            <DataTable
              rows={signOffRows(status.data)}
              rowKey={(r) => r.function}
              pageSize={0}
              columns={[
                { key: "label", label: "Function" },
                { key: "state", label: "Status", render: (r) => <Badge tone={r.tone}>{r.state}</Badge> },
                { key: "by", label: "By / waiting for", render: (r) => r.by || r.waitingFor || "—" },
              ]}
            />
            <p className="ws-hint">{signOffSummary(status.data)}</p>
          </>
        )}
        <span className="ws-inline-actions">
          {mine.map((f) => (
            <Button key={f} variant="secondary" busy={action.busy} onClick={async () => {
              const r = await action.run(() => request(session, `/portfolio/product-configs/${ref}/signoffs`, { method: "POST", body: signOffPayload(f, "APPROVED", "Signed off") }), functionLabel(f) + " sign-off recorded");
              if (r) {
                list.reload();
                status.reload();
              }
            }}>
              Sign off as {f.toLowerCase()}
            </Button>
          ))}
        </span>
        <ErrorNote error={action.error} />
        <DataTable columns={autoColumns(list.data || [], ["functionCode", "decision", "revisionId", "versionNo", "manifestChecksum", "signedBy", "signedAt", "note"])} rows={list.data || []} empty="No sign-offs yet" />
      </Panel>
      <SignOffPolicies session={session} notify={notify} profile={profile} />
    </>
  );
}

/** NS-03: which functions sign off releases, by product or domain; a change waits for a second person. */
function SignOffPolicies({ session, notify, profile }) {
  const list = useResource(session, "/portfolio/signoff-policies", []);
  const action = useAction(notify);
  const [form, setForm] = useState({ scopeType: "PRODUCT", scopeValue: "", functions: [...SIGN_OFF_FUNCTIONS], reason: "" });
  const [note, setNote] = useState("");
  const rows = list.data || [];
  const decide = async (row, approve) => {
    const r = await action.run(() => request(session, `/portfolio/signoff-policies/${row.id}/decision`, { method: "POST", body: { approve, note: note.trim() || undefined } }), approve ? "Requirement approved" : "Requirement rejected");
    if (r) {
      setNote("");
      list.reload();
    }
  };
  return (
    <Panel title="Sign-off requirements" subtitle="Strict default: Finance, Legal and Commercial for every product. A product or domain may require fewer or more, but only once someone other than the proposer approves the change. Who may sign (different people, never the maker or approver) is not a setting.">
      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        empty="No requirements"
        columns={[
          { key: "scope", label: "Applies to", render: (r) => policyScopeLabel(r) },
          { key: "version", label: "Version", render: (r) => "v" + r.version },
          { key: "functions", label: "Sign-offs", render: (r) => (r.functions || []).map(functionLabel).join(", ") },
          { key: "status", label: "Status", render: (r) => <Badge tone={r.status === "ACTIVE" ? "green" : r.status === "PENDING" ? "amber" : undefined}>{r.status}</Badge> },
          { key: "proposedBy", label: "Proposed", render: (r) => r.proposedBy + (r.reason ? " · " + r.reason : "") },
          { key: "decidedBy", label: "Decided", render: (r) => (r.decidedBy ? r.decidedBy + (r.decisionNote ? " · " + r.decisionNote : "") : "—") },
          {
            key: "actions",
            label: "",
            render: (r) =>
              r.youCanDecide ? (
                <span className="detail-actions">
                  <Button variant="secondary" busy={action.busy} onClick={() => decide(r, true)}>Approve</Button>
                  <Button variant="ghost" busy={action.busy} disabled={!note.trim()} onClick={() => decide(r, false)}>Reject</Button>
                </span>
              ) : r.status === "PENDING" ? (
                <small className="muted">Waiting for someone other than {r.proposedBy}</small>
              ) : null,
          },
        ]}
      />
      {rows.some((r) => r.youCanDecide) && (
        <Field label="Decision note" hint="Needed to reject; kept with the decision.">
          <input value={note} onChange={(e) => setNote(e.target.value)} aria-label="Decision note" />
        </Field>
      )}
      {can(profile, "MANAGE_SIGNOFF_POLICY") && (
        <FormGrid
          submitLabel="Propose change"
          busy={action.busy}
          onSubmit={async () => {
            const r = await action.run(() => request(session, "/portfolio/signoff-policies", { method: "POST", body: policyProposal(form) }), "Change proposed; another person approves it");
            if (r) {
              setForm({ ...form, reason: "" });
              list.reload();
            }
          }}
        >
          <Field label="Applies to">
            <select value={form.scopeType} onChange={(e) => setForm({ ...form, scopeType: e.target.value })} aria-label="Applies to">
              <option value="PRODUCT">One product</option>
              <option value="DOMAIN">A domain (risk class)</option>
              <option value="DEFAULT">Every product (default)</option>
            </select>
          </Field>
          {form.scopeType !== "DEFAULT" && (
            <Field label={form.scopeType === "DOMAIN" ? "Domain" : "Product"}>
              <input value={form.scopeValue} onChange={(e) => setForm({ ...form, scopeValue: e.target.value })} required aria-label="Product or domain" placeholder={form.scopeType === "DOMAIN" ? "e.g. Individual Life" : "e.g. Family Funeral"} />
            </Field>
          )}
          <Field label="Functions that sign off">
            <span className="ws-inline-actions">
              {SIGN_OFF_FUNCTIONS.map((fn) => (
                <label key={fn}>
                  <input
                    type="checkbox"
                    checked={form.functions.includes(fn)}
                    onChange={(e) => setForm({ ...form, functions: e.target.checked ? [...form.functions, fn] : form.functions.filter((x) => x !== fn) })}
                  />{" "}
                  {functionLabel(fn)}
                </label>
              ))}
            </span>
          </Field>
          <Field label="Reason" full>
            <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required aria-label="Reason for the change" />
          </Field>
        </FormGrid>
      )}
      <ErrorNote error={action.error || list.error} />
    </Panel>
  );
}

function IncomeInstalments({ session, notify }) {
  const [claim, setClaim] = useState("");
  return (
    <>
      <Panel title="Claim">
        <Field label="Income-protection claim">
          <input value={claim} onChange={(e) => setClaim(e.target.value.trim())} aria-label="Income-protection claim" />
        </Field>
      </Panel>
      {claim && (
        <ResourceTab
          session={session}
          notify={notify}
          key={claim}
          title={"Instalment calendar · " + claim}
          subtitle="Monthly payments from the first payment date to cessation, escalating on each anniversary. Paying settles the next month already due (NS-SH05-006)."
          path={`/group/claims/${claim}/instalments`}
          keys={["sequenceNo", "dueDate", "amount", "status", "paymentReference"]}
          extra={({ call, action }) => (
            <Panel title="Pay the next due instalment">
              <Button busy={action.busy} onClick={() => call("POST", `/group/claims/${claim}/instalments/pay`, { paymentReference: prompt("Payment reference") || "" }, "Instalment paid")}>
                Pay next due
              </Button>
            </Panel>
          )}
        />
      )}
    </>
  );
}

function Rehabilitation({ session, notify }) {
  const [claim, setClaim] = useState("");
  return (
    <>
      <Panel title="Claim">
        <Field label="Group claim reference">
          <input value={claim} onChange={(e) => setClaim(e.target.value.trim())} aria-label="Group claim reference" />
        </Field>
      </Panel>
      {claim && (
        <ResourceTab
          session={session}
          notify={notify}
          key={claim}
          title={"Rehabilitation and review requirements · " + claim}
          subtitle="Blocking requirements hold approval until completed or waived (NS-GL02-004)."
          path={`/group/claims/${claim}/rehabilitation`}
          form={{ title: "Add a requirement", spec: [["requirement", "Requirement", "textarea"], ["dueDate", "Due date", "date"], ["blocking", "Holds approval", "checkbox"]], path: () => `/group/claims/${claim}/rehabilitation`,
            // The API treats a missing flag as blocking; send what the box shows, ticked or not.
            body: (v) => ({ ...v, blocking: Boolean(v.blocking) }) }}
          actions={[{ label: "Complete", when: (r) => r.status === "OPEN", run: (r, { call }) => call("POST", `/group/claims/${claim}/rehabilitation/${r.id}/close`, { status: "COMPLETED", note: prompt("What was done?") || "Completed" }, "Completed") }]}
        />
      )}
    </>
  );
}

function Investments({ session, notify }) {
  const [policy, setPolicy] = useState("");
  const [fund, setFund] = useState("BALANCED");
  // Loading prices happens in the Funds tab; bump this so the Prices list below fetches again and shows them.
  const [pricesVersion, setPricesVersion] = useState(0);
  const pricesLoaded = (method, url, body) => {
    if (body?.fundCode) setFund(String(body.fundCode).trim().toUpperCase());
    setPricesVersion((v) => v + 1);
  };
  return (
    <>
      <ResourceTab
        session={session}
        notify={notify}
        key="funds"
        title="Funds"
        subtitle="Unit-linked funds with charges and the latest approved price (FR-226..235)."
        path="/investments/funds"
        keys={["code", "name", "riskClass", "allocationChargePercent", "managementFeePercent", "status", "latestPrice"]}
        form={{ title: "Mock asset-manager price feed", subtitle: "Generates proposed prices; another person approves each before use.", spec: [["fundCode", "Fund"], ["from", "From", "date"], ["days", "Days", "number"]], path: () => "/investments/prices/mock-feed", submitLabel: "Load prices" }}
        onChanged={pricesLoaded}
      />
      <Panel title="Prices awaiting approval">
        <Field label="Fund">
          <input value={fund} onChange={(e) => setFund(e.target.value.toUpperCase())} aria-label="Fund" />
        </Field>
      </Panel>
      <ResourceTab
        session={session}
        notify={notify}
        key={"prices-" + fund + "-" + pricesVersion}
        title={"Prices · " + fund}
        path={`/investments/funds/${fund}/prices`}
        keys={["id", "priceDate", "bid", "offer", "source", "status", "proposedBy", "approvedBy"]}
        actions={[{ label: "Approve", when: (r) => r.status === "PROPOSED", run: (r, { call }) => call("POST", `/investments/prices/${r.id}/approve`, {}, "Price approved") }]}
      />
      <Panel title="Policy">
        <Field label="Policy reference">
          <input value={policy} onChange={(e) => setPolicy(e.target.value.trim())} aria-label="Policy reference" />
        </Field>
      </Panel>
      {policy && (
        <ResourceTab
          session={session}
          notify={notify}
          key={policy}
          title={"Statement · " + policy}
          path={`/investments/policies/${policy}/statement`}
          keys={["policyRef", "totalValue", "allocations", "holdings"]}
          form={{ title: "Switch funds", spec: [["fromFund", "From fund"], ["toFund", "To fund"], ["percent", "Percent of units", "number"]], path: () => `/investments/policies/${policy}/switch`, submitLabel: "Switch" }}
          extra={({ call, action }) => (
            <Panel title="Allocation">
              <Button busy={action.busy} variant="secondary" onClick={() => call("PUT", `/investments/policies/${policy}/allocation`, { allocations: [{ fundCode: "BALANCED", percent: 60 }, { fundCode: "MONEY", percent: 40 }], instructedBy: "Policyholder (signed form)" }, "Allocation set")}>
                Set 60% Balanced / 40% Money Market
              </Button>
            </Panel>
          )}
        />
      )}
    </>
  );
}

function ExitExportPanel({ session, notify }) {
  const action = useAction(notify);
  const download = async () => {
    await action.run(async () => {
      const r = await fetch("/api/ops/exit-export", { headers: { Authorization: `Bearer ${session.token}` } });
      if (!r.ok) throw new Error("Export refused (" + r.status + ")");
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "nsure-exit-export.zip";
      a.click();
    }, "Exit export downloaded");
  };
  return (
    <Panel title="Exit export" subtitle="Every business table as CSV with a manifest of row counts and checksums, so the insurer can leave with all of its data (NS-NFR-009). Audited.">
      <Button onClick={download} busy={action.busy}>
        Download full export
      </Button>
      <ErrorNote error={action.error} />
    </Panel>
  );
}
