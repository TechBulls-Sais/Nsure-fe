import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, CircleAlert, Send, Wallet } from "lucide-react";
import { newIdempotencyKey, request } from "../api";
import { formatWhen } from "../data";
import {
  amountText,
  approvedException,
  confirmationBody,
  confirmationLines,
  confirmationProblems,
  defaultMethod,
  keyAfterFailure,
  needsOffMandateReason,
  needsReload,
  openException,
} from "./paymentConfirm";
import "./payments.css";

function Btn({ icon: I, variant = "primary", children, ...props }) {
  return (
    <button type="button" className={"btn " + variant} {...props}>
      {I && <I className="icon icon-sm" strokeWidth={1.8} aria-hidden="true" />}
      {children}
    </button>
  );
}

function day(value) {
  if (!value) return "";
  return formatWhen(value, { day: "2-digit", month: "short", year: "numeric" }) || value;
}

/**
 * Confirm one premium (NS-20 staff, NS-32 portal). Loads what paying now would collect from `quotePath`, has the person
 * choose the method (never defaulted to the first one) and, for staff, enter the reference; then shows the amount,
 * method, reference, the period it pays for and the paid-to dates before anything is sent.
 *
 * `onConfirm(body, key)` sends it. The button is disabled while a confirmation is pending, and the same
 * Idempotency-Key is reused when a retry follows no answer or a server fault, so a repeat never collects twice.
 * It returns "leaving" when the browser is moving to a hosted checkout page.
 */
export function PremiumConfirm({
  session,
  quotePath,
  exceptionPath,
  label = "Pay premium",
  onConfirm,
  methodHint,
  locked = false,
  notify,
  refreshKey,
}) {
  const [quote, setQuote] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState({ method: "", reference: "", offMandateReason: "" });
  const [reviewing, setReviewing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [shown, setShown] = useState(false);
  const [askReason, setAskReason] = useState("");
  const [asking, setAsking] = useState(false);
  // One key per confirmation; kept across retries of that confirmation, replaced once it is settled or refused.
  const key = useRef(newIdempotencyKey());
  // A second click lands before React re-renders the disabled button: the ref closes that gap.
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    try {
      const { data } = await request(session, quotePath);
      setQuote(data);
      setLoadError("");
      setForm((f) => ({ ...f, method: f.method && data.methods?.includes(f.method) ? f.method : defaultMethod(data) }));
    } catch (err) {
      setLoadError(err.message);
    }
  }, [session, quotePath]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const problems = confirmationProblems(quote, form);
  const staff = quote?.channel === "STAFF";
  const set = (field) => (e) => {
    setForm((f) => ({ ...f, [field]: e.target.value }));
    setShown(false);
  };

  const submit = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      const outcome = await onConfirm(confirmationBody(quote, form), key.current);
      if (outcome === "leaving") return;
      key.current = newIdempotencyKey();
      setReviewing(false);
      setShown(false);
      setForm((f) => ({ ...f, reference: "", offMandateReason: "" }));
      await load();
    } catch (err) {
      const next = keyAfterFailure(err, key.current, newIdempotencyKey);
      setRetrying(next === key.current);
      key.current = next;
      setError(err.message);
      if (needsReload(err)) {
        setReviewing(false);
        await load();
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };

  const requestException = async () => {
    setAsking(true);
    try {
      await request(session, exceptionPath, {
        method: "POST",
        body: { periodStart: quote.periodStart, reason: askReason.trim() },
      });
      setAskReason("");
      notify?.("Advance exception requested. Someone in Finance must approve it before this premium is recorded.", "success");
      await load();
    } catch (err) {
      notify?.(err.message, "error");
    } finally {
      setAsking(false);
    }
  };

  if (loadError) {
    return (
      <p className="form-error" role="alert">
        {loadError}
      </p>
    );
  }
  if (!quote) {
    return (
      <p className="muted small" role="status">
        Loading the premium due…
      </p>
    );
  }

  const lines = confirmationLines(quote, form, { date: day });
  const exception = approvedException(quote);
  const asked = openException(quote);
  const hint = methodHint?.(form.method);

  if (!quote.payable) {
    return (
      <div className="pc-block">
        <p className="notice pc-blocked" role="status">
          <CircleAlert size={18} aria-hidden="true" />
          <span>
            {quote.blockedReason}
            {quote.payableFrom ? " You can pay it from " + day(quote.payableFrom) + "." : ""}
          </span>
        </p>
      </div>
    );
  }

  if (reviewing) {
    return (
      <div className="pc-block" aria-live="polite">
        <h4 className="pc-title">Confirm this payment</h4>
        <dl className="pc-lines">
          {lines.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          {staff && exception && (
            <div>
              <dt>Advance exception</dt>
              <dd>
                {exception.ref}, approved by {exception.decidedBy}
              </dd>
            </div>
          )}
          {staff && needsOffMandateReason(quote, form.method) && (
            <div>
              <dt>Why not the mandate</dt>
              <dd>{form.offMandateReason.trim()}</dd>
            </div>
          )}
        </dl>
        {hint && <p className="muted small">{hint}</p>}
        <div className="detail-actions">
          <Btn variant="secondary" icon={ArrowLeft} disabled={pending} onClick={() => setReviewing(false)}>
            Change
          </Btn>
          <Btn icon={Check} disabled={pending || locked} aria-busy={pending} onClick={submit}>
            {pending ? "Confirming…" : "Confirm " + amountText(quote)}
          </Btn>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
            {retrying ? " Confirm again to retry: it is sent as the same payment, so it cannot be collected twice." : ""}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="pc-block">
      <p className="pc-due">
        <strong>{amountText(quote)}</strong>{" "}
        for {day(quote.periodStart)} to {day(quote.periodEnd)}
        {quote.paidToNow ? " · paid to " + day(quote.paidToNow) + " now" : ""}
      </p>
      {quote.mandate && (
        <p className="muted small">
          Collected by {quote.mandate.method}
          {quote.mandate.institution ? " (" + quote.mandate.institution + ")" : ""}, mandate {quote.mandate.ref}.
        </p>
      )}
      {quote.collectionInFlight && <p className="notice pc-warn">{quote.collectionInFlight}</p>}
      <div className="field-grid pc-fields">
        <label className="form-label">
          <span>Payment method</span>
          <select className="input" value={form.method} onChange={set("method")} aria-invalid={shown && !!problems.method}>
            <option value="">Choose a method</option>
            {(quote.methods || []).map((m) => (
              <option key={m} value={m}>
                {m}
                {quote.mandate?.method === m ? " (mandate)" : ""}
              </option>
            ))}
          </select>
          {shown && problems.method && <small className="form-error">{problems.method}</small>}
        </label>
        {staff && (
          <label className="form-label">
            <span>Reference</span>
            <input
              className="input"
              value={form.reference}
              maxLength={60}
              placeholder="Receipt, EFT or wallet transaction number"
              onChange={set("reference")}
              aria-invalid={shown && !!problems.reference}
            />
            {shown && problems.reference && <small className="form-error">{problems.reference}</small>}
          </label>
        )}
        {staff && needsOffMandateReason(quote, form.method) && (
          <label className="form-label full">
            <span>Why this premium was not taken by the mandate</span>
            <textarea
              className="textarea"
              rows={2}
              maxLength={300}
              value={form.offMandateReason}
              onChange={set("offMandateReason")}
              aria-invalid={shown && !!problems.offMandateReason}
            />
            {shown && problems.offMandateReason && <small className="form-error">{problems.offMandateReason}</small>}
          </label>
        )}
      </div>
      {staff && quote.needsException && (
        <div className="notice pc-warn">
          <p>
            This premium starts more than {quote.advanceLimitMonths} month(s) ahead (payable from{" "}
            {day(quote.payableFrom)}). Recording it now needs an advance exception approved by Finance.
          </p>
          {asked ? (
            <p className="small">
              {asked.ref} was requested by {asked.requestedBy} and is waiting for a decision.
            </p>
          ) : exceptionPath ? (
            <div className="field-grid pc-fields">
              <label className="form-label full">
                <span>Reason for paying ahead</span>
                <textarea
                  className="textarea"
                  rows={2}
                  maxLength={500}
                  value={askReason}
                  onChange={(e) => setAskReason(e.target.value)}
                />
              </label>
              <Btn variant="secondary" icon={Send} disabled={asking || askReason.trim().length < 10} onClick={requestException}>
                Request exception
              </Btn>
            </div>
          ) : null}
        </div>
      )}
      {hint && <p className="muted small">{hint}</p>}
      <div className="detail-actions">
        <Btn
          icon={Wallet}
          disabled={locked || (staff && quote.needsException)}
          onClick={() => {
            setShown(true);
            setError("");
            if (Object.keys(problems).length === 0) setReviewing(true);
          }}
        >
          {label}
        </Btn>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
