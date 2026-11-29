import React, { useEffect, useState } from "react";
import { CheckCircle2, FileText, Play, Plus, XCircle } from "lucide-react";
import { request } from "./api";
import { Badge, Button, DataTable, ErrorNote, Field, FormGrid, Panel, can, pula, useAction, useResource, when } from "./ui/workspace";

// Section 06 options (PACK-TERM, PACK-FUN, CC-CASH) and the Endowment savings account (RFP-ENDOW, RFP-INVEST).

const TXN = {
  CONTRIBUTION: "Contribution",
  CONTRIBUTION_REVERSED: "Contribution reversed",
  INTEREST: "Declared interest",
  BONUS: "Declared bonus",
  WITHDRAWAL: "Withdrawal",
  SURRENDER_CHARGE: "Surrender charge",
  SURRENDER_PAYOUT: "Surrender paid",
  MATURITY_PAYOUT: "Maturity paid",
};
const TXN_STATUS = { POSTED: ["Posted", "green"], PENDING: ["Awaiting approval", "amber"], REJECTED: ["Rejected", undefined] };
const pct = (v) => (v == null ? "—" : Number(v).toLocaleString("en", { maximumFractionDigits: 4 }) + "%");
const stateBadge = (map, key) => {
  const [label, tone] = map[key] || [key];
  return <Badge tone={tone}>{label}</Badge>;
};

/**
 * The options a product sells and the term it is sold for, as quote inputs: { options: [...], termYears }. The
 * catalogue is read from the server; nothing is priced here.
 */
export function useProductOptions(product) {
  const [catalogue, setCatalogue] = useState({ options: [], termOptions: [], claimFeatures: [] });
  useEffect(() => {
    let live = true;
    if (!product) return undefined;
    request(null, "/public/product-options?product=" + encodeURIComponent(product))
      .then((r) => live && setCatalogue(r.data || { options: [] }))
      .catch(() => live && setCatalogue({ options: [], termOptions: [], claimFeatures: [] }));
    return () => {
      live = false;
    };
  }, [product]);
  return catalogue;
}

/** Option and term pickers for a quote; `value` is { options: [{code, coverAmount?}], termYears }. */
export function OptionPicker({ product, value, onChange, hideTerm = false }) {
  const catalogue = useProductOptions(product);
  const chosen = value.options || [];
  const has = (code) => chosen.some((o) => o.code === code);
  const toggle = (def) => {
    if (has(def.code)) {
      onChange({ ...value, options: chosen.filter((o) => o.code !== def.code) });
      return;
    }
    // Options of one exclusive group are alternatives (Term Life: cashback or return of premium).
    const kept = chosen.filter((o) => {
      const other = catalogue.options.find((d) => d.code === o.code);
      return !def.exclusiveGroup || other?.exclusiveGroup !== def.exclusiveGroup;
    });
    onChange({ ...value, options: [...kept, def.kind === "COVER" ? { code: def.code, coverAmount: def.minCover } : { code: def.code }] });
  };
  const setCover = (code, amount) =>
    onChange({ ...value, options: chosen.map((o) => (o.code === code ? { ...o, coverAmount: amount } : o)) });
  if (!catalogue.options.length && (hideTerm || !(catalogue.termOptions || []).length)) return null;
  return (
    <div className="nb-options">
      {!hideTerm && (catalogue.termOptions || []).length > 0 && (
        <label>
          <span>Term</span>
          <select value={value.termYears || ""} onChange={(e) => onChange({ ...value, termYears: e.target.value ? Number(e.target.value) : undefined })}>
            <option value="">Longest ({Math.max(...catalogue.termOptions)} years)</option>
            {catalogue.termOptions.map((t) => (
              <option key={t} value={t}>
                {t} years
              </option>
            ))}
          </select>
        </label>
      )}
      {catalogue.options.map((def) => (
        <div key={def.code} className="nb-option">
          <label title={def.description}>
            <input type="checkbox" checked={has(def.code)} onChange={() => toggle(def)} /> {def.label}
            {def.exclusiveGroup ? <small className="ws-hint"> (one of the alternatives)</small> : null}
          </label>
          {def.kind === "COVER" && has(def.code) && (
            <input
              type="number"
              min={def.minCover}
              max={def.maxCover}
              step={def.coverStep || 1000}
              value={chosen.find((o) => o.code === def.code)?.coverAmount || ""}
              onChange={(e) => setCover(def.code, e.target.value)}
              aria-label={def.label + " cover amount"}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/** The options elected on a policy at issue (PACK-TERM, PACK-FUN, CC-CASH). */
export function PolicyOptionsPanel({ session, policyRef }) {
  const elections = useResource(session, "/servicing/policies/" + encodeURIComponent(policyRef) + "/options", []);
  if (!elections.loading && !(elections.data || []).length) return null;
  return (
    <Panel
      title="Options elected"
      subtitle="Chosen at quote or application and priced with the plan. An optional benefit (cashback, return of premium) is paid only where it was elected."
    >
      <ErrorNote error={elections.error} />
      <DataTable
        rows={elections.data || []}
        loading={elections.loading}
        rowKey={(r) => r.code}
        searchFrom={99}
        columns={[
          { key: "label", label: "Option" },
          { key: "coverAmount", label: "Cover", align: "right", render: (r) => (r.coverAmount == null ? "—" : pula(r.coverAmount)) },
          { key: "monthlyPremium", label: "Monthly premium", align: "right", render: (r) => pula(r.monthlyPremium) },
          { key: "electedOn", label: "Elected", render: (r) => r.electedOn + (r.quoteRef ? " (" + r.quoteRef + " v" + r.quoteVersion + ")" : "") },
          { key: "status", label: "Status", render: (r) => <Badge tone={r.status === "ACTIVE" ? "green" : undefined}>{r.status}</Badge> },
        ]}
      />
    </Panel>
  );
}

/** The savings account of a savings (Endowment) policy: balance, movements, withdrawal and statement. */
export function SavingsAccountPanel({ session, notify, profile, policyRef, product }) {
  const path = "/servicing/savings/accounts/" + encodeURIComponent(policyRef);
  const account = useResource(session, product === "Endowment" ? path : null, null);
  const action = useAction(notify);
  const [withdrawal, setWithdrawal] = useState(null);
  const [statement, setStatement] = useState(null);
  const [period, setPeriod] = useState({ from: "", to: "" });
  if (product !== "Endowment") return null;
  const a = account.data;
  const run = async () => {
    const done = await action.run(() => request(session, "/servicing/savings/run", { method: "POST" }), "Savings brought up to date");
    if (done) account.reload();
  };
  const withdraw = async () => {
    const done = await action.run(
      () => request(session, path + "/withdrawals", { method: "POST", body: withdrawal }),
      "Withdrawal requested: another person approves and pays it",
    );
    if (done) {
      setWithdrawal(null);
      account.reload();
    }
  };
  const decide = async (ref, approve) => {
    const note = window.prompt(approve ? "Approval note" : "Reason for rejecting");
    if (!note) return;
    const paymentReference = approve ? window.prompt("Payment reference (bank or EFT)") : undefined;
    if (approve && !paymentReference) return;
    const done = await action.run(
      () =>
        request(session, "/servicing/savings/withdrawals/" + ref + "/decision", {
          method: "POST",
          body: { approve, note, paymentReference },
        }),
      approve ? "Withdrawal approved and paid" : "Withdrawal rejected",
    );
    if (done) account.reload();
  };
  const loadStatement = async () => {
    const q = [period.from && "from=" + period.from, period.to && "to=" + period.to].filter(Boolean).join("&");
    const done = await action.run(() => request(session, path + "/statement" + (q ? "?" + q : "")));
    if (done) setStatement(done.data);
  };
  return (
    <Panel
      title="Savings account"
      subtitle="Each premium's allocation, declared interest (monthly) and bonuses (yearly), withdrawals, surrender and maturity. Demo rates; no unit pricing or funds."
      action={
        can(profile, "MANAGE_SERVICING") && (
          <Button icon={Play} variant="secondary" busy={action.busy} onClick={run}>
            Allocate and credit
          </Button>
        )
      }
    >
      <ErrorNote error={account.error || action.error} />
      {a && (
        <>
          <dl className="ws-facts">
            <dt>Account</dt>
            <dd>
              {a.ref} · <Badge tone={a.status === "OPEN" ? "green" : undefined}>{a.status}</Badge>
            </dd>
            <dt>Balance</dt>
            <dd>{pula(a.balance)}</dd>
            <dt>Contributions</dt>
            <dd>
              {pula(a.contributions)} ({pct(a.allocationPercent)} of each premium)
            </dd>
            <dt>Interest / bonuses</dt>
            <dd>
              {pula(a.interest)} / {pula(a.bonuses)}
            </dd>
            <dt>Paid out</dt>
            <dd>{pula(a.withdrawals)}</dd>
            <dt>Sum assured · term</dt>
            <dd>
              {pula(a.sumAssured)} · {a.termYears ? a.termYears + " years" : "—"}
            </dd>
            <dt>Interest credited to</dt>
            <dd>{a.interestTo || "—"}</dd>
          </dl>
          {(a.notes || []).map((n) => (
            <p key={n} className="ws-hint">
              {n}
            </p>
          ))}
          <DataTable
            rows={a.transactions || []}
            rowKey={(r) => r.ref}
            searchFrom={12}
            columns={[
              { key: "effectiveDate", label: "Date" },
              { key: "type", label: "Movement", render: (r) => TXN[r.type] || r.type },
              { key: "amount", label: "Amount", align: "right", render: (r) => pula(r.amount) },
              { key: "balanceAfter", label: "Balance", align: "right", render: (r) => (r.balanceAfter == null ? "—" : pula(r.balanceAfter)) },
              { key: "reason", label: "Basis", render: (r) => r.reason + (r.paymentReference ? " · paid " + r.paymentReference : "") },
              { key: "status", label: "Status", render: (r) => stateBadge(TXN_STATUS, r.status) },
              {
                key: "by",
                label: "By",
                render: (r) => r.requestedBy + (r.decidedBy ? " → " + r.decidedBy : ""),
              },
              {
                key: "act",
                label: "",
                render: (r) =>
                  r.status === "PENDING" &&
                  can(profile, "APPROVE_BENEFIT") && (
                    <>
                      <Button icon={CheckCircle2} variant="secondary" onClick={() => decide(r.ref, true)}>
                        Approve &amp; pay
                      </Button>
                      <Button icon={XCircle} variant="ghost" onClick={() => decide(r.ref, false)}>
                        Reject
                      </Button>
                    </>
                  ),
              },
            ]}
          />
          {a.status === "OPEN" && can(profile, "MANAGE_SERVICING") && !withdrawal && (
            <Button icon={Plus} variant="secondary" onClick={() => setWithdrawal({ amount: "", reason: "" })}>
              Request a withdrawal
            </Button>
          )}
          {withdrawal && (
            <FormGrid onSubmit={withdraw} submitLabel="Request withdrawal" busy={action.busy} error={action.error}
              extra={<Button variant="ghost" type="button" onClick={() => setWithdrawal(null)}>Cancel</Button>}>
              <Field label="Amount" hint="Within the product's limits; another person approves and pays it">
                <input type="number" min="1" step="0.01" value={withdrawal.amount} onChange={(e) => setWithdrawal({ ...withdrawal, amount: e.target.value })} required />
              </Field>
              <Field label="Reason">
                <input value={withdrawal.reason} onChange={(e) => setWithdrawal({ ...withdrawal, reason: e.target.value })} required />
              </Field>
            </FormGrid>
          )}
          <div className="nb-compare-controls">
            <label>
              <span>Statement from</span>
              <input type="date" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} />
            </label>
            <label>
              <span>to</span>
              <input type="date" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} />
            </label>
            <Button icon={FileText} variant="secondary" onClick={loadStatement}>
              Statement
            </Button>
          </div>
          {statement && (
            <div className="ws-statement">
              <p>
                <strong>
                  Statement {statement.accountRef} · {statement.customerName} · {statement.from} to {statement.to}
                </strong>
                <br />
                Opening balance {pula(statement.openingBalance)} · closing balance {pula(statement.closingBalance)} · produced{" "}
                {when(statement.producedAt)} by {statement.producedBy}
              </p>
              <ul>
                {Object.entries(statement.totals || {}).map(([k, v]) => (
                  <li key={k}>
                    {TXN[k] || k}: {pula(v)}
                  </li>
                ))}
              </ul>
              <Button variant="ghost" onClick={() => window.print()}>
                Print
              </Button>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

/** Savings accounts across policies and the declared interest and bonus rates (proposed and approved by two people). */
export function Savings({ session, notify, profile }) {
  const accounts = useResource(session, "/servicing/savings/accounts", []);
  const declarations = useResource(session, "/servicing/savings/declarations", []);
  const rules = useResource(session, "/servicing/savings/rules", []);
  const action = useAction(notify);
  const [form, setForm] = useState(null);
  const run = async () => {
    const done = await action.run(() => request(session, "/servicing/savings/run", { method: "POST" }));
    if (done) {
      const d = done.data;
      notify(
        d.opened + " opened, " + d.contributions + " contributions, " + d.interestCredits + " interest and " + d.bonusCredits + " bonus credits" +
          (d.notes?.length ? ". " + d.notes.join(" ") : ""),
        "success",
      );
      accounts.reload();
    }
  };
  const propose = async () => {
    const done = await action.run(
      () => request(session, "/servicing/savings/declarations", { method: "POST", body: form }),
      "Rate proposed: another person approves it",
    );
    if (done) {
      setForm(null);
      declarations.reload();
    }
  };
  const decide = async (id, approve) => {
    const note = window.prompt(approve ? "Approval note" : "Reason for rejecting");
    if (!note) return;
    const done = await action.run(
      () => request(session, "/servicing/savings/declarations/" + id + "/decision", { method: "POST", body: { approve, note } }),
      approve ? "Rate approved" : "Rate rejected",
    );
    if (done) declarations.reload();
  };
  return (
    <>
      <Panel
        title="Savings accounts"
        subtitle="Endowment policies' savings accounts (RFP-INVEST minimal scope). Allocation and crediting run on demand: premiums received are allocated and each whole month's declared interest and each ended year's bonus credited once."
        action={
          can(profile, "MANAGE_SERVICING") && (
            <Button icon={Play} busy={action.busy} onClick={run}>
              Allocate and credit
            </Button>
          )
        }
      >
        <ErrorNote error={accounts.error || action.error} />
        <DataTable
          rows={accounts.data || []}
          loading={accounts.loading}
          rowKey={(r) => r.ref}
          empty="No savings accounts yet"
          emptyDetail="An account opens for each in-force Endowment policy on the next run."
          columns={[
            { key: "ref", label: "Account" },
            { key: "policyRef", label: "Policy" },
            { key: "customerName", label: "Policyholder" },
            { key: "openedOn", label: "Opened" },
            { key: "balance", label: "Balance", align: "right", render: (r) => pula(r.balance) },
            { key: "interest", label: "Interest", align: "right", render: (r) => pula(r.interest) },
            { key: "bonuses", label: "Bonuses", align: "right", render: (r) => pula(r.bonuses) },
            { key: "interestTo", label: "Credited to", render: (r) => r.interestTo || "—" },
            { key: "status", label: "Status", render: (r) => <Badge tone={r.status === "OPEN" ? "green" : undefined}>{r.status}</Badge> },
          ]}
        />
      </Panel>
      <Panel
        title="Declared interest and bonus rates"
        subtitle="A rate is proposed with its reason and approved by someone else before it is credited. Seeded rates are demo declarations."
        action={
          can(profile, "UPDATE_RATE_TABLE") &&
          !form && (
            <Button icon={Plus} variant="secondary" onClick={() => setForm({ product: "Endowment", rateType: "INTEREST", periodFrom: "", periodTo: "", annualRatePercent: "", reason: "" })}>
              Propose a rate
            </Button>
          )
        }
      >
        {form && (
          <FormGrid onSubmit={propose} submitLabel="Propose" busy={action.busy} error={action.error}
            extra={<Button variant="ghost" type="button" onClick={() => setForm(null)}>Cancel</Button>}>
            <Field label="Rate">
              <select value={form.rateType} onChange={(e) => setForm({ ...form, rateType: e.target.value })}>
                <option value="INTEREST">Interest (credited monthly)</option>
                <option value="BONUS">Bonus (credited when the year ends)</option>
              </select>
            </Field>
            <Field label="Annual rate %">
              <input type="number" step="0.0001" min="0" max="25" value={form.annualRatePercent} onChange={(e) => setForm({ ...form, annualRatePercent: e.target.value })} required />
            </Field>
            <Field label="From">
              <input type="date" value={form.periodFrom} onChange={(e) => setForm({ ...form, periodFrom: e.target.value })} required />
            </Field>
            <Field label="To">
              <input type="date" value={form.periodTo} onChange={(e) => setForm({ ...form, periodTo: e.target.value })} required />
            </Field>
            <Field label="Reason (the declaration it implements)" full>
              <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required />
            </Field>
          </FormGrid>
        )}
        <DataTable
          rows={declarations.data || []}
          loading={declarations.loading}
          rowKey={(r) => r.id}
          searchFrom={99}
          columns={[
            { key: "product", label: "Product" },
            { key: "rateType", label: "Rate" },
            { key: "period", label: "Period", render: (r) => r.periodFrom + " to " + r.periodTo },
            { key: "annualRatePercent", label: "Annual rate", align: "right", render: (r) => pct(r.annualRatePercent) },
            { key: "status", label: "Status", render: (r) => <Badge tone={r.status === "APPROVED" ? "green" : r.status === "PROPOSED" ? "amber" : undefined}>{r.status}</Badge> },
            { key: "by", label: "Proposed / decided", render: (r) => r.proposedBy + (r.decidedBy ? " / " + r.decidedBy : "") },
            {
              key: "act",
              label: "",
              render: (r) =>
                r.status === "PROPOSED" &&
                can(profile, "PUBLISH_RATE_TABLE") && (
                  <>
                    <Button variant="secondary" onClick={() => decide(r.id, true)}>
                      Approve
                    </Button>
                    <Button variant="ghost" onClick={() => decide(r.id, false)}>
                      Reject
                    </Button>
                  </>
                ),
            },
          ]}
        />
      </Panel>
      <Panel title="Savings rules" subtitle="Per product: premium allocation, withdrawal and surrender limits (demo defaults).">
        <DataTable
          rows={rules.data || []}
          loading={rules.loading}
          rowKey={(r) => r.product}
          searchFrom={99}
          columns={[
            { key: "product", label: "Product" },
            { key: "allocationPercent", label: "Allocated", align: "right", render: (r) => pct(r.allocationPercent) },
            { key: "withdrawalAfterMonths", label: "Withdrawals after", align: "right", render: (r) => r.withdrawalAfterMonths + " months" },
            { key: "maxWithdrawalPercent", label: "Most at once", align: "right", render: (r) => pct(r.maxWithdrawalPercent) },
            { key: "minBalance", label: "Minimum balance", align: "right", render: (r) => pula(r.minBalance) },
            { key: "note", label: "Note" },
          ]}
        />
      </Panel>
    </>
  );
}

/** Product options and claim features, editable with the benefit rule permission (PACK-TERM, PACK-FUN, CC-CASH). */
export function ProductOptionsAdmin({ session, notify, profile }) {
  const catalogue = useResource(session, "/public/product-options", { options: [], termFactors: [], claimFeatures: [] });
  const action = useAction(notify);
  const edit = async (o) => {
    const value = window.prompt(
      o.pricingBasis === "RATE_PER_MILLE" ? "Largest cover for " + o.label + " (at most 250,000 for funeral)" : "Loading % of the plan premium for " + o.label,
      o.pricingBasis === "RATE_PER_MILLE" ? o.maxCover : o.loadingPercent,
    );
    if (value == null || value === "") return;
    const body = { product: o.product, code: o.code, ...(o.pricingBasis === "RATE_PER_MILLE" ? { maxCover: value } : { loadingPercent: value }) };
    const done = await action.run(() => request(session, "/servicing/product-options", { method: "PUT", body }), "Option changed");
    if (done) catalogue.reload();
  };
  const c = catalogue.data || {};
  return (
    <>
      <Panel
        title="Product options"
        subtitle="Optional benefits a policy elects at quote or application, priced with the plan. Options of one group are alternatives. Demo loadings and rates (D02/D05)."
      >
        <ErrorNote error={catalogue.error || action.error} />
        <DataTable
          rows={c.options || []}
          loading={catalogue.loading}
          rowKey={(r) => r.product + r.code}
          searchFrom={99}
          columns={[
            { key: "product", label: "Product" },
            { key: "label", label: "Option" },
            { key: "exclusiveGroup", label: "Alternatives", render: (r) => r.exclusiveGroup || "—" },
            {
              key: "price",
              label: "Price",
              render: (r) =>
                r.pricingBasis === "RATE_PER_MILLE"
                  ? "Per 1,000 by age: " + (r.rates || []).map((b) => b.ageFrom + "–" + b.ageTo + " " + b.ratePerMille).join(", ")
                  : pct(r.loadingPercent) + " of the plan premium",
            },
            { key: "cover", label: "Cover", render: (r) => (r.maxCover ? pula(r.minCover) + " – " + pula(r.maxCover) : "—") },
            {
              key: "act",
              label: "",
              render: (r) =>
                can(profile, "MANAGE_BENEFIT_RULE") && (
                  <Button variant="secondary" onClick={() => edit(r)}>
                    Change
                  </Button>
                ),
            },
          ]}
        />
      </Panel>
      <Panel title="Term factors and claim features" subtitle="The policy term as a rating factor; funeral maximum and accident uplift.">
        <DataTable
          rows={c.termFactors || []}
          loading={catalogue.loading}
          rowKey={(r) => r.product + r.termYears}
          searchFrom={99}
          columns={[
            { key: "product", label: "Product" },
            { key: "termYears", label: "Term", render: (r) => r.termYears + " years" },
            { key: "factor", label: "Factor", align: "right" },
            { key: "maxEndAge", label: "Latest age at the end", render: (r) => r.maxEndAge ?? "—" },
          ]}
        />
        <DataTable
          rows={c.claimFeatures || []}
          rowKey={(r) => r.product}
          searchFrom={99}
          columns={[
            { key: "product", label: "Product" },
            { key: "maxCoverPerLife", label: "Maximum cover per life", align: "right", render: (r) => pula(r.maxCoverPerLife) },
            { key: "accident", label: "Accident", render: (r) => r.accidentClaimType + ": × " + r.accidentMultiplier + ", waiting " + r.accidentWaitingDays + " days" },
            { key: "note", label: "Source" },
          ]}
        />
      </Panel>
    </>
  );
}
