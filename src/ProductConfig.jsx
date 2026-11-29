import Select from "./ui/Select";
import React, { useEffect, useState, useId } from "react";
import {
  Plus,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Layers3,
  SlidersHorizontal,
  ShieldCheck,
  Users,
  Wallet,
  Eye,
  Copy,
  FileText,
  Save,
  Sparkles,
  Search,
  ChevronRight,
} from "lucide-react";
import "./product-config.css";
import { StepReveal, BorderBeam } from "./ui/animated";
import { can } from "./ui/workspace";
import { request } from "./api";
import { ConfigStatus, ImportPackageButton, ReleaseDrawer } from "./configuration/ProductRelease";
import { CURRENCY } from "./data";

const base = {
  name: "",
  code: "",
  domain: "Individual Life",
  currency: CURRENCY,
  description: "",
  effective: "2026-10-01",
  minAge: 18,
  maxAge: 65,
  waiting: 3,
  cover: 500000,
  premium: 420,
  frequency: "Monthly",
  grace: 30,
  underwriting: "Manual review",
  benefits: ["Death benefit"],
  channels: ["Broker portal"],
  wording: "Standard life wording · v1.0",
  approvals: false,
  // SH02: the catalogue product and plan it is sold as (blank = a new product named like the configuration, plan
  // "Standard"), an optional rate table, and the typed rules (each with its owner) the release checklist needs.
  catalogueProduct: "",
  plan: "",
  rateTableRef: "",
  rules: {},
};
const steps = [
  ["The essentials", "Name, identity & launch date", Layers3],
  ["Benefits & eligibility", "What’s covered, and for whom", ShieldCheck],
  ["Pricing & operations", "Premiums, channels & servicing", Wallet],
  ["Review & publish", "Bring it all together", Eye],
];
const benefitChoices = [
  ["Death benefit", "Lump-sum protection for nominated beneficiaries.", "🛡️"],
  ["Accidental death", "Additional protection for an accidental event.", "✦"],
  ["Funeral benefit", "Support for funeral expenses and family needs.", "🌿"],
  ["Hospital cash", "A daily cash benefit for a hospital stay.", "💚"],
];
function Field({ label, children, hint }) {
  const id = useId();
  return (
    <label className="form-label">
      <span id={id}>{label}</span>
      {React.cloneElement(children, { "aria-labelledby": id })}
      {hint && <small className="config-field-hint">{hint}</small>}
    </label>
  );
}
function Status({ value }) {
  return <ConfigStatus value={value} />;
}
const amount = (v, c = CURRENCY) => c + " " + Number(v).toLocaleString("en-GB");

export default function ProductConfig({ session, products = [], profile, records, setRecords, notify, onSaveRecord }) {
  // The typed rule catalogue (NS-SH02-001/005): type, unit, range or values, and the owner of each rule.
  const [ruleCatalog, setRuleCatalog] = useState([]);
  const [releasing, setReleasing] = useState(null);
  useEffect(() => {
    if (!session) return;
    let live = true;
    request(session, "/portfolio/product-rules")
      .then((r) => live && setRuleCatalog(r.data || []))
      .catch(() => live && setRuleCatalog([]));
    return () => {
      live = false;
    };
  }, [session]);
  // The product-config endpoints' codes: create (POST), edit (PUT), and making a configuration Active.
  const canCreate = can(profile, "CREATE_PRODUCT");
  const canUpdate = can(profile, "UPDATE_PRODUCT");
  const canActivate = can(profile, "ACTIVATE_PRODUCT");
  const [editing, setEditing] = useState(null);
  const [step, setStep] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [errors, setErrors] = useState({});
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  // Saving needs CREATE_PRODUCT for a new configuration and UPDATE_PRODUCT for a saved one.
  const canSave = !readOnly && (editing?.id ? canUpdate : canCreate);
  // NS-SH02-003: only a saved configuration that is in review can be activated, and never by the person who made
  // its content (the server refuses both; the button is not offered).
  const madeByMe =
    Boolean(profile?.username && editing?.madeBy) &&
    editing.madeBy.toLowerCase() === profile.username.toLowerCase();
  const inReview = Boolean(editing?.id) && editing.status === "In review";
  const isActive = Boolean(editing?.id) && editing.status === "Active";
  const mayActivate = canSave && canActivate && inReview && !madeByMe;
  const activationNote = !editing?.id || !canActivate
    ? null
    : isActive
      ? null
      : !inReview
        ? "Submit this configuration for review first. Another user activates it once reviewed."
        : madeByMe
          ? "You made this version, so another user must activate it."
          : "Activate only as reviewed: activating cannot include changes.";
  const start = (record, copy = false) => {
    // Opening a saved configuration without UPDATE_PRODUCT shows it read-only.
    setReadOnly(Boolean(record) && !copy && !canUpdate);
    setEditing(
      record
        ? {
            ...record,
            id: copy ? null : record.id,
            name: copy ? record.name + " copy" : record.name,
            code: copy ? record.code + "-COPY" : record.code,
            status: copy ? "Draft" : record.status,
            benefits: [...record.benefits],
            channels: [...record.channels],
            approvals: false,
            catalogueProduct: copy ? "" : record.catalogueProduct || "",
            plan: copy ? "" : record.plan || "",
            rateTableRef: record.rateTableRef || "",
            rules: { ...(record.rules || {}) },
          }
        : {
            ...base,
            benefits: [...base.benefits],
            channels: [...base.channels],
            rules: {},
          },
    );
    setStep(0);
    setErrors({});
    setCancelConfirm(false);
    window.scrollTo(0, 0);
  };
  const update = (key, value) => {
    setEditing((p) => ({ ...p, [key]: value }));
    setErrors({});
  };
  const toggle = (key, value) =>
    update(
      key,
      editing[key].includes(value)
        ? editing[key].filter((x) => x !== value)
        : [...editing[key], value],
    );
  const validate = (part, all = false) => {
    const e = {};
    if (all || part === 0) {
      if (!editing.name.trim()) e.name = "Give your product a name.";
      if (!/^[A-Z0-9-]{2,20}$/.test(editing.code))
        e.code = "Use 2–20 uppercase letters, numbers, or hyphens.";
      if (records.some((p) => p.code === editing.code && p.id !== editing.id))
        e.code = "This code is already in use. Choose a unique code.";
      if (!editing.effective) e.effective = "Choose an effective date.";
    }
    if (all || part === 1) {
      if (!editing.benefits.length) e.benefits = "Select at least one benefit.";
      if (
        editing.minAge === "" ||
        editing.maxAge === "" ||
        Number(editing.minAge) < 0 ||
        Number(editing.maxAge) > 100 ||
        Number(editing.minAge) > Number(editing.maxAge)
      )
        e.age =
          "Entry ages must be between 0 and 100, with minimum no higher than maximum.";
      if (!(Number(editing.cover) > 0))
        e.cover = "Enter a cover amount greater than zero.";
      if (
        editing.waiting === "" ||
        Number(editing.waiting) < 0 ||
        Number(editing.waiting) > 36
      )
        e.waiting = "Waiting period must be 0–36 months.";
    }
    if (all || part === 2) {
      if (!(Number(editing.premium) > 0))
        e.premium = "Enter a premium greater than zero.";
      if (
        editing.grace === "" ||
        Number(editing.grace) < 0 ||
        Number(editing.grace) > 90
      )
        e.grace = "Grace period must be 0–90 days.";
      if (!editing.channels.length)
        e.channels = "Choose at least one distribution channel.";
    }
    if (part === 3 && !editing.approvals)
      e.approvals = "Confirm the settings before saving.";
    setErrors(e);
    return Object.keys(e).length === 0;
  };
  const save = async (status) => {
    if (!canSave || (status === "Active" && !mayActivate)) return;
    if (status === "Withdrawn" && !(canActivate && isActive)) return;
    if (status === "Draft" || status === "Withdrawn") {
      if (!validate(0)) {
        setStep(0);
        return;
      }
    } else if (!validate(3, true)) return;
    const draft = {
      ...editing,
      name: editing.name.trim(),
      status,
      version: editing.id ? (editing.version || 1) + 1 : 1,
    };
    let saved;
    try {
      saved = onSaveRecord ? await onSaveRecord(draft) : { ...draft, id: editing.id || "CFG-NEW" };
    } catch (error) {
      notify(error.message, "error");
      return;
    }
    setRecords((list) =>
      editing.id
        ? list.map((p) => (p.id === editing.id ? saved : p))
        : [saved, ...list],
    );
    setEditing(null);
    notify(
      status === "Active"
        ? "Product configuration activated: its plan is on sale (or scheduled for its effective date)."
        : status === "Withdrawn"
          ? "Product configuration withdrawn from sale."
        : status === "In review"
          ? "Product configuration submitted for review."
          : "Product draft saved.",
    );
  };
  const filtered = records.filter(
    (p) =>
      (filter === "All" || p.status === filter) &&
      (p.name + " " + p.code + " " + p.domain)
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const errorList = Object.values(errors);

  if (!editing)
    return (
      <>
        <div className="page-heading">
          <div>
            <div className="eyebrow">DESIGN THE NEXT CHAPTER</div>
            <h1>A little configuration. A lot of possibility.</h1>
            <p className="subtitle">
              Shape your next insurance product, one thoughtful detail at a
              time.
            </p>
          </div>
          {canCreate && session && (
            <ImportPackageButton
              session={session}
              notify={notify}
              onImported={(saved) => setRecords((list) => [saved, ...list])}
            />
          )}
          {canCreate && (
            <button className="btn primary" onClick={() => start()}>
              <Plus className="icon icon-sm" />
              Create product
            </button>
          )}
        </div>
        <div className="config-banner">
          <div className="config-banner-icon">
            <SlidersHorizontal size={30} />
          </div>
          <div>
            <span className="eyebrow">PRODUCT STUDIO</span>
            <h2>From an idea to a ready-to-review product.</h2>
            <p>
              Configure benefits, eligibility and pricing in a guided workspace.
              No code needed.
            </p>
          </div>
          <span className="badge purple">
            <Sparkles size={13} /> Product studio
          </span>
        </div>
        <div className="config-stats">
          {[
            ["All configurations", records.length, Layers3, "green"],
            [
              "Work in progress",
              records.filter((p) => p.status === "Draft").length,
              FileText,
              "purple",
            ],
            [
              "Awaiting review",
              records.filter((p) => p.status === "In review").length,
              Eye,
              "amber",
            ],
            [
              "Active",
              records.filter((p) => p.status === "Active").length,
              ShieldCheck,
              "blue",
            ],
          ].map(([label, value, Icon, color]) => (
            <div className="config-stat" key={label}>
              <span className={"stat-icon " + color}>
                <Icon size={19} />
              </span>
              <div>
                <strong>{value}</strong>
                <small>{label}</small>
              </div>
            </div>
          ))}
        </div>
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Your product configurations</h2>
              <p className="subtitle">
                A home for ideas, drafts, and everything in between.
              </p>
            </div>
          </div>
          <div className="filters">
            <div className="filter-tabs">
              {["All", "Draft", "In review", "Approved", "Scheduled", "Active", "Withdrawn"].map((s) => (
                <button
                  className={"filter-tab " + (s === filter ? "active" : "")}
                  key={s}
                  onClick={() => setFilter(s)}
                >
                  {s}
                </button>
              ))}
            </div>
            <label className="search-box">
              <Search size={16} />
              <input
                aria-label="Search configurations"
                placeholder="Search products or codes…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Business line</th>
                  <th>Benefits</th>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div className="person-cell">
                        <span className="config-product-mark">
                          <Layers3 size={19} />
                        </span>
                        <div>
                          <strong className="person-name">{p.name}</strong>
                          <div className="person-sub">
                            {p.code} · {p.currency}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      {p.domain}
                      <div className="person-sub">
                        sells as {p.sellsAs || p.name} – {p.sellsAsPlan || "Standard"}
                        {p.published ? (p.status === "Active" ? " · on sale" : " · off sale") : ""}
                      </div>
                    </td>
                    <td>{p.benefits.length} configured</td>
                    <td>v{p.version}.0</td>
                    <td>
                      <Status value={p.status} />
                    </td>
                    <td>
                      <div className="config-row-actions">
                        <button
                          className="text-link"
                          onClick={() => start(p)}
                          aria-label={(canUpdate ? "Configure " : "View ") + p.name}
                        >
                          {canUpdate ? "Configure" : "View"} <ChevronRight size={14} />
                        </button>
                        {session && (
                          <button
                            className="text-link"
                            onClick={() => setReleasing(p)}
                            aria-label={"Release " + p.name}
                          >
                            Release
                          </button>
                        )}
                        {canCreate && (
                          <button
                            className="icon-btn"
                            onClick={() => start(p, true)}
                            aria-label={"Duplicate " + p.name}
                          >
                            <Copy size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!filtered.length && (
              <div className="empty-state">
                <Search />
                <h3>No configurations found</h3>
                <p>Try another search, or create a new product.</p>
              </div>
            )}
          </div>
          <div className="table-footer">
            {filtered.length} configurations
            <span>Saved on the server · every save keeps a version · activation puts the plan on sale</span>
          </div>
        </section>
        {releasing && (
          <ReleaseDrawer
            session={session}
            profile={profile}
            notify={notify}
            config={releasing}
            onClose={() => setReleasing(null)}
            onChanged={(saved) => {
              setRecords((list) => list.map((p) => (p.id === saved.id ? saved : p)));
              setReleasing(saved);
            }}
          />
        )}
      </>
    );
  return (
    <>
      <div className="page-heading">
        <div>
          <button
            className="text-link config-back"
            onClick={() => (readOnly ? setEditing(null) : setCancelConfirm(true))}
          >
            <ArrowLeft size={15} /> All configurations
          </button>
          <h1>
            {editing.id
              ? "Make a good product even better."
              : "Let’s bring your next product to life."}
          </h1>
          <p className="subtitle">
            {editing.id
              ? editing.code + (canSave ? " · Editing configuration" : " · Read only: changing it needs UPDATE_PRODUCT")
              : "A guided setup, from the essentials to the finishing touches."}
          </p>
        </div>
        {canSave && (
          <button className="btn secondary" onClick={() => save("Draft")}>
            <Save size={16} />
            Save draft
          </button>
        )}
      </div>
      {cancelConfirm && (
        <div className="config-confirm" role="alert">
          <div>
            <strong>Leave the editor?</strong>
            <p>
              Unsaved changes will be discarded. You can save a draft first.
            </p>
          </div>
          <button
            className="btn secondary"
            onClick={() => setCancelConfirm(false)}
          >
            Keep editing
          </button>
          <button className="btn primary" onClick={() => setEditing(null)}>
            Discard changes
          </button>
        </div>
      )}
      <div className="config-builder">
        <aside className="config-steps">
          <div className="eyebrow">YOUR PRODUCT BLUEPRINT</div>
          {steps.map(([title, sub, Icon], i) => (
            <button
              key={title}
              className={
                "config-step " +
                (i === step ? "current" : i < step ? "done" : "")
              }
              disabled={i > step}
              onClick={() => {
                setStep(i);
                setErrors({});
              }}
            >
              <span className="config-step-number">
                {i < step ? <Check size={16} /> : i + 1}
              </span>
              <span>
                <strong>{title}</strong>
                <small>{sub}</small>
              </span>
            </button>
          ))}
          <div className="config-help">
            <span>🌱</span>
            <strong>Room to grow.</strong>
            <p>
              Start simple. You can come back and refine your configuration any
              time.
            </p>
          </div>
        </aside>
        <form
          className="panel config-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (step < 3 && validate(step)) {
              setStep(step + 1);
              window.scrollTo(0, 0);
            } else if (step === 3 && canSave) save("In review");
          }}
        >
          <div className="config-form-heading">
            <span className="config-step-pill">STEP {step + 1} OF 4</span>
            <h2>{steps[step][0]}</h2>
            <p>{steps[step][1]}.</p>
          </div>
          {errorList.length > 0 && (
            <div className="config-errors" role="alert">
              <strong>Let’s check a few details.</strong>
              <ul>
                {errorList.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          )}
          <StepReveal step={step}>
            {step === 0 && (
              <div className="config-form-body">
                <div className="field-grid">
                  <Field label="Product name">
                    <input
                      className="input"
                      value={editing.name}
                      placeholder="e.g. LifeCare Essential"
                      onChange={(e) => update("name", e.target.value)}
                    />
                  </Field>
                  <Field
                    label="Product code"
                    hint="A unique internal reference, e.g. LC-ESS."
                  >
                    <input
                      className="input"
                      value={editing.code}
                      maxLength={20}
                      placeholder="LC-ESS"
                      onChange={(e) =>
                        update("code", e.target.value.toUpperCase())
                      }
                    />
                  </Field>
                  <Field label="Business line">
                    <Select
                      className="select"
                      value={editing.domain}
                      onChange={(e) => update("domain", e.target.value)}
                    >
                      <option>Individual Life</option>
                      <option>Group Life</option>
                    </Select>
                  </Field>
                  <Field label="Currency">
                    <Select
                      className="select"
                      value={editing.currency}
                      onChange={(e) => update("currency", e.target.value)}
                    >
                      <option>{CURRENCY}</option>
                      <option>ZAR</option>
                      <option>USD</option>
                    </Select>
                  </Field>
                  <Field label="Effective date">
                    <input
                      className="input"
                      type="date"
                      value={editing.effective}
                      onChange={(e) => update("effective", e.target.value)}
                    />
                  </Field>
                  <Field label="Wording package">
                    <Select
                      className="select"
                      value={editing.wording}
                      onChange={(e) => update("wording", e.target.value)}
                    >
                      <option>Standard life wording · v1.0</option>
                      <option>Family protection wording · v1.0</option>
                      <option>Group life wording · v1.0</option>
                    </Select>
                  </Field>
                </div>
                <Field label="A short description">
                  <textarea
                    className="textarea"
                    rows={3}
                    value={editing.description}
                    placeholder="What makes this product right for your customers?"
                    onChange={(e) => update("description", e.target.value)}
                  />
                </Field>
              </div>
            )}
            {step === 1 && (
              <div className="config-form-body">
                <h3>Choose the protection you want to offer</h3>
                <p className="subtitle">Select one or more benefits.</p>
                <div className="config-benefits">
                  {benefitChoices.map(([name, desc, emoji]) => (
                    <label
                      className={
                        "config-benefit " +
                        (editing.benefits.includes(name) ? "selected" : "")
                      }
                      key={name}
                    >
                      <span className="config-benefit-emoji">{emoji}</span>
                      <span>
                        <strong>{name}</strong>
                        <small>{desc}</small>
                      </span>
                      <input
                        type="checkbox"
                        checked={editing.benefits.includes(name)}
                        onChange={() => toggle("benefits", name)}
                      />
                    </label>
                  ))}
                </div>
                <h3 className="section-title">Set a few ground rules</h3>
                <div className="field-grid">
                  <Field label="Minimum entry age">
                    <input
                      className="input"
                      type="number"
                      min="0"
                      max="100"
                      value={editing.minAge}
                      onChange={(e) => update("minAge", e.target.value)}
                    />
                  </Field>
                  <Field label="Maximum entry age">
                    <input
                      className="input"
                      type="number"
                      min="0"
                      max="100"
                      value={editing.maxAge}
                      onChange={(e) => update("maxAge", e.target.value)}
                    />
                  </Field>
                  <Field
                    label={
                      "Benefit limit (" + editing.currency + ")"
                    }
                    hint="The limit for this configuration."
                  >
                    <input
                      className="input"
                      type="number"
                      min="1"
                      value={editing.cover}
                      onChange={(e) => update("cover", e.target.value)}
                    />
                  </Field>
                  <Field label="Waiting period (months)">
                    <input
                      className="input"
                      type="number"
                      min="0"
                      max="36"
                      value={editing.waiting}
                      onChange={(e) => update("waiting", e.target.value)}
                    />
                  </Field>
                </div>
                <h3 className="section-title">Where it is sold</h3>
                <div className="field-grid">
                  <Field
                    label="Catalogue product"
                    hint="Leave empty to release it as a new product with this configuration's name."
                  >
                    <input
                      className="input"
                      list="config-catalogue-products"
                      value={editing.catalogueProduct}
                      placeholder={editing.name || "New product"}
                      onChange={(e) => update("catalogueProduct", e.target.value)}
                    />
                  </Field>
                  <datalist id="config-catalogue-products">
                    {products.map((p) => (
                      <option key={p.name} value={p.name} />
                    ))}
                  </datalist>
                  <Field label="Plan" hint="The plan quoting offers, e.g. Plus. Empty means Standard.">
                    <input
                      className="input"
                      value={editing.plan}
                      maxLength={60}
                      placeholder="Standard"
                      onChange={(e) => update("plan", e.target.value)}
                    />
                  </Field>
                </div>
              </div>
            )}
            {step === 2 && (
              <div className="config-form-body">
                <div className="config-inline-note">
                  <Sparkles size={19} />
                  <p>
                    Set the fixed premium for this product.
                  </p>
                </div>
                <div className="field-grid">
                  <Field label={"Premium (" + editing.currency + ")"}>
                    <input
                      className="input"
                      type="number"
                      min="1"
                      value={editing.premium}
                      onChange={(e) => update("premium", e.target.value)}
                    />
                  </Field>
                  <Field label="Premium frequency">
                    <Select
                      className="select"
                      value={editing.frequency}
                      onChange={(e) => update("frequency", e.target.value)}
                    >
                      <option>Monthly</option>
                      <option>Quarterly</option>
                      <option>Annually</option>
                    </Select>
                  </Field>
                  <Field label="Grace period (days)">
                    <input
                      className="input"
                      type="number"
                      min="0"
                      max="90"
                      value={editing.grace}
                      onChange={(e) => update("grace", e.target.value)}
                    />
                  </Field>
                  <Field label="Underwriting approach">
                    <Select
                      className="select"
                      value={editing.underwriting}
                      onChange={(e) => update("underwriting", e.target.value)}
                    >
                      <option>Manual review</option>
                      <option>Rules-based referral</option>
                      <option>Simplified acceptance</option>
                    </Select>
                  </Field>
                </div>
                <h3 className="section-title">Where will customers find it?</h3>
                <div className="config-channel-list">
                  {[
                    "Broker portal",
                    "Customer portal",
                    "Operations workspace",
                    "Employer portal",
                  ].map((channel) => (
                    <label className="config-channel" key={channel}>
                      <input
                        type="checkbox"
                        checked={editing.channels.includes(channel)}
                        onChange={() => toggle("channels", channel)}
                      />
                      <Users size={17} />
                      {channel}
                    </label>
                  ))}
                </div>
                <p className="config-field-hint">
                  Channel selections do not change portal access. Selling through the broker portal needs a
                  commission rule for the product before release.
                </p>
                <h3 className="section-title">Product rules</h3>
                <p className="config-field-hint">
                  Typed values with an owner each. Nothing entered here is executed. Release needs typed benefits, the claim
                  calculation and billing rules, the age basis,
                  the refund and the termination rules.
                </p>
                <div className="field-grid">
                  {ruleCatalog.map((r) => {
                    const value = editing.rules?.[r.key];
                    const setRule = (v) => update("rules", { ...(editing.rules || {}), [r.key]: v });
                    const label =
                      r.label + (r.unit ? " (" + r.unit + ")" : "") + (r.releaseGroup ? " *" : "");
                    const hint = r.owner + (r.min != null ? " · " + r.min + "–" + r.max : "") + " · " + r.help;
                    if (r.type === "ENUM")
                      return (
                        <Field key={r.key} label={label} hint={hint}>
                          <select
                            className="input"
                            value={value ?? ""}
                            onChange={(e) => setRule(e.target.value || null)}
                          >
                            <option value="">Not set</option>
                            {r.allowed.map((a) => (
                              <option key={a} value={a}>
                                {a.toLowerCase().replaceAll("_", " ")}
                              </option>
                            ))}
                          </select>
                        </Field>
                      );
                    if (r.type === "BENEFITS")
                      return (
                        <Field key={r.key} label={label} hint={hint} full>
                          <BenefitDefinitions value={value || []} schema={r.itemSchema || {}} onChange={setRule} />
                        </Field>
                      );
                    if (r.type === "LIST")
                      return (
                        <Field key={r.key} label={label} hint={hint}>
                          <div className="config-rule-list">
                            {r.allowed.map((a) => (
                              <label key={a} className="checkbox-label">
                                <input
                                  type="checkbox"
                                  checked={(value || []).includes(a)}
                                  onChange={() =>
                                    setRule(
                                      (value || []).includes(a)
                                        ? (value || []).filter((x) => x !== a)
                                        : [...(value || []), a],
                                    )
                                  }
                                />
                                <span>{a.toLowerCase().replaceAll("_", " ")}</span>
                              </label>
                            ))}
                          </div>
                        </Field>
                      );
                    return (
                      <Field key={r.key} label={label} hint={hint}>
                        <input
                          className="input"
                          type="number"
                          min={r.min ?? undefined}
                          max={r.max ?? undefined}
                          value={value ?? ""}
                          onChange={(e) => setRule(e.target.value === "" ? null : e.target.value)}
                        />
                      </Field>
                    );
                  })}
                  <Field label="Rate table (optional)" hint="A rate table of this product's plan, e.g. RT-00001. Empty: the flat premium above.">
                    <input
                      className="input"
                      value={editing.rateTableRef}
                      maxLength={20}
                      placeholder="RT-00001"
                      onChange={(e) => update("rateTableRef", e.target.value.toUpperCase())}
                    />
                  </Field>
                </div>
              </div>
            )}
            {step === 3 && (
              <div className="config-form-body">
                <div className="config-review-intro">
                  <span className="stat-icon green">
                    <CheckCircle2 size={22} />
                  </span>
                  <div>
                    <h3>Looking good. One last look?</h3>
                    <p className="subtitle">
                      Your product blueprint is ready for review.
                    </p>
                  </div>
                </div>
                <div className="config-review-grid">
                  {[
                    ["Product", editing.name],
                    [
                      "Code & version",
                      editing.code +
                        " · v" +
                        (editing.id ? (editing.version || 1) + 1 : 1) +
                        ".0",
                    ],
                    ["Business line", editing.domain],
                    ["Effective date", editing.effective],
                    [
                      "Entry ages",
                      editing.minAge + "–" + editing.maxAge + " years",
                    ],
                    ["Waiting period", editing.waiting + " months"],
                    ["Benefit limit", amount(editing.cover, editing.currency)],
                    [
                      "Premium",
                      amount(editing.premium, editing.currency) +
                        " · " +
                        editing.frequency,
                    ],
                    ["Grace period", editing.grace + " days"],
                    ["Underwriting", editing.underwriting],
                    [
                      "Sold as",
                      (editing.catalogueProduct || editing.name || "New product") + " – " + (editing.plan || "Standard"),
                    ],
                    ["Rates", editing.rateTableRef ? "Rate table " + editing.rateTableRef : "Flat premium"],
                    [
                      "Rules set",
                      Object.values(editing.rules || {}).filter((v) => v !== null && v !== "" && !(Array.isArray(v) && !v.length))
                        .length + " of " + ruleCatalog.length,
                    ],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <small>{k}</small>
                      <strong>{v}</strong>
                    </div>
                  ))}
                </div>
                <div className="config-review-section">
                  <small>INCLUDED BENEFITS</small>
                  <div className="config-tags">
                    {editing.benefits.map((b) => (
                      <span key={b}>
                        <Check size={13} />
                        {b}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="config-review-section">
                  <small>DISTRIBUTION CHANNELS</small>
                  <p>{editing.channels.join(" · ")}</p>
                </div>
                <div className="config-review-section">
                  <small>WORDING PACKAGE</small>
                  <p>{editing.wording}</p>
                </div>
                <label className="checkbox-label config-ack">
                  <input
                    type="checkbox"
                    checked={editing.approvals}
                    onChange={(e) => update("approvals", e.target.checked)}
                  />
                  <span>
                    I confirm these settings are ready to publish.
                  </span>
                </label>
              </div>
            )}
          </StepReveal>
          {step === 3 && canSave && activationNote && (
            <p className="config-preview-note" role="note">
              <ShieldCheck size={14} />
              {activationNote}
            </p>
          )}
          <div className="config-form-footer">
            <button
              type="button"
              className="btn secondary"
              onClick={() =>
                step > 0 ? setStep(step - 1) : readOnly ? setEditing(null) : setCancelConfirm(true)
              }
            >
              <ArrowLeft size={15} />
              {step > 0 ? "Back" : "Cancel"}
            </button>
            <div>
              {step === 3 && canSave && isActive && canActivate && (
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => save("Withdrawn")}
                >
                  Withdraw from sale
                </button>
              )}
              {step === 3 && mayActivate && (
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => save("Active")}
                >
                  <ShieldCheck size={15} />
                  Activate
                </button>
              )}
              {(step < 3 || canSave) && (
                <button type="submit" className="btn primary">
                  {step === 3 ? "Submit for review" : "Continue"}
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          </div>
        </form>
        <aside className="config-preview">
          <span className="eyebrow">YOUR PRODUCT AT A GLANCE</span>
          <div className="config-preview-card" style={{ position: "relative" }}>
            <BorderBeam />
            <span className="config-preview-icon">
              <ShieldCheck size={30} />
            </span>
            <span className="badge green">{editing.domain}</span>
            <h2>{editing.name || "Your next great product"}</h2>
            <p>
              {editing.description ||
                "A little peace of mind, thoughtfully designed."}
            </p>
            <div className="config-preview-amount">
              <small>BENEFIT LIMIT</small>
              <strong>{amount(editing.cover, editing.currency)}</strong>
            </div>
            <ul>
              {editing.benefits.map((b) => (
                <li key={b}>
                  <Check size={14} />
                  {b}
                </li>
              ))}
            </ul>
            <div className="config-preview-price">
              <strong>{amount(editing.premium, editing.currency)}</strong>
              <small>{editing.frequency.toLowerCase()} · premium</small>
            </div>
          </div>
          <p className="config-preview-note">
            <Eye size={14} />
            Preview updates as you configure.
          </p>
          <p className="config-preview-note">
            Not a quotation.
          </p>
        </aside>
      </div>
    </>
  );
}

// NS-SH02-001: typed benefit definitions (code, the insured event that pays it, amount basis, value, waiting period)
// instead of free text. The server validates each item against the rule catalogue's schema.
function BenefitDefinitions({ value, schema, onChange }) {
  const rows = Array.isArray(value) ? value : [];
  const set = (i, key, v) => onChange(rows.map((row, j) => (j === i ? { ...row, [key]: v } : row)));
  const text = (s) => String(s).toLowerCase().replaceAll("_", " ");
  return (
    <div className="config-benefits">
      {rows.length === 0 && <p className="config-field-hint">No typed benefits yet. Release needs at least one.</p>}
      {rows.map((row, i) => (
        <div key={i} className="field-grid" style={{ marginBottom: 8 }}>
          <select className="input" value={row.code || ""} onChange={(e) => set(i, "code", e.target.value)} aria-label="Benefit">
            <option value="">Benefit…</option>
            {(schema.code || []).map((c) => (
              <option key={c} value={c}>
                {text(c)}
              </option>
            ))}
          </select>
          <select className="input" value={row.event || ""} onChange={(e) => set(i, "event", e.target.value)} aria-label="Paid on">
            <option value="">Paid on…</option>
            {(schema.event || []).map((c) => (
              <option key={c} value={c}>
                {text(c)}
              </option>
            ))}
          </select>
          <select className="input" value={row.basis || ""} onChange={(e) => set(i, "basis", e.target.value)} aria-label="Amount basis">
            <option value="">Amount basis…</option>
            {(schema.basis || []).map((c) => (
              <option key={c} value={c}>
                {text(c)}
              </option>
            ))}
          </select>
          <input
            className="input"
            type="number"
            min="1"
            placeholder={row.basis === "SUM_ASSURED_PERCENT" ? "% of sum assured" : row.basis === "DAILY_BENEFIT" ? "per day" : "amount"}
            value={row.value ?? ""}
            onChange={(e) => set(i, "value", e.target.value)}
            aria-label="Value"
          />
          <input
            className="input"
            type="number"
            min="0"
            max="36"
            placeholder="waiting months"
            value={row.waitingMonths ?? ""}
            onChange={(e) => set(i, "waitingMonths", e.target.value)}
            aria-label="Waiting months"
          />
          <button type="button" className="btn secondary" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn secondary"
        onClick={() => onChange([...rows, { code: "", event: "", basis: "SUM_ASSURED_PERCENT", value: "", waitingMonths: 0 }])}
      >
        Add benefit
      </button>
    </div>
  );
}
