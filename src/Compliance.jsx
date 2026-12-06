import React, { useState } from "react";
import { Plus } from "lucide-react";
import { request } from "./api";
import { Badge, Button, DataTable, Drawer, ErrorNote, Field, FormGrid, Heading, Panel, Tabs, can, useAction, useResource } from "./ui/workspace";

// NS-SH11-006: data-subject (privacy) requests and fraud referrals.
export default function Compliance({ session, notify, profile }) {
  const [tab, setTab] = useState(can(profile, "MANAGE_PRIVACY_REQUEST") || can(profile, "DECIDE_PRIVACY_REQUEST") ? "privacy" : "fraud");
  return (
    <>
      <Heading
        eyebrow="SECURITY & COMPLIANCE"
        title="Compliance cases"
        subtitle="Privacy requests are answered from the customer's own records by their due date; fraud referrals hold a claim until someone other than the referrer concludes them."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          ["privacy", "Privacy requests"],
          ["fraud", "Fraud referrals"],
        ]}
      />
      {tab === "privacy" ? <PrivacyRequests session={session} notify={notify} profile={profile} /> : <FraudReferrals session={session} notify={notify} profile={profile} />}
    </>
  );
}

const TYPES = ["ACCESS", "PORTABILITY", "CORRECTION", "ERASURE", "RESTRICTION", "OBJECTION"];
const CHANNELS = ["PORTAL", "EMAIL", "PHONE", "WALK_IN", "LETTER"];

function PrivacyRequests({ session, notify, profile }) {
  const list = useResource(session, "/compliance/privacy-requests", []);
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const [open, setOpen] = useState(null);
  const [pack, setPack] = useState(null);
  const [verify, setVerify] = useState("");
  const [decision, setDecision] = useState({ outcome: "FULFILLED", reason: "" });
  const manage = can(profile, "MANAGE_PRIVACY_REQUEST");
  const decide = can(profile, "DECIDE_PRIVACY_REQUEST");

  const refresh = (ref) => {
    list.reload();
    if (ref) request(session, "/compliance/privacy-requests").then((r) => setOpen((r.data || []).find((x) => x.ref === ref) || null));
  };
  const log = async () => {
    const r = await action.run(() => request(session, "/compliance/privacy-requests", { method: "POST", body: form }), "Privacy request logged");
    if (r) {
      setForm(null);
      list.reload();
    }
  };
  const verifyIdentity = async () => {
    const r = await action.run(() => request(session, `/compliance/privacy-requests/${open.ref}/verify-identity`, { method: "POST", body: { method: verify } }), "Identity verified");
    if (r) refresh(open.ref);
  };
  const loadPack = async () => {
    const r = await action.run(() => request(session, `/compliance/privacy-requests/${open.ref}/data-package`));
    if (r) setPack(r.data);
  };
  const submitDecision = async () => {
    const r = await action.run(() => request(session, `/compliance/privacy-requests/${open.ref}/decision`, { method: "POST", body: decision }), "Request decided");
    if (r) refresh(open.ref);
  };

  return (
    <Panel
      title="Privacy (data-subject) requests"
      subtitle="Nothing is released before the requester's identity is verified; a request is decided by someone other than the person who logged it."
      action={manage ? <Button icon={Plus} onClick={() => setForm({ customerRef: "", requestType: "ACCESS", channel: "EMAIL", detail: "" })}>Log request</Button> : null}
    >
      <ErrorNote error={list.error} />
      <DataTable
        rows={list.data}
        loading={list.loading}
        rowKey={(r) => r.ref}
        onRowClick={(r) => {
          setPack(null);
          setVerify("");
          setDecision({ outcome: "FULFILLED", reason: "" });
          setOpen(r);
        }}
        empty="No privacy requests"
        columns={[
          { key: "ref", label: "Request", render: (r) => <span className="ws-mono">{r.ref}</span> },
          { key: "customerRef", label: "Customer" },
          { key: "requestType", label: "Type" },
          { key: "channel", label: "Channel" },
          { key: "dueOn", label: "Due", render: (r) => (r.overdue ? <Badge tone="red">{r.dueOn}</Badge> : r.dueOn) },
          { key: "status", label: "Status", render: (r) => <Badge>{r.status.replace("_", " ")}</Badge> },
          { key: "outcome", label: "Outcome", render: (r) => r.outcome || "—" },
        ]}
      />
      {form && (
        <Drawer title="Log a privacy request" description="The due date follows the insurer's response period." onClose={() => setForm(null)}>
          <FormGrid submitLabel="Log request" busy={action.busy} error={action.error} onSubmit={log}>
            <Field label="Customer reference">
              <input value={form.customerRef} onChange={(e) => setForm({ ...form, customerRef: e.target.value })} required />
            </Field>
            <Field label="Type">
              <select value={form.requestType} onChange={(e) => setForm({ ...form, requestType: e.target.value })}>
                {TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Channel">
              <select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}>
                {CHANNELS.map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="What was asked" full>
              <textarea value={form.detail} onChange={(e) => setForm({ ...form, detail: e.target.value })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {open && (
        <Drawer title={open.ref + " · " + open.requestType} description={"Customer " + open.customerRef + " · due " + open.dueOn} size="lg" onClose={() => setOpen(null)}>
          <ErrorNote error={action.error} />
          <p className="ws-hint">{open.detail || "No detail recorded."}</p>
          <p>
            Identity: {open.identityVerifiedBy ? `verified by ${open.identityVerifiedBy} (${open.identityMethod})` : "not verified"}
          </p>
          {open.status !== "CLOSED" && manage && !open.identityVerifiedBy && (
            <div className="field-grid">
              <Field label="How the identity was verified" full>
                <input value={verify} onChange={(e) => setVerify(e.target.value)} placeholder="e.g. Omang seen at branch" />
              </Field>
              <Button busy={action.busy} onClick={verifyIdentity} disabled={verify.trim().length < 5}>Record verification</Button>
            </div>
          )}
          {["ACCESS", "PORTABILITY"].includes(open.requestType) && open.identityVerifiedBy && (
            <Button variant="secondary" busy={action.busy} onClick={loadPack}>Prepare data package</Button>
          )}
          {pack && <pre style={{ whiteSpace: "pre-wrap", maxHeight: 360, overflow: "auto" }}>{JSON.stringify(pack, null, 2)}</pre>}
          {open.status !== "CLOSED" && decide && open.createdBy !== profile?.username && (
            <div className="field-grid">
              <Field label="Outcome">
                <select value={decision.outcome} onChange={(e) => setDecision({ ...decision, outcome: e.target.value })}>
                  <option>FULFILLED</option>
                  <option>PARTLY_FULFILLED</option>
                  <option>REFUSED</option>
                </select>
              </Field>
              <Field label="Reason and legal basis" full>
                <textarea value={decision.reason} onChange={(e) => setDecision({ ...decision, reason: e.target.value })} />
              </Field>
              {["ERASURE", "CORRECTION"].includes(open.requestType) && decision.outcome !== "REFUSED" && (
                <Field label="Change that carried it out" hint="The contact change, endorsement or other record that made the change" full>
                  <input value={decision.actionRef || ""} onChange={(e) => setDecision({ ...decision, actionRef: e.target.value })} placeholder="e.g. CCH-00012" />
                </Field>
              )}
              {open.requestType === "ERASURE" && decision.outcome !== "REFUSED" && (
                <Field label="What was removed and what is kept by law" full>
                  <textarea
                    value={decision.retained || ""}
                    onChange={(e) => setDecision({ ...decision, retained: e.target.value })}
                    placeholder="e.g. Marketing consent and old contact details removed; policy and claim records kept for the retention period."
                  />
                </Field>
              )}
              <Button busy={action.busy} onClick={submitDecision} disabled={decision.reason.trim().length < 10}>Decide</Button>
            </div>
          )}
          {open.status === "CLOSED" && <p>Decided {open.outcome} by {open.decidedBy}: {open.decisionReason}</p>}
          {open.status === "CLOSED" && open.actionRef && <p>Carried out by {open.actionRef}.</p>}
          {open.status === "CLOSED" && open.retained && <p>Removed and kept: {open.retained}</p>}
        </Drawer>
      )}
    </Panel>
  );
}

function FraudReferrals({ session, notify, profile }) {
  const list = useResource(session, can(profile, "MANAGE_FRAUD_REFERRAL") ? "/compliance/fraud-referrals" : null, []);
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const [conclude, setConclude] = useState(null);
  const raise = async () => {
    const r = await action.run(() => request(session, "/compliance/fraud-referrals", { method: "POST", body: form }), "Fraud referral raised");
    if (r) {
      setForm(null);
      list.reload();
    }
  };
  const investigate = async (f) => {
    const r = await action.run(() => request(session, `/compliance/fraud-referrals/${f.ref}/investigate`, { method: "POST", body: {} }), "Investigation started");
    if (r) list.reload();
  };
  const finish = async () => {
    const r = await action.run(() => request(session, `/compliance/fraud-referrals/${conclude.ref}/conclusion`, { method: "POST", body: { outcome: conclude.outcome, note: conclude.note } }), "Referral concluded");
    if (r) {
      setConclude(null);
      list.reload();
    }
  };
  const canRaise = can(profile, "MANAGE_FRAUD_REFERRAL") || can(profile, "ASSESS_CLAIM") || can(profile, "UNDERWRITE_APPLICATION");
  return (
    <Panel
      title="Fraud referrals"
      subtitle="While a claim's referral is open or under investigation the claim cannot be approved."
      action={canRaise ? <Button icon={Plus} onClick={() => setForm({ subjectType: "CLAIM", subjectRef: "", indicators: "" })}>Refer a case</Button> : null}
    >
      <ErrorNote error={list.error} />
      <DataTable
        rows={list.data}
        loading={list.loading}
        rowKey={(r) => r.ref}
        empty={can(profile, "MANAGE_FRAUD_REFERRAL") ? "No fraud referrals" : "Only compliance sees the referral register"}
        columns={[
          { key: "ref", label: "Referral", render: (r) => <span className="ws-mono">{r.ref}</span> },
          { key: "subject", label: "Case", render: (r) => r.subjectType + " " + r.subjectRef },
          { key: "indicators", label: "Indicators", render: (r) => <small className="ws-hint">{r.indicators}</small> },
          { key: "status", label: "Status", render: (r) => <Badge tone={r.status === "CONFIRMED" ? "red" : r.status === "CLEARED" ? "green" : "amber"}>{r.status}</Badge> },
          { key: "raisedBy", label: "Raised by" },
          {
            key: "actions",
            label: "",
            render: (r) =>
              can(profile, "MANAGE_FRAUD_REFERRAL") && ["OPEN", "INVESTIGATING"].includes(r.status) ? (
                <div className="ws-row-actions">
                  {r.status === "OPEN" && <Button variant="secondary" busy={action.busy} onClick={() => investigate(r)}>Investigate</Button>}
                  {r.raisedBy !== profile?.username && <Button variant="ghost" onClick={() => setConclude({ ref: r.ref, outcome: "CLEARED", note: "" })}>Conclude</Button>}
                </div>
              ) : (
                r.outcomeNote || "—"
              ),
          },
        ]}
      />
      {form && (
        <Drawer title="Refer a case for fraud review" description="Describe what was seen; the referral is reviewed by compliance." onClose={() => setForm(null)}>
          <FormGrid submitLabel="Refer" busy={action.busy} error={action.error} onSubmit={raise}>
            <Field label="Case type">
              <select value={form.subjectType} onChange={(e) => setForm({ ...form, subjectType: e.target.value })}>
                {["CLAIM", "POLICY", "APPLICATION", "PARTY"].map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Reference">
              <input value={form.subjectRef} onChange={(e) => setForm({ ...form, subjectRef: e.target.value })} required />
            </Field>
            <Field label="Indicators" full>
              <textarea value={form.indicators} onChange={(e) => setForm({ ...form, indicators: e.target.value })} required />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {conclude && (
        <Drawer title={"Conclude " + conclude.ref} description="Recorded with your name; the referrer cannot conclude their own referral." onClose={() => setConclude(null)}>
          <FormGrid submitLabel="Conclude" busy={action.busy} error={action.error} onSubmit={finish}>
            <Field label="Outcome">
              <select value={conclude.outcome} onChange={(e) => setConclude({ ...conclude, outcome: e.target.value })}>
                <option>CLEARED</option>
                <option>CONFIRMED</option>
              </select>
            </Field>
            <Field label="Investigation outcome" full>
              <textarea value={conclude.note} onChange={(e) => setConclude({ ...conclude, note: e.target.value })} required />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </Panel>
  );
}
