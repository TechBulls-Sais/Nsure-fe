import React, { useState } from "react";
import { request } from "./api";
import { Badge, Button, DataTable, Drawer, ErrorNote, Field, FormGrid, can, useAction, useResource, when } from "./ui/workspace";

// NS-SH01-005: payment details are a sensitive change. A new bank account (on the party) or a new collection account
// (on a mandate) is confirmed with a one-time code sent to the contact ALREADY on record, then approved by someone
// other than whoever asked for it (APPROVE_PAYMENT_DETAILS). The messaging provider and the bank stay simulated.

const label = (s) => (s ? s.charAt(0) + s.slice(1).toLowerCase().replaceAll("_", " ") : "");

function CodeStep({ pending, action, onSubmit, setPending }) {
  return (
    <FormGrid submitLabel="Check the code" busy={action.busy} error={action.error} onSubmit={onSubmit}>
      <Field
        label={"Code sent to " + (pending.codeSentTo || "the contact on record") + " for " + pending.ref}
        hint={pending.demoCode ? "Demo installation: the code is " + pending.demoCode : "Ask the customer to read it out"}
      >
        <input
          value={pending.code}
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          onChange={(e) => setPending({ ...pending, code: e.target.value })}
        />
      </Field>
    </FormGrid>
  );
}

/** The party's bank and wallet details, inside the customer's contacts (Customers > a customer > Contacts). */
export function PartyBankAccounts({ session, profile, notify, customer }) {
  const accounts = useResource(session, "/portfolio/customers/" + customer.id + "/bank-accounts", null);
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const [pending, setPending] = useState(null);
  const me = profile?.username;
  const canRequest = can(profile, "UPDATE_CUSTOMER");
  const canApprove = can(profile, "APPROVE_PAYMENT_DETAILS");
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async () => {
    const r = await action.run(() =>
      request(session, "/portfolio/customers/" + customer.id + "/bank-accounts", { method: "POST", body: form }),
    );
    if (r) {
      setForm(null);
      setPending({ ...r.data, code: "" });
      notify("A one-time code was sent to " + r.data.codeSentTo + " (the contact on record).", "success");
      accounts.reload();
    }
  };
  const verify = async () => {
    const r = await action.run(
      () =>
        request(session, "/portfolio/bank-account-changes/" + pending.ref + "/verify", {
          method: "POST",
          body: { challenge: pending.challenge, code: pending.code },
        }),
      "Code accepted. Another person approves the new details.",
    );
    if (r) {
      setPending(null);
      accounts.reload();
    }
  };
  const decide = async (row, approve) => {
    const note = approve ? null : window.prompt("Why are the details rejected?");
    if (!approve && !note) return;
    const r = await action.run(
      () =>
        request(session, "/portfolio/bank-account-changes/" + row.ref + "/" + (approve ? "approve" : "reject"), {
          method: "POST",
          body: { note },
        }),
      approve ? "Payment details are now active." : "Change rejected.",
    );
    if (r) accounts.reload();
  };

  return (
    <>
      <h3 className="section-title">Payment details</h3>
      <p className="subtitle">
        Bank account or wallet the customer is paid to or collected from. A change is confirmed with a code sent to the
        mobile or email already on record, then approved by someone other than whoever asked for it.
      </p>
      <ErrorNote error={accounts.error || action.error} />
      <DataTable
        rows={accounts.data?.accounts || []}
        loading={accounts.loading}
        rowKey={(r) => r.ref}
        searchFrom={99}
        empty="No payment details on file"
        columns={[
          { key: "ref", label: "Ref" },
          { key: "purpose", label: "For", render: (r) => label(r.purpose) },
          {
            key: "accountNumber",
            label: "Account",
            render: (r) => r.institution + " " + r.accountNumber + (r.branchCode ? " · branch " + r.branchCode : ""),
          },
          { key: "accountHolder", label: "Holder" },
          { key: "status", label: "Status", render: (r) => <Badge tone={r.status === "ACTIVE" ? "green" : undefined}>{label(r.status)}</Badge> },
          {
            key: "requestedBy",
            label: "Asked",
            render: (r) => r.requestedBy + " " + when(r.requestedAt) + (r.decidedBy ? " · decided by " + r.decidedBy : ""),
          },
          {
            key: "act",
            label: "",
            render: (r) =>
              r.status === "AWAITING_APPROVAL" &&
              canApprove &&
              (r.requestedBy === me ? (
                <small className="ws-hint">Needs another person</small>
              ) : (
                <span className="ws-row-actions">
                  <Button busy={action.busy} onClick={() => decide(r, true)}>
                    Approve
                  </Button>
                  <Button variant="secondary" busy={action.busy} onClick={() => decide(r, false)}>
                    Reject
                  </Button>
                </span>
              )),
          },
        ]}
      />
      {canRequest && !form && !pending && (
        <Button
          variant="secondary"
          onClick={() =>
            setForm({
              purpose: "PAYOUT",
              method: "BANK",
              institution: "",
              branchCode: "",
              accountNumber: "",
              accountHolder: customer.name || "",
              accountType: "CURRENT",
              reason: "",
            })
          }
        >
          Change payment details
        </Button>
      )}
      {form && (
        <div className="party-form">
          <FormGrid submitLabel="Send code to the contact on record" busy={action.busy} error={action.error} onSubmit={submit}>
            <Field label="Used for">
              <select value={form.purpose} onChange={set("purpose")}>
                <option value="PAYOUT">Payouts (claims, refunds)</option>
                <option value="COLLECTION">Collections</option>
                <option value="BOTH">Both</option>
              </select>
            </Field>
            <Field label="Method">
              <select
                value={form.method}
                onChange={(e) =>
                  setForm({ ...form, method: e.target.value, accountType: e.target.value === "BANK" ? "CURRENT" : "WALLET" })
                }
              >
                <option value="BANK">Bank account</option>
                <option value="MOBILE_WALLET">Mobile wallet</option>
              </select>
            </Field>
            <Field label={form.method === "BANK" ? "Bank" : "Wallet provider"}>
              <input required maxLength={60} value={form.institution} onChange={set("institution")} />
            </Field>
            {form.method === "BANK" && (
              <Field label="Branch code">
                <input required maxLength={20} value={form.branchCode} onChange={set("branchCode")} />
              </Field>
            )}
            <Field label={form.method === "BANK" ? "Account number" : "Wallet number"}>
              <input required maxLength={30} value={form.accountNumber} onChange={set("accountNumber")} />
            </Field>
            <Field label="Account holder">
              <input maxLength={150} value={form.accountHolder} onChange={set("accountHolder")} />
            </Field>
            {form.method === "BANK" && (
              <Field label="Account type">
                <select value={form.accountType} onChange={set("accountType")}>
                  <option value="CURRENT">Current</option>
                  <option value="SAVINGS">Savings</option>
                  <option value="TRANSMISSION">Transmission</option>
                </select>
              </Field>
            )}
            <Field label="Reason" full hint="At least 5 characters">
              <input required minLength={5} maxLength={300} value={form.reason} onChange={set("reason")} />
            </Field>
          </FormGrid>
          <Button variant="secondary" onClick={() => setForm(null)}>
            Cancel
          </Button>
        </div>
      )}
      {pending && (
        <div className="party-form">
          <CodeStep pending={pending} action={action} onSubmit={verify} setPending={setPending} />
        </div>
      )}
    </>
  );
}

/** A debit-order or wallet mandate's account change, under the same control (Finance > billing account). */
export function MandateAccountChange({ session, notify, profile, mandate, policyRef, onChange }) {
  const changes = useResource(session, "/collections/mandate-changes?policyRef=" + encodeURIComponent(policyRef), []);
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const [pending, setPending] = useState(null);
  const me = profile?.username;
  const manage = can(profile, "MANAGE_FINANCE");
  const canApprove = can(profile, "APPROVE_PAYMENT_DETAILS");
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async () => {
    const r = await action.run(() =>
      request(session, "/collections/mandates/" + mandate.ref + "/account-change", { method: "POST", body: form }),
    );
    if (r) {
      setForm(null);
      setPending({ ...r.data, code: "" });
      notify("A one-time code was sent to the policyholder's contact on record (" + r.data.codeSentTo + ").", "success");
      changes.reload();
    }
  };
  const verify = async () => {
    const r = await action.run(
      () =>
        request(session, "/collections/mandate-changes/" + pending.ref + "/verify", {
          method: "POST",
          body: { challenge: pending.challenge, code: pending.code },
        }),
      "Code accepted. Another person approves the new account.",
    );
    if (r) {
      setPending(null);
      changes.reload();
    }
  };
  const decide = async (row, approve) => {
    const note = approve ? null : window.prompt("Why is the change rejected?");
    if (!approve && !note) return;
    const r = await action.run(
      () =>
        request(session, "/collections/mandate-changes/" + row.ref + "/" + (approve ? "approve" : "reject"), {
          method: "POST",
          body: { note },
        }),
      approve ? "New account in force; the old mandate is cancelled." : "Change rejected.",
    );
    if (r) {
      changes.reload();
      if (approve) onChange?.();
    }
  };
  const open = (changes.data || []).filter((c) => c.status === "AWAITING_CODE" || c.status === "AWAITING_APPROVAL");

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <ErrorNote error={changes.error || action.error} />
      {(changes.data || []).length > 0 && (
        <DataTable
          rows={changes.data}
          rowKey={(c) => c.ref}
          searchFrom={99}
          columns={[
            { key: "ref", label: "Account change" },
            { key: "accountMasked", label: "New account", render: (c) => c.previousAccountMasked + " → " + c.institution + " " + c.accountMasked },
            { key: "status", label: "Status", render: (c) => <Badge>{label(c.status)}</Badge> },
            { key: "requestedBy", label: "Asked by" },
            {
              key: "act",
              label: "",
              render: (c) =>
                c.status === "AWAITING_APPROVAL" &&
                canApprove &&
                (c.requestedBy === me ? (
                  <small className="ws-hint">Needs another person</small>
                ) : (
                  <span className="ws-row-actions">
                    <Button busy={action.busy} onClick={() => decide(c, true)}>
                      Approve
                    </Button>
                    <Button variant="secondary" busy={action.busy} onClick={() => decide(c, false)}>
                      Reject
                    </Button>
                  </span>
                )),
            },
          ]}
        />
      )}
      {manage && !open.length && !pending && (
        <span className="ws-row-actions">
          <Button
            variant="secondary"
            onClick={() => setForm({ institution: mandate.institution, accountNumber: "", accountHolder: "", debitDay: mandate.debitDay || "", reason: "" })}
          >
            Change account
          </Button>
        </span>
      )}
      {form && (
        <Drawer
          title={"Change the account of " + mandate.ref}
          description="A code goes to the policyholder's mobile or email on record, then someone else approves. Collections keep using the current account until then."
          onClose={() => setForm(null)}
        >
          <FormGrid submitLabel="Send code" busy={action.busy} error={action.error} onSubmit={submit}>
            <Field label="Bank or wallet">
              <input required maxLength={60} value={form.institution} onChange={set("institution")} />
            </Field>
            <Field label="New account or wallet number">
              <input required minLength={4} maxLength={30} value={form.accountNumber} onChange={set("accountNumber")} />
            </Field>
            <Field label="Account holder">
              <input maxLength={150} value={form.accountHolder} onChange={set("accountHolder")} />
            </Field>
            {mandate.channel === "DEBIT_ORDER" && (
              <Field label="Debit day (1–28)">
                <input type="number" min="1" max="28" value={form.debitDay} onChange={set("debitDay")} />
              </Field>
            )}
            <Field label="Reason" full>
              <input required minLength={5} maxLength={300} value={form.reason} onChange={set("reason")} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {pending && <CodeStep pending={pending} action={action} onSubmit={verify} setPending={setPending} />}
    </div>
  );
}
