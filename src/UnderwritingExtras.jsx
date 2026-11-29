import React, { useState } from "react";
import { CheckCircle2, Plus, Trash2 } from "lucide-react";
import { request } from "./api";
import { Badge, Button, DataTable, Drawer, ErrorNote, Field, FormGrid, Panel, can, pula, useAction, useResource, when } from "./ui/workspace";

// IL02 additions: per-life / per-benefit decision lines and the conditions of a conditional offer (NS-IL02-003),
// overrides above authority with their reason and approver, and authority limits by product (NS-IL02-004).

export const LINE_DECISION = {
  ACCEPT_STANDARD: "Accept (standard)",
  ACCEPT_WITH_TERMS: "Accept with terms",
  POSTPONE: "Postpone",
  DECLINE: "Decline",
};
const CONDITION = { OPEN: ["Not met", "amber"], MET: ["Met", "green"], WAIVED: ["Waived", undefined], SUPERSEDED: ["Replaced", undefined] };
const OVERRIDE = { PENDING: ["Awaiting a senior underwriter", "amber"], APPROVED: ["Approved", "green"], REJECTED: ["Rejected", "red"] };
const tone = (map, key) => {
  const [label, t] = map[key] || [key];
  return <Badge tone={t}>{label}</Badge>;
};

/** The lines and conditions of a decision being made, as the decision form edits them. */
export function LinesEditor({ d, form, setForm }) {
  const lives = d.lives.length ? d.lives : [{ id: "", fullName: d.underwritingCase.customerName, relationship: "Applicant" }];
  const lines = form.lines || [];
  const conditions = form.conditions || [];
  const setLine = (i, key, value) => setForm({ ...form, lines: lines.map((l, j) => (j === i ? { ...l, [key]: value } : l)) });
  return (
    <>
      <Field label="Per life and benefit (optional)" full hint="Each line is one life and one benefit; lives without a line follow the case decision.">
        {lines.map((l, i) => (
          <div key={i} className="ws-row-actions" style={{ flexWrap: "wrap", marginBottom: 6 }}>
            <select value={l.lifeId} onChange={(e) => setLine(i, "lifeId", e.target.value)} aria-label="Life">
              {lives.map((life) => (
                <option key={life.id || "applicant"} value={life.id || ""}>
                  {life.fullName} ({life.relationship})
                </option>
              ))}
            </select>
            <select value={l.benefit} onChange={(e) => setLine(i, "benefit", e.target.value)} aria-label="Benefit">
              {(d.benefits || []).map((b) => (
                <option key={b.code} value={b.code}>
                  {b.code === "BASE" ? "Plan cover" : b.name}
                </option>
              ))}
            </select>
            <select value={l.decision} onChange={(e) => setLine(i, "decision", e.target.value)} aria-label="Line decision">
              {Object.entries(LINE_DECISION).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            {l.decision === "ACCEPT_WITH_TERMS" && (
              <>
                {l.benefit === "BASE" && (
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Loading %"
                    value={l.loadingPercent}
                    onChange={(e) => setLine(i, "loadingPercent", e.target.value)}
                    style={{ width: 110 }}
                  />
                )}
                <input placeholder="Exclusion" value={l.exclusion} onChange={(e) => setLine(i, "exclusion", e.target.value)} />
              </>
            )}
            {l.decision === "POSTPONE" && (
              <input type="date" value={l.postponeUntil} onChange={(e) => setLine(i, "postponeUntil", e.target.value)} />
            )}
            <Button type="button" variant="secondary" icon={Trash2} onClick={() => setForm({ ...form, lines: lines.filter((_, j) => j !== i) })}>
              Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="secondary"
          icon={Plus}
          onClick={() =>
            setForm({
              ...form,
              lines: [
                ...lines,
                {
                  lifeId: lives[0].id ? String(lives[0].id) : "",
                  benefit: "BASE",
                  decision: form.decision === "ACCEPT_STANDARD" ? "ACCEPT_STANDARD" : "ACCEPT_WITH_TERMS",
                  loadingPercent: "",
                  exclusion: "",
                  postponeUntil: "",
                },
              ],
            })
          }
        >
          Add a line
        </Button>
      </Field>
      {["ACCEPT_STANDARD", "ACCEPT_WITH_TERMS"].includes(form.decision) && (
        <Field label="Conditions of the offer" full hint="One per line. Each must be met (or waived by an underwriter) before the policy can be issued.">
          <textarea
            rows={2}
            value={conditions.join("\n")}
            onChange={(e) => setForm({ ...form, conditions: e.target.value.split("\n") })}
            placeholder="e.g. Signed exclusion endorsement returned"
          />
        </Field>
      )}
      <Field label="Above my authority" full>
        <label className="ri-product">
          <input type="checkbox" checked={Boolean(form.override)} onChange={(e) => setForm({ ...form, override: e.target.checked })} />
          <span>Ask a senior underwriter to approve this decision as an override</span>
        </label>
      </Field>
      {form.override && (
        <Field label="Why the decision should stand above your authority" full>
          <textarea rows={2} value={form.overrideReason || ""} onChange={(e) => setForm({ ...form, overrideReason: e.target.value })} required />
        </Field>
      )}
    </>
  );
}

/** The request body for a decision with its lines and conditions. */
export function decisionBody(form) {
  return {
    decision: form.decision,
    loadingPercent: form.loadingPercent,
    exclusion: form.exclusion,
    postponeUntil: form.postponeUntil,
    reason: form.reason,
    lines: (form.lines || []).map((l) => ({
      lifeId: l.lifeId || undefined,
      benefit: l.benefit,
      decision: l.decision,
      loadingPercent: l.loadingPercent || undefined,
      exclusion: l.exclusion || undefined,
      postponeUntil: l.postponeUntil || undefined,
    })),
    conditions: (form.conditions || []).map((c) => c.trim()).filter(Boolean),
    overrideReason: form.override ? form.overrideReason : undefined,
  };
}

/** The latest decision's lines, the offer's conditions (resolvable) and any overrides (decidable). */
export function CaseExtras({ session, notify, profile, d, onData }) {
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const c = d.underwritingCase;
  const path = "/underwriting/cases/" + encodeURIComponent(c.ref);
  const latest = Math.max(0, ...(d.decisionLines || []).map((l) => l.sequenceNo));
  const lines = (d.decisionLines || []).filter((l) => l.sequenceNo === latest);
  const canResolve = can(profile, "UNDERWRITE_APPLICATION") || can(profile, "UPDATE_APPLICATION");
  const submit = async () => {
    const done =
      form.kind === "condition"
        ? await action.run(
            () => request(session, path + "/conditions/" + form.id + "/resolve", { method: "POST", body: { status: form.status, note: form.note } }),
            form.status === "MET" ? "Condition met" : "Condition waived",
          )
        : await action.run(
            () => request(session, "/underwriting/overrides/" + form.id + "/decision", { method: "POST", body: { approve: form.approve, note: form.note } }),
            form.approve ? "Override approved: the decision is recorded" : "Override rejected",
          );
    if (done) {
      onData(done.data);
      setForm(null);
    }
  };
  return (
    <>
      {d.unmetConditions?.length > 0 && (
        <p className="ws-hint">
          <Badge tone="amber">Conditional offer</Badge> Not yet met: {d.unmetConditions.join("; ")}. The policy cannot be issued until each is met or waived.
        </p>
      )}
      {lines.length > 0 && (
        <Panel title="Decision by life and benefit" subtitle="The latest decision's lines; earlier ones stay in the history.">
          <DataTable
            rows={lines}
            rowKey={(r) => r.id}
            searchFrom={99}
            columns={[
              { key: "lifeName", label: "Life" },
              { key: "benefitCode", label: "Benefit", render: (r) => (r.benefitCode === "BASE" ? "Plan cover" : (d.benefits || []).find((b) => b.code === r.benefitCode)?.name || r.benefitCode) },
              { key: "decision", label: "Decision", render: (r) => LINE_DECISION[r.decision] || r.decision },
              {
                key: "terms",
                label: "Terms",
                render: (r) =>
                  [r.loadingPercent != null && "Loading " + Number(r.loadingPercent) + "%", r.exclusion && "Exclusion: " + r.exclusion, r.postponeUntil && "Until " + r.postponeUntil]
                    .filter(Boolean)
                    .join(" · ") || "—",
              },
              { key: "reason", label: "Reason" },
            ]}
          />
        </Panel>
      )}
      {(d.conditions || []).length > 0 && (
        <Panel title="Conditions of the offer">
          <DataTable
            rows={d.conditions}
            rowKey={(r) => r.id}
            searchFrom={99}
            columns={[
              { key: "text", label: "Condition" },
              { key: "offerVersion", label: "Offer", render: (r) => "v" + r.offerVersion },
              { key: "dueDate", label: "Due", render: (r) => r.dueDate || "—" },
              { key: "status", label: "Status", render: (r) => tone(CONDITION, r.status) },
              { key: "resolvedBy", label: "By", render: (r) => (r.resolvedBy ? r.resolvedBy + " · " + when(r.resolvedAt) + (r.resolutionNote ? " · " + r.resolutionNote : "") : "—") },
              {
                key: "act",
                label: "",
                render: (r) =>
                  canResolve &&
                  r.status === "OPEN" && (
                    <Button variant="secondary" icon={CheckCircle2} onClick={() => setForm({ kind: "condition", id: r.id, status: "MET", note: "" })}>
                      Record
                    </Button>
                  ),
              },
            ]}
          />
        </Panel>
      )}
      {(d.overrides || []).length > 0 && (
        <Panel title="Overrides" subtitle="Decisions asked for above the requester's authority. A senior underwriter whose own authority covers it approves; the reason and the approver stay on the decision.">
          <DataTable
            rows={d.overrides}
            rowKey={(r) => r.id}
            searchFrom={99}
            columns={[
              { key: "decision", label: "Decision", render: (r) => LINE_DECISION[r.decision] || r.decision },
              { key: "overrideReason", label: "Reason" },
              { key: "authorityGap", label: "Above authority because" },
              { key: "status", label: "Status", render: (r) => tone(OVERRIDE, r.status) },
              { key: "requestedBy", label: "By", render: (r) => r.requestedBy + (r.decidedBy ? " / " + r.decidedBy : "") },
              {
                key: "act",
                label: "",
                render: (r) =>
                  can(profile, "UNDERWRITE_APPLICATION") &&
                  r.status === "PENDING" &&
                  r.requestedBy !== profile?.username && (
                    <Button variant="secondary" onClick={() => setForm({ kind: "override", id: r.id, approve: true, note: "" })}>
                      Decide
                    </Button>
                  ),
              },
            ]}
          />
        </Panel>
      )}
      {form && (
        <Drawer title={form.kind === "condition" ? "Record the condition" : "Decide the override"} onClose={() => setForm(null)}>
          <FormGrid submitLabel="Save" busy={action.busy} error={action.error} onSubmit={submit}>
            {form.kind === "condition" ? (
              <Field label="Outcome" full>
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option value="MET">Met</option>
                  {can(profile, "UNDERWRITE_APPLICATION") && <option value="WAIVED">Waived (underwriter)</option>}
                </select>
              </Field>
            ) : (
              <Field label="Decision" full>
                <select value={form.approve ? "yes" : "no"} onChange={(e) => setForm({ ...form, approve: e.target.value === "yes" })}>
                  <option value="yes">Approve: record the decision as asked</option>
                  <option value="no">Reject</option>
                </select>
              </Field>
            )}
            <Field label="Note" full>
              <textarea rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} required />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </>
  );
}

/** Every override waiting for a senior underwriter (Overrides tab). */
export function OverrideQueue({ session, onOpen }) {
  const rows = useResource(session, "/underwriting/overrides", []);
  return (
    <Panel title="Overrides" subtitle="Decisions asked for above the requester's authority, newest first. Open the case to approve or reject.">
      <ErrorNote error={rows.error} />
      <DataTable
        rows={rows.data}
        loading={rows.loading}
        rowKey={(r) => r.id}
        onRowClick={(r) => onOpen(r.caseRef)}
        empty="No overrides"
        columns={[
          { key: "caseRef", label: "Case" },
          { key: "customerName", label: "Applicant" },
          { key: "product", label: "Product" },
          { key: "decision", label: "Decision", render: (r) => LINE_DECISION[r.decision] || r.decision },
          { key: "authorityGap", label: "Above authority because" },
          { key: "status", label: "Status", render: (r) => tone(OVERRIDE, r.status) },
          { key: "requestedBy", label: "Asked by", render: (r) => r.requestedBy + " · " + when(r.requestedAt) },
        ]}
      />
    </Panel>
  );
}

/** NS-IL02-004: limits for named products, beside a role's general limit. */
export function ProductAuthorities({ session, notify, profile, rows, onData }) {
  const products = useResource(session, "/public/products", []);
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const flat = (rows || []).flatMap((r) => (r.productLimits || []).map((p) => ({ ...p, roleId: r.roleId, role: r.role })));
  const submit = async (remove) => {
    const body = remove
      ? { product: form.product }
      : { product: form.product, maxSumAssured: form.maxSumAssured, maxLoadingPercent: form.maxLoadingPercent, decisionTypes: form.decisionTypes };
    const done = await action.run(
      () => request(session, "/underwriting/authorities/" + form.roleId, { method: "PUT", body }),
      remove ? "Product limit removed" : "Product limit saved",
    );
    if (done) {
      onData(done.data);
      setForm(null);
    }
  };
  return (
    <Panel
      title="Authority by product"
      subtitle="A role's limits for a named product replace its general limits for that product."
      action={
        can(profile, "MANAGE_UNDERWRITING") &&
        (rows || []).length > 0 && (
          <Button
            variant="secondary"
            icon={Plus}
            onClick={() =>
              setForm({
                roleId: rows[0].roleId,
                product: (products.data || [])[0]?.name || "",
                maxSumAssured: "",
                maxLoadingPercent: "",
                decisionTypes: Object.keys(LINE_DECISION),
              })
            }
          >
            Add product limit
          </Button>
        )
      }
    >
      <DataTable
        rows={flat}
        rowKey={(r) => r.roleId + r.product}
        searchFrom={99}
        empty="No product-specific limits: every role's general limits apply to all products"
        columns={[
          { key: "role", label: "Role" },
          { key: "product", label: "Product" },
          { key: "maxSumAssured", label: "May decide up to", align: "right", render: (r) => pula(r.maxSumAssured) },
          { key: "maxLoadingPercent", label: "Loading up to", align: "right", render: (r) => (r.maxLoadingPercent == null ? "Not limited" : Number(r.maxLoadingPercent) + "%") },
          { key: "decisionTypes", label: "Decision types", render: (r) => (r.decisionTypes ? r.decisionTypes.map((t) => LINE_DECISION[t] || t).join(", ") : "All") },
          {
            key: "act",
            label: "",
            render: (r) =>
              can(profile, "MANAGE_UNDERWRITING") && (
                <Button
                  variant="secondary"
                  onClick={() =>
                    setForm({
                      roleId: r.roleId,
                      product: r.product,
                      maxSumAssured: r.maxSumAssured,
                      maxLoadingPercent: r.maxLoadingPercent ?? "",
                      decisionTypes: r.decisionTypes || Object.keys(LINE_DECISION),
                      existing: true,
                    })
                  }
                >
                  Change
                </Button>
              ),
          },
        ]}
      />
      {form && (
        <Drawer title="Authority for a product" onClose={() => setForm(null)}>
          <FormGrid
            submitLabel="Save"
            busy={action.busy}
            error={action.error}
            onSubmit={() => submit(false)}
            extra={
              form.existing && (
                <Button type="button" variant="secondary" onClick={() => submit(true)}>
                  Remove
                </Button>
              )
            }
          >
            <Field label="Role">
              <select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })} disabled={form.existing}>
                {(rows || []).map((r) => (
                  <option key={r.roleId} value={r.roleId}>
                    {r.role}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Product">
              <select value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })} disabled={form.existing}>
                {(products.data || []).map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="May decide up to (total cover)">
              <input type="number" min="1" value={form.maxSumAssured} onChange={(e) => setForm({ ...form, maxSumAssured: e.target.value })} required />
            </Field>
            <Field label="Largest loading (%)" hint="Blank: not limited">
              <input type="number" min="0" value={form.maxLoadingPercent} onChange={(e) => setForm({ ...form, maxLoadingPercent: e.target.value })} />
            </Field>
            <Field label="Decision types" full>
              {Object.entries(LINE_DECISION).map(([key, label]) => (
                <label key={key} className="ri-product">
                  <input
                    type="checkbox"
                    checked={form.decisionTypes.includes(key)}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        decisionTypes: e.target.checked ? [...form.decisionTypes, key] : form.decisionTypes.filter((t) => t !== key),
                      })
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </Panel>
  );
}
