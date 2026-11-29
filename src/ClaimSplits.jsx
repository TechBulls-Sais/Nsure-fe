import React, { useState } from "react";
import { request } from "./api";
import { Badge, Button, DataTable, ErrorNote, Field, FormGrid, can, pula, useAction, useResource } from "./ui/workspace";
import { PayoutInstructions } from "./PayoutInstructions";

// NS-SH05-003: a claim's benefit lines and payees. Lines with their own payee are verified by someone other than who
// entered them; on approval the payout is allocated to the lines (half-up to the cent, remainder on the last line)
// and each line is paid by its own payout instruction. A failed line is resent on its own.
const OPEN = ["Notified", "Initiated", "Under Review", "Evidence Pending", "Recommended"];

export default function ClaimBenefitLines({ session, claim, profile, notify, onChanged }) {
  const lines = useResource(session, "/portfolio/claims/" + encodeURIComponent(claim.id) + "/benefit-lines", []);
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const me = profile?.username;
  const canEdit = can(profile, "ASSESS_CLAIM") || can(profile, "UPDATE_CLAIM");
  const rows = lines.data || [];
  const total = rows.reduce((s, l) => s + Number(l.amount || 0), 0);
  const split = rows.some((l) => l.ownPayee);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const add = async () => {
    const body = { ...form };
    ["payeeName", "payeeAccount", "dueDate"].forEach((k) => !body[k] && delete body[k]);
    if (!body.payeeAccount) delete body.payeeMethod;
    const r = await action.run(
      () => request(session, "/portfolio/claims/" + encodeURIComponent(claim.id) + "/benefit-lines", { method: "POST", body }),
      "Benefit line added",
    );
    if (r) {
      setForm(null);
      lines.setData(r.data);
      onChanged?.();
    }
  };
  const verify = async (l) => {
    const r = await action.run(
      () => request(session, "/portfolio/claims/" + encodeURIComponent(claim.id) + "/benefit-lines/" + l.lineNo + "/verify-payee", { method: "POST" }),
      "Payee verified",
    );
    if (r) lines.setData(r.data);
  };

  return (
    <>
      <h3 className="section-title">Benefits and payees</h3>
      <p className="subtitle">
        {split
          ? "Split payout: each line with its own payee gets its own payment instruction, allocated from the approved payout. Lines must account for the whole claim (" +
            pula(claim.amount) +
            "); now " +
            pula(total) +
            "."
          : "One payee for the whole claim. Add benefit lines with their own payees to split the payout."}
      </p>
      <ErrorNote error={lines.error || action.error} />
      <DataTable
        rows={rows}
        loading={lines.loading}
        rowKey={(l) => l.lineNo}
        searchFrom={99}
        empty="No benefit lines: the claim is one benefit to the claim's payee"
        columns={[
          { key: "lineNo", label: "#" },
          { key: "benefit", label: "Benefit" },
          { key: "amount", label: "Claimed", align: "right", render: (l) => pula(l.amount) },
          {
            key: "payeeName",
            label: "Payee",
            render: (l) => (l.ownPayee ? l.payeeName + " · " + (l.payeeMethod || "Bank Account") : "Claim payee"),
          },
          {
            key: "payeeVerifiedBy",
            label: "Verified",
            render: (l) =>
              !l.ownPayee ? (
                "—"
              ) : l.payeeVerifiedBy ? (
                <Badge tone="green">{l.payeeVerifiedBy}</Badge>
              ) : canEdit && l.recordedBy !== me ? (
                <Button variant="secondary" busy={action.busy} onClick={() => verify(l)}>
                  Verify payee
                </Button>
              ) : (
                <Badge tone="amber">Needs another person</Badge>
              ),
          },
          {
            key: "payoutAmount",
            label: "Allocated",
            align: "right",
            render: (l) => (l.payoutAmount == null ? "—" : <span title={l.allocationTrace}>{pula(l.payoutAmount)}</span>),
          },
          { key: "instructionRef", label: "Instruction", render: (l) => l.instructionRef || "—" },
        ]}
      />
      {rows
        .filter((l) => l.instructionRef)
        .map((l) => (
          <div key={"pi" + l.lineNo}>
            <small className="ws-hint">
              Line {l.lineNo} · {l.ownPayee ? l.payeeName : "claim payee"} · {l.allocationTrace}
            </small>
            <PayoutInstructions
              session={session}
              source="CLAIM_SPLIT"
              sourceRef={claim.id + "/L" + l.lineNo}
              profile={profile}
              notify={notify}
              version={claim.version}
              onChanged={() => {
                lines.reload();
                onChanged?.();
              }}
            />
          </div>
        ))}
      {canEdit && OPEN.includes(claim.status) && !form && (
        <Button variant="secondary" onClick={() => setForm({ benefit: "", amount: "", payeeName: "", payeeAccount: "", payeeMethod: "Bank Account", dueDate: "" })}>
          Add benefit line
        </Button>
      )}
      {form && (
        <FormGrid submitLabel="Add line" busy={action.busy} error={action.error} onSubmit={add}>
          <Field label="Benefit">
            <input required maxLength={80} value={form.benefit} onChange={set("benefit")} />
          </Field>
          <Field label="Amount">
            <input required type="number" min="0.01" step="0.01" value={form.amount} onChange={set("amount")} />
          </Field>
          <Field label="Payee name" hint="Empty: the claim's payee">
            <input maxLength={200} value={form.payeeName} onChange={set("payeeName")} />
          </Field>
          <Field label="Payee account" hint="With a name, the line is paid on its own">
            <input maxLength={80} value={form.payeeAccount} onChange={set("payeeAccount")} />
          </Field>
          <Field label="Payout method">
            <select value={form.payeeMethod} onChange={set("payeeMethod")}>
              <option>Bank Account</option>
              <option>Mobile Wallet</option>
            </select>
          </Field>
          <Field label="Due date" hint="Income-protection instalments">
            <input type="date" value={form.dueDate} onChange={set("dueDate")} />
          </Field>
        </FormGrid>
      )}
    </>
  );
}
