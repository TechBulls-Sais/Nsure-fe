import React, { useState } from "react";
import { Check, RefreshCw, X } from "lucide-react";
import { request } from "../api";
import { Badge, Button, DataTable, ErrorNote, Panel, Tabs, pula, useAction, useResource, when } from "../ui/workspace";
import { decisionBody, decisionProblem } from "./paymentConfirm";

const TONE = { REQUESTED: "amber", APPROVED: "green", REJECTED: "red", USED: "gray" };
const LABEL = { REQUESTED: "Waiting", APPROVED: "Approved", REJECTED: "Rejected", USED: "Used" };
const FILTERS = [
  ["REQUESTED", "Waiting"],
  ["APPROVED", "Approved"],
  ["", "All"],
];

/**
 * The finance queue of advance-payment exceptions (NS-20): staff ask to record a premium beyond the advance limit,
 * and someone other than the requester with APPROVE_PAYMENT_EXCEPTION approves or rejects it. Approving collects
 * nothing; the confirmed payment that names the exception does, once.
 */
export function AdvanceExceptions({ session, notify }) {
  const [status, setStatus] = useState("REQUESTED");
  const list = useResource(session, "/portfolio/payment-exceptions" + (status ? "?status=" + status : ""), []);
  const action = useAction(notify);
  const [notes, setNotes] = useState({});

  const decide = (x, approve) => {
    const note = notes[x.ref] || "";
    const problem = decisionProblem(approve, note);
    if (problem) {
      action.setError(problem);
      return;
    }
    action.run(async () => {
      await request(session, "/portfolio/payment-exceptions/" + encodeURIComponent(x.ref) + "/decision", {
        method: "POST",
        body: decisionBody(approve, note),
      });
      setNotes((n) => ({ ...n, [x.ref]: "" }));
      await list.reload();
    }, x.ref + (approve ? " approved." : " rejected."));
  };

  const columns = [
    {
      key: "ref",
      label: "Exception",
      render: (x) => (
        <span className="pay-tx-id">
          <strong>{x.ref}</strong>
          <small>{when(x.requestedAt)}</small>
        </span>
      ),
    },
    { key: "status", label: "Status", render: (x) => <Badge tone={TONE[x.status]}>{LABEL[x.status] || x.status}</Badge> },
    { key: "policyRef", label: "Policy" },
    { key: "periodStart", label: "Period from" },
    { key: "amount", label: "Amount", align: "right", render: (x) => pula(x.amount) },
    {
      key: "reason",
      label: "Reason · asked by",
      render: (x) => (
        <>
          {x.reason}
          <br />
          <small>{x.requestedBy}</small>
          {x.decidedBy && (
            <>
              <br />
              <small>
                {LABEL[x.status]} by {x.decidedBy}
                {x.decisionNote ? ": " + x.decisionNote : ""}
              </small>
            </>
          )}
        </>
      ),
    },
    {
      key: "act",
      label: "",
      render: (x) =>
        x.status === "REQUESTED" ? (
          <div className="pc-decide">
            <input
              className="input"
              aria-label={"Decision note for " + x.ref}
              placeholder="Note (required to reject)"
              maxLength={300}
              value={notes[x.ref] || ""}
              onChange={(e) => setNotes((n) => ({ ...n, [x.ref]: e.target.value }))}
            />
            <Button icon={Check} disabled={action.busy} onClick={() => decide(x, true)}>
              Approve
            </Button>
            <Button variant="secondary" icon={X} disabled={action.busy} onClick={() => decide(x, false)}>
              Reject
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <Panel
      title="Advance payment exceptions"
      subtitle="Premiums staff asked to record beyond the advance limit. Someone other than the requester decides; approving collects nothing."
      action={
        <Button variant="secondary" icon={RefreshCw} busy={list.loading && list.data?.length > 0} onClick={list.reload}>
          Refresh
        </Button>
      }
    >
      <ErrorNote error={list.error || action.error} />
      <Tabs tabs={FILTERS} value={status} onChange={setStatus} />
      <DataTable
        columns={columns}
        rows={list.data || []}
        rowKey={(x) => x.ref}
        loading={list.loading}
        empty={status === "REQUESTED" ? "Nothing waiting for a decision" : "No exceptions"}
        emptyDetail="Staff request one from a policy when a premium starts beyond the advance limit."
      />
    </Panel>
  );
}
