import React, { useState } from "react";
import { CheckCircle2, Link2, Plus, Undo2 } from "lucide-react";
import { request } from "./api";
import { Badge, Button, DataTable, Drawer, ErrorNote, Field, FormGrid, Panel, can, pula, useAction, useResource, when } from "./ui/workspace";

// IL03/IL04 servicing additions: cover episodes and the service case position beside the contract status
// (NS-IL03-006), riders (NS-IL03-002), corrective reversals with their reconciliation (NS-IL03-006), insured lives as
// parties (NS-IL04-001) and the product's dependant eligibility rules (NS-IL04-005).

const COVER = { IN_COVER: ["In cover", "green"], NO_COVER: ["No cover", "red"] };
const CORRECTION = {
  PENDING_APPROVAL: ["Awaiting approval", "amber"],
  APPLIED: ["Reversed", "green"],
  REJECTED: ["Rejected", undefined],
};
const RULE_TYPE = {
  STUDENT: "Student",
  DISABILITY: "Disability",
  STILLBIRTH: "Stillbirth",
  EXTENDED_FAMILY: "Extended family",
};
const tone = (map, key) => {
  const [label, t] = map[key] || [key];
  return <Badge tone={t}>{label}</Badge>;
};

/** The policy's cover episodes and its service case position, each separate from the contract status. */
export function CoverAndService({ v }) {
  const sc = v.serviceCases;
  return (
    <>
      <Panel
        title="Cover episodes"
        subtitle="When the policy was actually in cover. Cover closes when grace runs out unpaid and opens again on reinstatement; the contract status is separate."
      >
        <DataTable
          rows={v.coverEpisodes || []}
          rowKey={(r, i) => i}
          searchFrom={99}
          empty="Cover has not started"
          columns={[
            { key: "coverStatus", label: "Cover", render: (r) => tone(COVER, r.coverStatus) },
            { key: "startedOn", label: "From" },
            { key: "endedOn", label: "To", render: (r) => r.endedOn || "Open" },
            { key: "contractStatus", label: "Contract status then" },
            { key: "reason", label: "Why" },
          ]}
        />
      </Panel>
      {sc && (
        <Panel title="Service cases" subtitle={sc.status}>
          <div className="ws-kv">
            <div>
              <small>Service status</small>
              <Badge tone={sc.state === "CLEAR" ? "green" : "amber"}>{sc.state === "CLEAR" ? "Clear" : "Open work"}</Badge>
            </div>
            <div>
              <small>Open service desk cases</small>
              <strong>{sc.openCases}</strong>
            </div>
            <div>
              <small>Endorsements awaiting a decision</small>
              <strong>{sc.endorsementsHeld}</strong>
            </div>
            <div>
              <small>Corrections awaiting approval</small>
              <strong>{sc.correctionsPending}</strong>
            </div>
          </div>
          {sc.cases.length > 0 && (
            <DataTable
              rows={sc.cases}
              rowKey={(r) => r.ref}
              searchFrom={99}
              columns={[
                { key: "ref", label: "Case" },
                { key: "type", label: "Type" },
                { key: "subject", label: "Subject" },
                { key: "status", label: "Status" },
                { key: "dueAt", label: "Due", render: (r) => (r.dueAt ? when(r.dueAt) : "—") },
              ]}
            />
          )}
        </Panel>
      )}
    </>
  );
}

/** NS-IL03-002: riders on the policy, rated from the product's rider definitions; add or remove by endorsement. */
export function RidersPanel({ v, canAct, onAdd, onRemove }) {
  const active = (v.riders || []).filter((r) => r.status === "ACTIVE");
  return (
    <Panel
      title="Riders"
      subtitle={
        (v.riderOptions || []).length
          ? "This product offers: " + v.riderOptions.map((r) => r.name + " (" + r.code + ")").join(", ") + ". Premiums are rated from the product's rider rates."
          : "This product defines no riders."
      }
      action={
        canAct &&
        (v.riderOptions || []).some((o) => !active.some((r) => r.riderCode === o.code)) && (
          <Button variant="secondary" icon={Plus} onClick={onAdd}>
            Add a rider
          </Button>
        )
      }
    >
      <DataTable
        rows={v.riders || []}
        rowKey={(r) => r.id}
        searchFrom={99}
        empty="No riders on this policy"
        columns={[
          { key: "name", label: "Rider", render: (r) => (r.name || r.riderCode) + " (" + r.riderCode + ")" },
          { key: "coverAmount", label: "Cover", align: "right", render: (r) => (r.coverAmount == null ? "—" : pula(r.coverAmount)) },
          { key: "monthlyPremium", label: "Premium a month", align: "right", render: (r) => pula(r.monthlyPremium) },
          { key: "ratingBasis", label: "Rated as", render: (r) => r.ratingBasis || "Keyed before riders were rated" },
          { key: "effectiveFrom", label: "From", render: (r) => r.effectiveFrom + " · " + (r.endorsementRef || "") },
          {
            key: "status",
            label: "Status",
            render: (r) =>
              r.status === "ACTIVE" ? (
                <Badge tone="green">In force</Badge>
              ) : (
                <Badge>Removed {r.removedFrom}{r.removalEndorsementRef ? " · " + r.removalEndorsementRef : ""}</Badge>
              ),
          },
          {
            key: "act",
            label: "",
            render: (r) =>
              canAct &&
              r.status === "ACTIVE" && (
                <Button variant="secondary" onClick={() => onRemove(r)}>
                  Remove
                </Button>
              ),
          },
        ]}
      />
    </Panel>
  );
}

/**
 * NS-IL03-006: reverse an endorsement applied in error. One person asks with the reason, someone else approves; the
 * premium adjustment it billed is billed back, and the reconciliation is shown.
 */
export function CorrectionsPanel({ session, notify, profile, policyRef, v, onChange }) {
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const manage = can(profile, "MANAGE_SERVICING");
  const approve = can(profile, "APPROVE_ENDORSEMENT");
  const reversible = (v.endorsements || []).filter(
    (e) => e.status === "APPLIED" && !["REPLACE_LIFE"].includes(e.type),
  );
  const submit = async () => {
    const done =
      form.kind === "request"
        ? await action.run(
            () =>
              request(session, "/servicing/policies/" + encodeURIComponent(policyRef) + "/corrections", {
                method: "POST",
                body: { endorsementRef: form.endorsementRef, reason: form.reason },
              }),
            "Correction requested: someone else approves it",
          )
        : await action.run(
            () =>
              request(session, "/servicing/corrections/" + form.ref + "/decision", {
                method: "POST",
                body: { approve: form.approve, note: form.note },
              }),
            form.approve ? "Correction applied" : "Correction rejected",
          );
    if (done) {
      setForm(null);
      onChange();
    }
  };
  return (
    <Panel
      title="Corrections"
      subtitle="An endorsement applied in error is reversed by an approved correction, never edited away. The endorsement and the documents issued stay on the record."
      action={
        manage &&
        reversible.length > 0 && (
          <Button
            variant="secondary"
            icon={Undo2}
            onClick={() => setForm({ kind: "request", endorsementRef: reversible[0].ref, reason: "" })}
          >
            Reverse an endorsement
          </Button>
        )
      }
    >
      <DataTable
        rows={v.corrections || []}
        rowKey={(r) => r.ref}
        searchFrom={99}
        empty="No corrections"
        columns={[
          { key: "ref", label: "Correction" },
          { key: "endorsementRef", label: "Reverses", render: (r) => r.endorsementRef + " · " + r.endorsementType },
          { key: "reason", label: "Reason" },
          { key: "after", label: "Effect" },
          {
            key: "reconciliationNote",
            label: "Reconciliation",
            render: (r) =>
              r.status === "APPLIED"
                ? pula(r.originalAdjustment) + " billed · " + pula(r.reversalAdjustment) + " billed back · net " + pula(r.net)
                : "—",
          },
          { key: "status", label: "Status", render: (r) => tone(CORRECTION, r.status) },
          { key: "requestedBy", label: "By", render: (r) => r.requestedBy + (r.decidedBy ? " / " + r.decidedBy : "") },
          {
            key: "act",
            label: "",
            render: (r) =>
              approve &&
              r.status === "PENDING_APPROVAL" &&
              r.requestedBy !== profile?.username && (
                <Button variant="secondary" icon={CheckCircle2} onClick={() => setForm({ kind: "decide", ref: r.ref, approve: true, note: "" })}>
                  Decide
                </Button>
              ),
          },
        ]}
      />
      {form && (
        <Drawer title={form.kind === "request" ? "Reverse an endorsement" : "Decide " + form.ref} onClose={() => setForm(null)}>
          <FormGrid submitLabel="Save" busy={action.busy} error={action.error} onSubmit={submit}>
            {form.kind === "request" ? (
              <>
                <Field label="Endorsement made in error" full>
                  <select value={form.endorsementRef} onChange={(e) => setForm({ ...form, endorsementRef: e.target.value })}>
                    {reversible.map((e) => (
                      <option key={e.ref} value={e.ref}>
                        {e.ref} · {e.type} · {e.after}
                      </option>
                    ))}
                  </select>
                  <small className="ws-hint">The latest applied endorsement is reversed first; later ones must be reversed before earlier ones.</small>
                </Field>
                <Field label="What was wrong" full>
                  <textarea value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} rows={3} required />
                </Field>
              </>
            ) : (
              <>
                <Field label="Decision" full>
                  <select value={form.approve ? "yes" : "no"} onChange={(e) => setForm({ ...form, approve: e.target.value === "yes" })}>
                    <option value="yes">Approve: reverse the endorsement and bill back its adjustment</option>
                    <option value="no">Reject</option>
                  </select>
                </Field>
                <Field label="Note" full>
                  <textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} rows={3} required />
                </Field>
              </>
            )}
          </FormGrid>
        </Drawer>
      )}
    </Panel>
  );
}

/** NS-IL04-001: the party and the dated relationship of a life, for the lives table. */
export function partyOf(life) {
  if (!life.partyRef) return "Not linked yet";
  return (
    life.partyRef +
    " · " +
    (life.relationshipFrom || "") +
    (life.relationshipTo ? " to " + life.relationshipTo : " onward") +
    (life.eligibilityBasis
      ? " · " + (RULE_TYPE[life.eligibilityBasis] || life.eligibilityBasis) + (life.eligibleUntil ? " until " + life.eligibleUntil : "")
      : "")
  );
}

/** NS-IL04-005 and NS-IL04-001 administration, on the Product rules tab. */
export function EligibilityAndRiders({ session, notify, profile, products }) {
  const rules = useResource(session, "/servicing/eligibility-rules", []);
  const riders = useResource(session, "/servicing/riders", []);
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const manageRules = can(profile, "MANAGE_BENEFIT_RULE");
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const submit = async () => {
    const { kind, id, ...body } = form;
    let done;
    if (kind === "propose") {
      done = await action.run(() => request(session, "/servicing/eligibility-rules", { method: "POST", body }), "Rule proposed: someone else approves it");
    } else if (kind === "decide") {
      done = await action.run(
        () => request(session, "/servicing/eligibility-rules/" + id + "/decision", { method: "POST", body: { approve: body.approve, note: body.note } }),
        body.approve ? "Rule approved" : "Rule rejected",
      );
    } else {
      const rates = (body.rates || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((band) => {
          const [ages, rate] = band.split(":");
          const [ageFrom, ageTo] = (ages || "").split("-");
          return { ageFrom: Number(ageFrom), ageTo: Number(ageTo), ratePerMille: rate };
        });
      done = await action.run(() => request(session, "/servicing/riders", { method: "PUT", body: { ...body, rates } }), "Rider saved");
    }
    if (done) {
      setForm(null);
      rules.reload();
      riders.reload();
    }
  };
  const link = async () => {
    const done = await action.run(() => request(session, "/servicing/lives/link-parties", { method: "POST" }));
    if (done) notify(done.data.created ? done.data.created + " insured life/lives linked to parties" : "Every insured life is already a party", "success");
  };
  const productNames = (products || []).map((p) => p.name);
  return (
    <>
      <Panel
        title="Dependant eligibility rules"
        subtitle="Student, disability, stillbirth and extended-family eligibility applies to a product only once a rule is approved by a second person. Age reviews and additions use the approved rule."
        action={
          manageRules && (
            <Button
              icon={Plus}
              onClick={() =>
                setForm({
                  kind: "propose",
                  product: productNames[0] || "",
                  ruleType: "STUDENT",
                  relationships: "Child",
                  maxAge: "",
                  maxCount: "",
                  minGestationWeeks: "",
                  benefitPercent: "",
                  evidenceRequired: "",
                  evidenceValidityMonths: "",
                  description: "",
                })
              }
            >
              Propose rule
            </Button>
          )
        }
      >
        <ErrorNote error={rules.error} />
        <DataTable
          rows={rules.data}
          loading={rules.loading}
          rowKey={(r) => r.id}
          searchFrom={99}
          empty="No rules: no product supplies these eligibilities"
          columns={[
            { key: "product", label: "Product" },
            { key: "ruleType", label: "Rule", render: (r) => RULE_TYPE[r.ruleType] || r.ruleType },
            { key: "relationships", label: "For", render: (r) => (r.relationships || []).join(", ") || "Any" },
            {
              key: "terms",
              label: "Terms",
              render: (r) =>
                [
                  r.maxAge != null && "to age " + r.maxAge,
                  r.maxCount != null && "at most " + r.maxCount,
                  r.minGestationWeeks != null && r.minGestationWeeks + "+ weeks",
                  r.benefitPercent != null && Number(r.benefitPercent) + "% of child cover",
                  r.evidenceValidityMonths != null && "confirmed every " + r.evidenceValidityMonths + " months",
                ]
                  .filter(Boolean)
                  .join(" · ") || "—",
            },
            { key: "evidenceRequired", label: "Evidence" },
            {
              key: "status",
              label: "Status",
              render: (r) => <Badge tone={r.status === "APPROVED" ? "green" : r.status === "PROPOSED" ? "amber" : undefined}>{r.status}</Badge>,
            },
            { key: "proposedBy", label: "By", render: (r) => r.proposedBy + (r.decidedBy ? " / " + r.decidedBy : "") },
            {
              key: "act",
              label: "",
              render: (r) =>
                manageRules &&
                r.status === "PROPOSED" &&
                r.proposedBy !== profile?.username && (
                  <Button variant="secondary" onClick={() => setForm({ kind: "decide", id: r.id, approve: true, note: "" })}>
                    Decide
                  </Button>
                ),
            },
          ]}
        />
      </Panel>

      <Panel
        title="Riders"
        subtitle="The riders each product defines and how their premium is rated: a flat monthly premium, or per 1,000 of rider cover by the main life's age band."
        action={
          manageRules && (
            <Button
              icon={Plus}
              onClick={() =>
                setForm({
                  kind: "rider",
                  product: productNames[0] || "",
                  riderCode: "",
                  name: "",
                  description: "",
                  rateBasis: "PER_MILLE",
                  flatPremium: "",
                  minCover: "",
                  maxCover: "",
                  defaultCover: "",
                  maxEntryAge: "",
                  wording: "",
                  rates: "18-40:0.25, 41-55:0.40",
                  active: true,
                })
              }
            >
              Add rider
            </Button>
          )
        }
      >
        <ErrorNote error={riders.error} />
        <DataTable
          rows={riders.data}
          loading={riders.loading}
          rowKey={(r) => r.id}
          searchFrom={99}
          empty="No riders defined"
          columns={[
            { key: "product", label: "Product" },
            { key: "code", label: "Rider", render: (r) => r.name + " (" + r.code + ")" },
            {
              key: "rating",
              label: "Rating",
              render: (r) =>
                r.rateBasis === "FLAT"
                  ? "Flat " + pula(r.flatPremium) + " a month"
                  : (r.rates || []).map((b) => b.ageFrom + "–" + b.ageTo + ": " + Number(b.ratePerMille)).join(" · ") + " per 1,000",
            },
            {
              key: "cover",
              label: "Cover",
              render: (r) =>
                (r.minCover != null ? pula(r.minCover) : "") + (r.maxCover != null ? " – " + pula(r.maxCover) : "") || (r.defaultCover != null ? pula(r.defaultCover) : "—"),
            },
            { key: "maxEntryAge", label: "Up to age", align: "right", render: (r) => r.maxEntryAge ?? "—" },
            { key: "active", label: "Status", render: (r) => <Badge tone={r.active ? "green" : undefined}>{r.active ? "Offered" : "Withdrawn"}</Badge> },
          ]}
        />
      </Panel>

      {can(profile, "MANAGE_SERVICING") && (
        <Panel
          title="Insured lives as parties"
          subtitle="Every insured life is a party with a dated relationship to the principal life. New lives are linked when they are added; this links any life held from before (it also runs daily)."
          action={
            <Button variant="secondary" icon={Link2} busy={action.busy} onClick={link}>
              Link existing lives
            </Button>
          }
        >
          <ErrorNote error={action.error} />
        </Panel>
      )}

      {form && (
        <Drawer
          title={form.kind === "propose" ? "Propose an eligibility rule" : form.kind === "decide" ? "Decide the rule" : "Rider definition"}
          onClose={() => setForm(null)}
        >
          <FormGrid submitLabel="Save" busy={action.busy} error={action.error} onSubmit={submit}>
            {form.kind === "decide" && (
              <>
                <Field label="Decision" full>
                  <select value={form.approve ? "yes" : "no"} onChange={(e) => setForm({ ...form, approve: e.target.value === "yes" })}>
                    <option value="yes">Approve: the product supplies this eligibility</option>
                    <option value="no">Reject</option>
                  </select>
                </Field>
                <Field label="Note" full>
                  <textarea value={form.note} onChange={set("note")} rows={3} required />
                </Field>
              </>
            )}
            {(form.kind === "propose" || form.kind === "rider") && (
              <Field label="Product">
                <select value={form.product} onChange={set("product")}>
                  {productNames.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {form.kind === "propose" && (
              <>
                <Field label="Rule">
                  <select value={form.ruleType} onChange={set("ruleType")}>
                    {Object.entries(RULE_TYPE).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Relationships" hint="Comma-separated, e.g. Child or Parents,Sibling">
                  <input value={form.relationships} onChange={set("relationships")} />
                </Field>
                <Field label={form.ruleType === "EXTENDED_FAMILY" ? "Oldest entry age" : "Cover may continue to age"}>
                  <input type="number" value={form.maxAge} onChange={set("maxAge")} />
                </Field>
                {form.ruleType === "EXTENDED_FAMILY" && (
                  <Field label="How many may be covered">
                    <input type="number" value={form.maxCount} onChange={set("maxCount")} />
                  </Field>
                )}
                {form.ruleType === "STILLBIRTH" && (
                  <>
                    <Field label="Minimum weeks of pregnancy">
                      <input type="number" value={form.minGestationWeeks} onChange={set("minGestationWeeks")} />
                    </Field>
                    <Field label="Benefit (% of child cover)">
                      <input type="number" value={form.benefitPercent} onChange={set("benefitPercent")} />
                    </Field>
                  </>
                )}
                {form.ruleType === "STUDENT" && (
                  <Field label="Evidence holds for (months)">
                    <input type="number" value={form.evidenceValidityMonths} onChange={set("evidenceValidityMonths")} />
                  </Field>
                )}
                <Field label="Evidence required" full>
                  <input value={form.evidenceRequired} onChange={set("evidenceRequired")} required />
                </Field>
                <Field label="Description" full>
                  <textarea value={form.description} onChange={set("description")} rows={2} required />
                </Field>
              </>
            )}
            {form.kind === "rider" && (
              <>
                <Field label="Code">
                  <input value={form.riderCode} onChange={set("riderCode")} placeholder="e.g. ADB" required />
                </Field>
                <Field label="Name">
                  <input value={form.name} onChange={set("name")} required />
                </Field>
                <Field label="Rated">
                  <select value={form.rateBasis} onChange={set("rateBasis")}>
                    <option value="PER_MILLE">Per 1,000 of cover, by age band</option>
                    <option value="FLAT">Flat monthly premium</option>
                  </select>
                </Field>
                {form.rateBasis === "FLAT" ? (
                  <Field label="Monthly premium">
                    <input type="number" step="0.01" value={form.flatPremium} onChange={set("flatPremium")} required />
                  </Field>
                ) : (
                  <Field label="Rates per 1,000 a month" hint="Age bands, e.g. 18-40:0.25, 41-55:0.40">
                    <input value={form.rates} onChange={set("rates")} required />
                  </Field>
                )}
                <Field label="Minimum cover">
                  <input type="number" value={form.minCover} onChange={set("minCover")} />
                </Field>
                <Field label="Maximum cover">
                  <input type="number" value={form.maxCover} onChange={set("maxCover")} />
                </Field>
                <Field label="Default cover">
                  <input type="number" value={form.defaultCover} onChange={set("defaultCover")} />
                </Field>
                <Field label="Added up to age">
                  <input type="number" value={form.maxEntryAge} onChange={set("maxEntryAge")} />
                </Field>
                <Field label="Wording printed on the schedule" full>
                  <textarea value={form.wording} onChange={set("wording")} rows={3} />
                </Field>
              </>
            )}
          </FormGrid>
        </Drawer>
      )}
    </>
  );
}
