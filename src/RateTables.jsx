import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Ban,
  CalendarClock,
  Check,
  ChevronRight,
  Download,
  GitCompare,
  History,
  Info,
  Mail,
  Percent,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  Upload,
  X,
} from "lucide-react";
import { fetchFile, request } from "./api";
import { Button, Dialog, Field, can, when } from "./ui/workspace";
import "./rate-tables.css";
import { CURRENCY, formatDay, formatMoney, todayIso } from "./data";
import {
  NOTICE_CHANNELS,
  approveBody,
  createPayload,
  createProblems,
  creatablePlanLabel,
  creatablePlans,
  earliestEffective,
  effectiveError,
  listStatus,
  noticeError,
  versionButtons,
  workflowHint,
} from "./rating/rateWorkflow.js";

// Rate tables in the demo server's format (docs/spec/03 §3, 11 §4): a table per product plan,
// versions, and a grid of age bands down by life types across, priced per month.
//
// Spec 11 §3 workflow: the editor never touches the live price. Saving writes the table's DRAFT; the author submits it
// (PENDING_APPROVAL); a second person with PUBLISH_RATE_TABLE approves it for a date (SCHEDULED, or PUBLISHED when that
// date is today) or rejects it back to the author. Only the PUBLISHED version prices quotes and policies.

const amount = (value) =>
  value === null || value === undefined || value === ""
    ? "—"
    : Number(value).toLocaleString("en-GB", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
const pula = (value) => formatMoney(Number(value || 0));
const pula2 = (value) => formatMoney(value, { cents: "always" });
const pct = (value) =>
  value === null || value === undefined ? "—" : (Number(value) > 0 ? "+" : "") + amount(value) + "%";
// NS-33: a time shows the business date it falls on (not its UTC date); a date-only value shows as it is.
const day = (value) => formatDay(value, "");
// The insurer's business date (Africa/Gaborone), as the server counts notice and effective dates.
const today = () => todayIso();

// Status words and pill colours for each version state.
const STATUS = {
  DRAFT: ["Draft", "draft"],
  PENDING_APPROVAL: ["Pending approval", "pending"],
  SCHEDULED: ["Scheduled", "scheduled"],
  PUBLISHED: ["Published · live", "live"],
  SUPERSEDED: ["Superseded", "off"],
  REJECTED: ["Rejected", "rejected"],
};
// A scheduled version cancelled before it took effect is stored as REJECTED with this reason prefix.
const CANCELLED_PREFIX = "Cancelled before it took effect";
const isCancelled = (v) => v?.status === "REJECTED" && String(v.rejectionReason || "").startsWith(CANCELLED_PREFIX);
const EDITABLE = ["DRAFT", "REJECTED"];
const IN_FLIGHT = ["PENDING_APPROVAL", "SCHEDULED"];

function StatusPill({ version }) {
  if (!version) return null;
  const [label, tone] = STATUS[version.status] || [version.status || (version.current ? "Published · live" : "—"), "off"];
  return <span className={"rt-status " + tone}>{isCancelled(version) ? "Cancelled" : label}</span>;
}

let nextKey = 0;
const bandKey = () => "band-" + ++nextKey;

// The editable copy of a version's grid: strings, so a half-typed number survives a re-render.
function toDraft(grid) {
  if (!grid) return { cover: {}, bands: [] };
  return {
    cover: Object.fromEntries(
      grid.lifeTypes.map((type) => [type, grid.cover[type] != null ? String(grid.cover[type]) : ""]),
    ),
    // Loaded bands are keyed by position, so the saved copy and the draft line up cell for cell.
    bands: grid.bands.map((band, i) => ({
      key: "saved-" + i,
      ageFrom: String(band.ageFrom),
      ageTo: String(band.ageTo),
      premiums: Object.fromEntries(
        grid.lifeTypes.map((type) => [
          type,
          band.premiums[type] != null ? Number(band.premiums[type]).toFixed(2) : "",
        ]),
      ),
    })),
  };
}

function draftRows(draft, lifeTypes) {
  const rows = [];
  for (const band of draft.bands) {
    for (const lifeType of lifeTypes) {
      const premium = band.premiums[lifeType];
      if (premium === "" || premium === undefined) continue;
      rows.push({
        lifeType,
        ageFrom: band.ageFrom === "" ? null : Number(band.ageFrom),
        ageTo: band.ageTo === "" ? null : Number(band.ageTo),
        coverAmount: draft.cover[lifeType] === "" || draft.cover[lifeType] === undefined ? null : Number(draft.cover[lifeType]),
        monthlyPremium: Number(premium),
      });
    }
  }
  return rows;
}

// Client-side copy of rules V5–V8, so problems show while typing; the server checks again on save.
function draftProblems(draft, lifeTypes) {
  const bandIssues = {};
  const add = (key, text) => (bandIssues[key] = [...(bandIssues[key] || []), text]);
  for (const band of draft.bands) {
    const from = Number(band.ageFrom);
    const to = Number(band.ageTo);
    if (band.ageFrom === "" || band.ageTo === "" || from > to)
      add(band.key, "Age from must be less than or equal to age to.");
    else if (from < 0) add(band.key, "Age cannot be negative.");
    for (const type of lifeTypes) {
      const value = band.premiums[type];
      if (value !== "" && value !== undefined && !(Number(value) > 0))
        add(band.key, type + ": premium must be greater than 0.");
    }
  }
  for (const type of lifeTypes) {
    const priced = draft.bands
      .filter((band) => band.premiums[type] !== "" && band.premiums[type] !== undefined && band.ageFrom !== "" && band.ageTo !== "")
      .sort((a, b) => Number(a.ageFrom) - Number(b.ageFrom));
    for (let i = 1; i < priced.length; i++) {
      if (Number(priced[i].ageFrom) <= Number(priced[i - 1].ageTo))
        add(
          priced[i].key,
          `${type}: ${priced[i].ageFrom}–${priced[i].ageTo} overlaps ${priced[i - 1].ageFrom}–${priced[i - 1].ageTo}.`,
        );
    }
    const used = draft.bands.some((band) => band.premiums[type] !== "" && band.premiums[type] !== undefined);
    if (used && !(Number(draft.cover[type]) > 0)) add("cover", type + ": enter a cover amount.");
  }
  return bandIssues;
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export default function RateTables({ session, notify, profile }) {
  const [tables, setTables] = useState(null);
  const [error, setError] = useState("");
  const [openRef, setOpenRef] = useState(null);
  const [creating, setCreating] = useState(false);
  const canCreate = can(profile, "CREATE_RATE_TABLE");

  const load = () =>
    request(session, "/admin/rate-tables")
      .then(({ data }) => {
        setTables(data || []);
        setError("");
      })
      .catch((e) => setError(e.message));

  useEffect(() => {
    load();
  }, []);

  if (openRef)
    return (
      <RateTableDetail
        session={session}
        notify={notify}
        profile={profile}
        reference={openRef}
        onBack={() => {
          setOpenRef(null);
          load();
        }}
      />
    );

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">YOUR CONNECTED WORKSPACE</div>
          <h1>Rate tables</h1>
          <p className="subtitle">
            Age-banded monthly rates for each plan. Plans without a table use their flat premium. Changes are drafted,
            approved by a second person and only then published.
          </p>
        </div>
        {canCreate && (
          <div className="heading-actions">
            <Button icon={Plus} onClick={() => setCreating(true)}>
              New rate table
            </Button>
          </div>
        )}
      </div>
      {creating && (
        <CreateTableDialog
          session={session}
          tables={tables || []}
          onClose={() => setCreating(false)}
          onCreated={(data) => {
            setCreating(false);
            notify(
              data.ref + " is created with draft v1 for " + data.title + ". It is not live: submit it for approval.",
              "success",
            );
            setOpenRef(data.ref);
          }}
        />
      )}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Priced plans</h2>
            <p className="subtitle">
              {tables ? tables.length + " rate tables" : "Loading rate tables…"}
            </p>
          </div>
        </div>
        {error && (
          <p className="rt-error" role="alert">
            {error}
          </p>
        )}
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Rate table</th>
                <th>Type</th>
                <th>Plan cover</th>
                <th>Live version</th>
                <th>Effective from</th>
                <th>Rows</th>
                <th>Life types</th>
                <th>From</th>
                <th>
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {(tables || []).map((t) => (
                <tr key={t.ref}>
                  <td>
                    <button className="rt-link" onClick={() => setOpenRef(t.ref)}>
                      <strong>{t.title}</strong>
                      <small>
                        {t.ref}
                        {t.unreleasedConfiguration ? " · plan not released yet (" + t.unreleasedConfiguration + ")" : ""}
                      </small>
                    </button>
                  </td>
                  <td>
                    <span className="rt-type">{t.productType || (t.unreleasedConfiguration ? "New product" : "—")}</span>
                  </td>
                  <td>
                    {pula(t.planCover)}
                    {t.coverUnit ? " / " + t.coverUnit : ""}
                  </td>
                  <td>
                    <span className={"rt-status " + (t.active && t.version ? "live" : t.version ? "off" : "draft")}>
                      {listStatus(t)}
                    </span>
                  </td>
                  <td className="muted">{t.validFrom}</td>
                  <td>{t.rows}</td>
                  <td className="rt-types-cell" title={t.lifeTypes.join(", ")}>
                    {t.lifeTypes.length > 2
                      ? t.lifeTypes.slice(0, 2).join(", ") + " +" + (t.lifeTypes.length - 2)
                      : t.lifeTypes.join(", ")}
                  </td>
                  <td>{t.fromPremium != null ? CURRENCY + " " + amount(t.fromPremium) + "/mo" : "—"}</td>
                  <td>
                    <button
                      className="icon-btn"
                      aria-label={"Open " + t.title}
                      onClick={() => setOpenRef(t.ref)}
                    >
                      <ChevronRight size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {tables && !tables.length && (
            <p className="rt-empty">
              No plan is priced from a rate table yet.{canCreate ? " Use New rate table to price a plan by age." : ""}
            </p>
          )}
        </div>
      </section>
      <RatingBasisPanel session={session} />
      <CalculationTester session={session} />
    </>
  );
}

// D02: the insurer's approved rating basis per product — the age basis its bands are read on and the multipliers for
// gender, tobacco use and occupation class — and the occupation list that gives the class. Read-only here.
const FACTOR_NAMES = { GENDER: "Gender", SMOKER: "Tobacco use", OCCUPATION_CLASS: "Occupation class" };
const AGE_BASIS_WORDS = {
  LAST_BIRTHDAY: "Age last birthday",
  NEAREST_BIRTHDAY: "Age nearest birthday",
  NEXT_BIRTHDAY: "Age next birthday",
};

function RatingBasisPanel({ session }) {
  const [bases, setBases] = useState(null);
  const [occupations, setOccupations] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => {
    request(session, "/rating/bases")
      .then(({ data }) => setBases(data || []))
      .catch((e) => setError(e.message));
    request(session, "/rating/occupations")
      .then(({ data }) => setOccupations(data || []))
      .catch(() => setOccupations([]));
  }, [session]);
  const live = (bases || []).filter((b) => b.inForce);
  const classes = [1, 2, 3, 4].map((c) => ({ c, names: occupations.filter((o) => o.occupationClass === c) }));
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Rating basis</h2>
          <p className="subtitle">
            The approved factors each product applies on top of its age-band rate. Bands are the standard life; the main
            insured's multipliers are applied to the band rate and the result is rounded to the thebe.
          </p>
        </div>
      </div>
      {error && (
        <p className="rt-error" role="alert">
          {error}
        </p>
      )}
      {bases && !live.length && <p className="rt-empty">No rating basis is approved: plans are priced by age last birthday only.</p>}
      <div className="rt-basis-grid">
        {live.map((b) => {
          const groups = Object.keys(FACTOR_NAMES)
            .map((f) => ({ f, rows: (b.factors || []).filter((x) => x.factor === f) }))
            .filter((g) => g.rows.length);
          return (
            <article className="rt-basis-card" key={b.product + b.versionLabel}>
              <header>
                <strong>{b.product}</strong>
                <span className="rt-status live">{b.versionLabel}</span>
              </header>
              <p className="muted">
                {AGE_BASIS_WORDS[b.ageBasis] || b.ageBasis} · from {day(b.effectiveFrom)}
                {b.approvedBy ? " · approved by " + b.approvedBy : ""}
              </p>
              {groups.length ? (
                <dl>
                  {groups.map((g) => (
                    <React.Fragment key={g.f}>
                      <dt>{FACTOR_NAMES[g.f]}</dt>
                      <dd>{g.rows.map((x) => x.label + " ×" + Number(x.multiplier).toFixed(2)).join(" · ")}</dd>
                    </React.Fragment>
                  ))}
                </dl>
              ) : (
                <p className="muted">Age only: no gender, tobacco or occupation factor.</p>
              )}
              {b.note && <small className="muted">{b.note}</small>}
            </article>
          );
        })}
      </div>
      {occupations.length > 0 && (
        <details className="rt-occupations">
          <summary>Occupation list ({occupations.length} occupations)</summary>
          <dl>
            {classes
              .filter((x) => x.names.length)
              .map((x) => (
                <React.Fragment key={x.c}>
                  <dt>Class {x.c}</dt>
                  <dd>{x.names.map((o) => o.occupation).join(", ")}</dd>
                </React.Fragment>
              ))}
          </dl>
        </details>
      )}
    </section>
  );
}

function RateTableDetail({ session, notify, profile, reference, onBack }) {
  const canRead = can(profile, "READ_RATE_TABLE");
  const canWrite = can(profile, "UPDATE_RATE_TABLE");
  const canPublish = can(profile, "PUBLISH_RATE_TABLE");
  const [table, setTable] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  // approve | reject | cancel | diff | import | scale
  const [dialog, setDialog] = useState(null);

  const show = (data) => {
    setTable(data);
    setDraft(toDraft(data.version));
  };
  const load = (version) =>
    request(session, "/admin/rate-tables/" + reference + (version ? "?version=" + version : ""))
      .then(({ data }) => {
        // No published version yet: open the newest one (a draft or one awaiting approval) instead of an empty grid.
        if (!version && !data.version && data.versions?.length) {
          return load(data.versions[0].versionNo);
        }
        show(data);
        setError("");
      })
      .catch((e) => setError(e.message));

  useEffect(() => {
    load();
  }, [reference]);

  const versions = table?.versions || [];
  const grid = table?.version;
  const shown = grid ? versions.find((v) => v.versionNo === grid.versionNo) : null;
  const live = versions.find((v) => v.current) || versions.find((v) => v.status === "PUBLISHED");
  const openDraft = versions.find((v) => EDITABLE.includes(v.status));
  const inFlight = versions.find((v) => IN_FLIGHT.includes(v.status));
  const lifeTypes = useMemo(
    () => (grid?.lifeTypes?.length ? grid.lifeTypes : (table?.rules || []).map((rule) => rule.lifeType)),
    [grid, table],
  );
  // What the editor saves against: the open draft if there is one, otherwise the live version (saving then cuts a new
  // draft from it). Nothing can be saved while a version awaits approval or its effective date.
  const baseVersion = openDraft?.versionNo ?? live?.versionNo ?? null;
  const editable =
    canWrite &&
    !inFlight &&
    (openDraft ? shown?.versionNo === openDraft.versionNo : !versions.length || shown?.versionNo === live?.versionNo);
  const editingDraft = editable && Boolean(openDraft);
  const nextNo = versions.reduce((max, v) => Math.max(max, v.versionNo), 0) + 1;
  const original = useMemo(() => toDraft(grid), [grid]);
  const problems = useMemo(() => (draft ? draftProblems(draft, lifeTypes) : {}), [draft, lifeTypes]);
  const dirty =
    draft && original
      ? JSON.stringify(draftRows(draft, lifeTypes)) !== JSON.stringify(draftRows(original, lifeTypes))
      : false;
  const problemCount = Object.values(problems).flat().length;
  const reopening = editingDraft && shown?.status === "REJECTED";
  const notLive = shown && shown.status !== "PUBLISHED";
  const buttons = versionButtons(shown, { can: (code) => can(profile, code), username: profile?.username });
  const hint = workflowHint(buttons);

  if (!table)
    return (
      <div className="rt-loading">
        {error ? (
          <p className="rt-error" role="alert">
            {error}
          </p>
        ) : (
          "Loading rate table…"
        )}
      </div>
    );

  const setCell = (key, type, value) =>
    setDraft((d) => ({
      ...d,
      bands: d.bands.map((band) =>
        band.key === key ? { ...band, premiums: { ...band.premiums, [type]: value } } : band,
      ),
    }));
  const setBand = (key, field, value) =>
    setDraft((d) => ({
      ...d,
      bands: d.bands.map((band) => (band.key === key ? { ...band, [field]: value } : band)),
    }));
  const addBand = () =>
    setDraft((d) => {
      const last = d.bands[d.bands.length - 1];
      const from = last ? Number(last.ageTo) + 1 : 18;
      return {
        ...d,
        bands: [
          ...d.bands,
          {
            key: bandKey(),
            ageFrom: String(from),
            ageTo: String(from + 4),
            premiums: Object.fromEntries(lifeTypes.map((type) => [type, ""])),
          },
        ],
      };
    });
  const removeBand = (key) =>
    setDraft((d) => ({ ...d, bands: d.bands.filter((band) => band.key !== key) }));

  /** A detail the server answered with after a write: show it and say whether it is a draft. */
  const savedAsDraft = (data, how) => {
    show(data);
    const v = data.versions.find((x) => x.versionNo === data.version?.versionNo);
    if (!v || v.status === "PUBLISHED") {
      notify("No rate changes to save. " + (v ? v.label + " stays live." : ""), "info");
    } else {
      notify(
        how + " " + v.label + " as a draft. It is not live: submit it for approval to change prices.",
        "success",
      );
    }
  };

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const { data } = await request(session, "/admin/rate-tables/" + reference + "/grid", {
        method: "PUT",
        body: { baseVersion, rows: draftRows(draft, lifeTypes) },
      });
      savedAsDraft(data, "Saved");
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  /** A workflow step on the shown version. Returns the error (for a dialog to show) or null. */
  const step = async (path, body, done) => {
    setBusy(path);
    setError("");
    try {
      const { data } = await request(
        session,
        "/admin/rate-tables/" + reference + "/versions/" + shown.versionNo + "/" + path,
        { method: "POST", body },
      );
      show(data);
      notify(typeof done === "function" ? done(data) : done, "success");
      return null;
    } catch (e) {
      return e;
    } finally {
      setBusy("");
    }
  };

  const submit = async () => {
    const failed = await step(
      "submit",
      undefined,
      shown.label + " is submitted for approval. A second person with publishing rights approves or rejects it.",
    );
    if (failed) setError(failed.message);
  };

  const exportCsv = async () => {
    setBusy("export");
    try {
      const blob = await fetchFile(
        session,
        "/admin/rate-tables/" + reference + "/export" + (grid ? "?version=" + grid.versionNo : ""),
      );
      download(blob, (grid ? grid.label : reference) + ".csv");
      notify("Exported " + (grid ? grid.label : reference) + " as CSV.", "success");
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy("");
    }
  };

  const changed = (key, type) => {
    const before = original?.bands.find((band) => band.key === key);
    const now = draft.bands.find((band) => band.key === key);
    if (!before) return true;
    return before.premiums[type] !== now.premiums[type];
  };

  const serverIssues = dirty ? [] : grid?.issues || [];
  const warnings = serverIssues.filter((text) => /^warning:/i.test(text));
  const gaps = serverIssues.filter((text) => !/^warning:/i.test(text));
  const inFlightNote = inFlight
    ? inFlight.label +
      " is " +
      (inFlight.status === "SCHEDULED" ? "scheduled" : "pending approval") +
      ". Approve, reject or cancel it before starting another change."
    : "";
  const blockedChange = inFlightNote || (dirty ? "Save or discard your grid changes first." : "");

  return (
    <>
      <div className="page-heading">
        <div>
          <button className="rt-back" onClick={onBack}>
            <ArrowLeft size={15} /> All rate tables
          </button>
          <h1>{table.title}</h1>
          {table.unreleasedConfiguration ? (
            <p className="subtitle">
              {table.ref} · {table.plan} plan, not released yet: {table.unreleasedConfiguration} releases it with cover{" "}
              {pula(table.planCover)}. Once approved, name {table.ref} as its rate table; the release puts the plan on
              sale priced from it.
            </p>
          ) : (
            <p className="subtitle">
              {table.ref} · {table.productType || "Product"} · {table.plan} plan cover{" "}
              {pula(table.planCover)}
              {table.coverUnit ? " / " + table.coverUnit : ""} · flat premium without this table {CURRENCY}{" "}
              {table.flatPremium}/mo
            </p>
          )}
        </div>
        <div className="heading-actions">
          {canRead && (
            <Button variant="secondary" icon={Download} busy={busy === "export"} disabled={!grid} onClick={exportCsv}>
              Export CSV
            </Button>
          )}
          {canWrite && (
            <Button
              variant="secondary"
              icon={Upload}
              disabled={Boolean(blockedChange)}
              title={blockedChange || "Upload a CSV; you see the changes before anything is saved"}
              onClick={() => setDialog("import")}
            >
              Import CSV
            </Button>
          )}
          {canWrite && (
            <Button
              variant="secondary"
              icon={Percent}
              disabled={Boolean(blockedChange) || !versions.length}
              title={blockedChange || "Raise or lower every premium by a factor, as a draft"}
              onClick={() => setDialog("scale")}
            >
              Scale rates
            </Button>
          )}
          {editable && (
            <>
              <Button
                variant="secondary"
                icon={RotateCcw}
                disabled={!dirty || saving}
                onClick={() => setDraft(toDraft(grid))}
              >
                Discard changes
              </Button>
              <Button
                icon={Save}
                busy={saving}
                disabled={!(dirty || reopening) || problemCount > 0}
                onClick={save}
              >
                {editingDraft ? (reopening ? "Save and reopen draft" : "Save draft") : "Save as draft v" + nextNo}
              </Button>
            </>
          )}
        </div>
      </div>

      <VersionBanner
        shown={shown}
        live={live}
        openDraft={openDraft}
        inFlight={inFlight}
        editable={editable}
        flatPremium={table.flatPremium}
        unreleased={table.unreleasedConfiguration}
        onOpen={(v) => load(v.current ? undefined : v.versionNo)}
      />

      {shown && (
        <div className="rt-workflow">
          {/* NS-11: each button is the server's answer for this user; a blocked one says why. */}
          {buttons.submit && (
            <Button
              icon={Send}
              busy={busy === "submit"}
              disabled={dirty || Boolean(busy) || !buttons.submit.enabled}
              title={dirty ? "Save your changes before submitting" : buttons.submit.reason || undefined}
              onClick={submit}
            >
              Submit for approval
            </Button>
          )}
          {buttons.recordNotice?.enabled && (
            <Button variant="secondary" icon={Mail} disabled={Boolean(busy)} onClick={() => setDialog("notice")}>
              Record written notice…
            </Button>
          )}
          {buttons.requestNoticeException?.enabled && (
            <Button
              variant="secondary"
              icon={ShieldAlert}
              disabled={Boolean(busy)}
              onClick={() => setDialog("requestException")}
            >
              Request notice exception…
            </Button>
          )}
          {buttons.decideNoticeException && (
            <Button
              variant="secondary"
              icon={ShieldCheck}
              disabled={Boolean(busy) || !buttons.decideNoticeException.enabled}
              title={buttons.decideNoticeException.reason || undefined}
              onClick={() => setDialog("decideException")}
            >
              Decide notice exception…
            </Button>
          )}
          {buttons.approve && (
            <Button
              icon={Check}
              disabled={Boolean(busy) || !buttons.approve.enabled}
              title={buttons.approve.reason || undefined}
              onClick={() => setDialog("approve")}
            >
              Approve…
            </Button>
          )}
          {buttons.reject?.enabled && (
            <Button variant="secondary" icon={X} disabled={Boolean(busy)} onClick={() => setDialog("reject")}>
              Reject…
            </Button>
          )}
          {buttons.cancel?.enabled && (
            <Button variant="secondary" icon={Ban} disabled={Boolean(busy)} onClick={() => setDialog("cancel")}>
              Cancel scheduled version…
            </Button>
          )}
          {live && shown.versionNo !== live.versionNo && canRead && (
            <Button variant="secondary" icon={GitCompare} onClick={() => setDialog("diff")}>
              Compare with live ({live.label})
            </Button>
          )}
          {hint && <span className="rt-workflow-note">{hint}</span>}
          {!hint && shown.status === "PENDING_APPROVAL" && !buttons.approve && (
            <span className="rt-workflow-note">
              Waiting for someone with publishing rights to approve or reject it.
            </span>
          )}
        </div>
      )}

      {shown?.reRate && <NoticePanel version={shown} />}

      <div className="rt-layout">
        <div className="rt-main">
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>
                  Rates · {grid ? grid.label : editable ? "new draft" : "no version"} <StatusPill version={shown} />
                  {grid && !editable && <span className="rt-readonly">read only</span>}
                </h2>
                <p className="subtitle">
                  Monthly premium per life, by age last birthday. Bands are inclusive at both ends.
                  {editable && !editingDraft && live && " Editing here starts a new draft; the live rates do not change."}
                </p>
              </div>
            </div>
            <div className="rt-rules">
              {table.rules.map((rule) => (
                <span key={rule.lifeType} className="rt-rule">
                  <strong>{rule.lifeType}</strong> ages {rule.minAge ?? 0}–{rule.maxAge ?? "any"} · up to{" "}
                  {rule.maxCount}
                </span>
              ))}
            </div>
            {error && (
              <p className="rt-error" role="alert">
                {error}
              </p>
            )}
            <div className="table-wrap">
              <table className="data-table rt-grid">
                <thead>
                  <tr>
                    <th>Age band</th>
                    {lifeTypes.map((type) => (
                      <th key={type}>{type}</th>
                    ))}
                    <th>
                      <span className="sr-only">Problems</span>
                    </th>
                  </tr>
                  <tr className="rt-cover-row">
                    <td>Cover ({CURRENCY})</td>
                    {lifeTypes.map((type) => (
                      <td key={type}>
                        {editable ? (
                          <input
                            aria-label={type + " cover amount"}
                            inputMode="decimal"
                            value={draft.cover[type] ?? ""}
                            onChange={(e) =>
                              setDraft((d) => ({ ...d, cover: { ...d.cover, [type]: e.target.value } }))
                            }
                          />
                        ) : grid?.cover[type] != null ? (
                          Number(grid.cover[type]).toLocaleString("en-GB")
                        ) : (
                          "—"
                        )}
                      </td>
                    ))}
                    <td>
                      {problems.cover && (
                        <span className="rt-warn" title={problems.cover.join("\n")}>
                          <TriangleAlert size={15} />
                        </span>
                      )}
                    </td>
                  </tr>
                </thead>
                <tbody>
                  {draft.bands.map((band) => (
                    <tr key={band.key} className={problems[band.key] ? "rt-bad" : ""}>
                      <td className="rt-band">
                        {editable ? (
                          <>
                            <input
                              aria-label="Age from"
                              inputMode="numeric"
                              value={band.ageFrom}
                              onChange={(e) => setBand(band.key, "ageFrom", e.target.value)}
                            />
                            <span>–</span>
                            <input
                              aria-label="Age to"
                              inputMode="numeric"
                              value={band.ageTo}
                              onChange={(e) => setBand(band.key, "ageTo", e.target.value)}
                            />
                          </>
                        ) : (
                          `${band.ageFrom} – ${band.ageTo}`
                        )}
                      </td>
                      {lifeTypes.map((type) => (
                        <td
                          key={type}
                          className={editable && changed(band.key, type) ? "rt-dirty" : ""}
                        >
                          {editable ? (
                            <input
                              aria-label={`${type} premium, ages ${band.ageFrom} to ${band.ageTo}`}
                              inputMode="decimal"
                              placeholder="—"
                              value={band.premiums[type] ?? ""}
                              onChange={(e) => setCell(band.key, type, e.target.value)}
                            />
                          ) : (
                            amount(band.premiums[type])
                          )}
                        </td>
                      ))}
                      <td className="rt-row-end">
                        {problems[band.key] && (
                          <span className="rt-warn" title={problems[band.key].join("\n")}>
                            <TriangleAlert size={15} />
                          </span>
                        )}
                        {editable && (
                          <button
                            className="icon-btn"
                            aria-label={`Remove band ${band.ageFrom} to ${band.ageTo}`}
                            onClick={() => removeBand(band.key)}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!draft.bands.length && (
              <p className="rt-empty">
                {editable ? "No rates yet. Add an age band to start the first draft." : "This version has no rates."}
              </p>
            )}
            {editable && (
              <button className="rt-add" onClick={addBand}>
                <Plus size={15} /> Add age band
              </button>
            )}
            {problemCount > 0 && (
              <ul className="rt-issues" aria-live="polite">
                {Object.values(problems)
                  .flat()
                  .map((text, i) => (
                    <li key={i}>
                      <TriangleAlert size={14} /> {text}
                    </li>
                  ))}
              </ul>
            )}
            {gaps.length > 0 && (
              <div className="rt-issues rt-issue-block">
                <strong>
                  {gaps.length === 1 ? "1 gap" : gaps.length + " gaps"} · this version cannot be published until every
                  allowed age is priced
                </strong>
                <ul>
                  {gaps.map((text) => (
                    <li key={text}>
                      <TriangleAlert size={14} /> {text}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {warnings.length > 0 && (
              <div className="rt-issues rt-warnings rt-issue-block">
                <strong>
                  {warnings.length === 1 ? "1 warning" : warnings.length + " warnings"} · worth a look, but they do not
                  block publishing
                </strong>
                <ul>
                  {warnings.map((text) => (
                    <li key={text}>
                      <Info size={14} /> {text.replace(/^warning:\s*/i, "")}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {shown && ["DRAFT", "REJECTED", "PENDING_APPROVAL", "SCHEDULED"].includes(shown.status) && canRead && (
            <ImpactPanel session={session} reference={reference} version={shown} dirty={dirty} />
          )}
        </div>

        <aside className="panel rt-history">
          <div className="panel-header">
            <div>
              <h2>
                <History size={16} /> Versions
              </h2>
              <p className="subtitle">
                Drafted, submitted, approved, then published. Only the published version prices cover.
              </p>
            </div>
          </div>
          <ol>
            {versions.map((v) => (
              <li key={v.versionNo} className={v.versionNo === grid?.versionNo ? "is-shown" : ""}>
                <button onClick={() => load(v.current ? undefined : v.versionNo)} aria-label={"Show " + v.label}>
                  <span className="rt-history-top">
                    <strong>{v.label}</strong>
                    <StatusPill version={v} />
                  </span>
                  <VersionTrail version={v} />
                  {v.rejectionReason && (
                    <span className="rt-reason">
                      {isCancelled(v) ? "" : "Rejected: "}
                      {v.rejectionReason}
                    </span>
                  )}
                  {v.overrideReason && <span className="rt-reason override">{v.overrideReason}</span>}
                  {v.changeSummary && <span className="rt-summary">{v.changeSummary}</span>}
                </button>
              </li>
            ))}
          </ol>
          {!versions.length && <p className="rt-empty">No versions yet.</p>}
        </aside>
      </div>

      {dialog === "notice" && shown && (
        <NoticeDialog
          version={shown}
          busy={busy === "notice"}
          onClose={() => setDialog(null)}
          onRecord={async (body) => {
            const failed = await step("notice", body, (data) => {
              const v = data.versions.find((x) => x.versionNo === shown.versionNo);
              return (
                "Notice " + (v?.notice?.evidenceRef || "") + " is recorded for " + shown.label +
                (v?.earliestEffectiveFrom ? ". It can take effect from " + day(v.earliestEffectiveFrom) + "." : ".")
              );
            });
            if (!failed) setDialog(null);
            return failed;
          }}
        />
      )}
      {dialog === "requestException" && shown && (
        <ReasonDialog
          title={"Request a notice exception for " + shown.label + "?"}
          description="Compliance decides it. Until it is approved, the version can only take effect after the full notice period."
          label="Why can the full notice period not be given?"
          confirmLabel="Request exception"
          busy={busy === "notice-exception"}
          onClose={() => setDialog(null)}
          onConfirm={async (reason) => {
            const failed = await step(
              "notice-exception",
              { reason },
              "The notice exception for " + shown.label + " is requested. Compliance decides it.",
            );
            if (!failed) setDialog(null);
            return failed;
          }}
        />
      )}
      {dialog === "decideException" && shown?.noticeException && (
        <DecideExceptionDialog
          version={shown}
          busy={busy === "notice-exception/decision"}
          onClose={() => setDialog(null)}
          onDecide={async (approve, note) => {
            const failed = await step(
              "notice-exception/decision",
              { approve, note },
              "The notice exception for " + shown.label + " is " + (approve ? "approved" : "rejected") + ".",
            );
            if (!failed) setDialog(null);
            return failed;
          }}
        />
      )}
      {dialog === "approve" && shown && (
        <ApproveDialog
          version={shown}
          live={live}
          profile={profile}
          busy={busy === "approve"}
          onClose={() => setDialog(null)}
          onApprove={async (body) => {
            const failed = await step("approve", body, (data) => {
              const v = data.versions.find((x) => x.versionNo === shown.versionNo);
              return v?.status === "PUBLISHED"
                ? data.unreleasedConfiguration
                  ? shown.label + " is published. It prices the plan once " + data.unreleasedConfiguration + " releases it."
                  : shown.label + " is published. It prices new quotes and policies from today."
                : shown.label + " is approved and scheduled to take effect on " + day(v?.effectiveFrom) + ".";
            });
            if (!failed) setDialog(null);
            return failed;
          }}
        />
      )}
      {(dialog === "reject" || dialog === "cancel") && shown && (
        <ReasonDialog
          title={(dialog === "reject" ? "Reject " : "Cancel ") + shown.label + "?"}
          description={
            dialog === "reject"
              ? "It goes back to its author as an editable draft, with your reason."
              : "It will not take effect on " + day(shown.effectiveFrom) + ". The live rates stay as they are."
          }
          label={dialog === "reject" ? "Why is it rejected?" : "Why is it cancelled?"}
          confirmLabel={dialog === "reject" ? "Reject version" : "Cancel scheduled version"}
          busy={busy === dialog}
          onClose={() => setDialog(null)}
          onConfirm={async (reason) => {
            const failed = await step(
              dialog,
              { reason },
              dialog === "reject"
                ? shown.label + " is rejected and back with its author."
                : shown.label + " is cancelled; it will not take effect.",
            );
            if (!failed) setDialog(null);
            return failed;
          }}
        />
      )}
      {dialog === "diff" && shown && live && (
        <DiffDialog session={session} reference={reference} from={live} to={shown} onClose={() => setDialog(null)} />
      )}
      {dialog === "import" && (
        <ImportDialog
          session={session}
          reference={reference}
          live={live}
          onClose={() => setDialog(null)}
          onImported={(data) => {
            setDialog(null);
            savedAsDraft(data, "Imported");
          }}
        />
      )}
      {dialog === "scale" && (
        <ScaleDialog
          session={session}
          reference={reference}
          lifeTypes={lifeTypes}
          base={openDraft || live}
          onClose={() => setDialog(null)}
          onScaled={(data) => {
            setDialog(null);
            savedAsDraft(data, "Scaled rates saved in");
          }}
        />
      )}
    </>
  );
}

/** What the shown version is, and that only the published one is the live price. */
function VersionBanner({ shown, live, openDraft, inFlight, editable, flatPremium, unreleased, onOpen }) {
  // SCRUM-48: a table for a plan not on sale yet prices nothing until its configuration's release.
  const pricedBy = unreleased
    ? "The plan is not on sale yet: " + unreleased + " releases it, priced from this table's published version."
    : live
      ? "Quotes and policies are priced from " + live.label + " (live)."
      : "No version is published yet, so this plan is priced at its flat premium (" + CURRENCY + " " + flatPremium + "/mo).";
  let tone = "info";
  let title = "";
  let body = "";
  if (!shown) {
    title = editable ? "Start the first draft" : "No version to show";
    body = pricedBy;
  } else if (shown.status === "PUBLISHED") {
    tone = "live";
    title = shown.label + " is the live price";
    body =
      "Live since " +
      day(shown.validFrom) +
      (shown.approvedBy ? ", approved by " + shown.approvedBy : "") +
      "." +
      (unreleased ? " " + pricedBy : "") +
      (editable ? " Editing starts a draft; the live price changes only when a draft is approved and published." : "");
  } else if (shown.status === "DRAFT") {
    tone = "draft";
    title = "Draft · not the live price";
    body =
      pricedBy +
      " This draft changes nothing until it is submitted, approved by a second person and published.";
  } else if (shown.status === "REJECTED") {
    tone = "rejected";
    title = isCancelled(shown) ? "Cancelled · not the live price" : "Rejected · back with its author";
    body =
      (shown.rejectionReason ? shown.rejectionReason.replace(/\.?$/, ". ") : "") +
      (editable ? "Edit and save it to reopen it as a draft, then submit it again. " : "") +
      pricedBy;
  } else if (shown.status === "PENDING_APPROVAL") {
    tone = "pending";
    title = "Pending approval · not the live price";
    body = "Submitted" + (shown.submittedBy ? " by " + shown.submittedBy : "") + ". " + pricedBy;
  } else if (shown.status === "SCHEDULED") {
    tone = "scheduled";
    title = "Scheduled for " + day(shown.effectiveFrom) + " · not live yet";
    body =
      "Approved" +
      (shown.approvedBy ? " by " + shown.approvedBy : "") +
      ". It becomes the live price on " +
      day(shown.effectiveFrom) +
      ". Until then: " +
      pricedBy.charAt(0).toLowerCase() +
      pricedBy.slice(1);
  } else if (shown.status === "SUPERSEDED") {
    tone = "off";
    title = "Superseded · history only";
    body = "Was live " + day(shown.validFrom) + (shown.validTo ? " to " + day(shown.validTo) : "") + ". " + pricedBy;
  }
  // Point to work in progress when looking at another version.
  const elsewhere = [openDraft, inFlight].filter((v) => v && v.versionNo !== shown?.versionNo);
  return (
    <div className={"rt-banner " + tone} role="status">
      {tone === "scheduled" ? <CalendarClock size={18} aria-hidden="true" /> : <Info size={18} aria-hidden="true" />}
      <div>
        <strong>{title}</strong>
        <p>{body}</p>
      </div>
      {elsewhere.length > 0 && (
        <div className="rt-banner-actions">
          {elsewhere.map((v) => (
            <button key={v.versionNo} type="button" className="btn secondary" onClick={() => onOpen(v)}>
              Open {v.label} ({(STATUS[v.status] || [v.status])[0].toLowerCase()})
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Who did what to a version, and when. */
function VersionTrail({ version: v }) {
  const lines = [];
  if (v.createdBy) lines.push((v.status === "DRAFT" ? "Drafted by " : "Author ") + v.createdBy);
  if (v.submittedBy) lines.push("Submitted by " + v.submittedBy);
  if (v.approvedBy) lines.push("Approved by " + v.approvedBy);
  if (v.effectiveFrom && ["SCHEDULED", "PUBLISHED", "SUPERSEDED"].includes(v.status))
    lines.push("Effective " + day(v.effectiveFrom));
  if (["PUBLISHED", "SUPERSEDED"].includes(v.status) && v.validFrom)
    lines.push(day(v.validFrom) + (v.validTo ? " → " + day(v.validTo) : " → open"));
  lines.push(v.rows + " rows" + (v.source ? " · " + v.source.toLowerCase() : ""));
  if (v.updatedAt) lines.push("Updated " + when(v.updatedAt));
  return (
    <small className="rt-trail">
      {lines.map((line, i) => (
        <span key={i}>{line}</span>
      ))}
    </small>
  );
}

/** E-20: every in-force policy on the plan re-priced against this version, compared with what it pays now. */
function ImpactPanel({ session, reference, version, dirty }) {
  const [impact, setImpact] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const run = () => {
    setLoading(true);
    setError("");
    request(session, "/admin/rate-tables/" + reference + "/versions/" + version.versionNo + "/impact")
      .then(({ data }) => setImpact(data))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    setImpact(null);
    run();
  }, [reference, version.versionNo, version.updatedAt]);
  const movement = Number(impact?.movementAmount || 0);
  return (
    <section className="panel rt-impact">
      <div className="panel-header">
        <div>
          <h2>Impact on the in-force book</h2>
          <p className="subtitle">
            Every active and no-cover policy on this plan priced with {version.label}, against what it pays today.
            {dirty ? " Based on the saved version; save to include your edits." : ""}
          </p>
        </div>
        <Button variant="secondary" icon={RefreshCw} busy={loading} onClick={run}>
          Recalculate
        </Button>
      </div>
      {error && (
        <p className="rt-error" role="alert">
          {error}
        </p>
      )}
      {!impact && loading && <p className="rt-empty">Pricing the in-force book…</p>}
      {impact && (
        <>
          <div className="rt-impact-grid">
            <div>
              <small>Policies affected</small>
              <strong>{impact.policiesAffected}</strong>
            </div>
            <div>
              <small>Monthly income today</small>
              <strong>{pula2(impact.currentMonthlyIncome)}</strong>
            </div>
            <div>
              <small>Monthly income with {impact.version}</small>
              <strong>{pula2(impact.projectedMonthlyIncome)}</strong>
            </div>
            <div className={movement > 0 ? "up" : movement < 0 ? "down" : ""}>
              <small>Movement</small>
              <strong>
                {(movement > 0 ? "+" : "") + pula2(impact.movementAmount)} ({pct(impact.movementPct)})
              </strong>
            </div>
            <div className={impact.policiesIncreasingOver10Pct ? "warn" : ""}>
              <small>Rising by more than 10%</small>
              <strong>{impact.policiesIncreasingOver10Pct}</strong>
            </div>
            <div className={impact.policiesBecomingUnrateable?.length ? "bad" : ""}>
              <small>Could not be priced</small>
              <strong>{impact.policiesBecomingUnrateable?.length || 0}</strong>
            </div>
          </div>
          {impact.policiesBecomingUnrateable?.length > 0 && (
            <div className="rt-issues rt-issue-block">
              <strong>Policies this version could not price (they would keep their current premium)</strong>
              <ul>
                {impact.policiesBecomingUnrateable.map((line) => (
                  <li key={line}>
                    <TriangleAlert size={14} /> {line}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="rt-asof">As of {when(impact.asOf)}</p>
        </>
      )}
    </section>
  );
}

/**
 * PENDING_APPROVAL → SCHEDULED (future date) or PUBLISHED (today). NS-10: there is no notice date to type here; a
 * re-rate relies on the notice recorded on the version, so the earliest date is the server's. An override reason is
 * only for an author holding the break-glass permission.
 */
function ApproveDialog({ version, live, profile, busy, onClose, onApprove }) {
  const earliest = earliestEffective(version, today());
  const [effectiveFrom, setEffectiveFrom] = useState(earliest || today());
  const [overrideReason, setOverrideReason] = useState("");
  const [error, setError] = useState(null);
  const username = String(profile?.username || "").toLowerCase();
  const ownVersion =
    Boolean(username) &&
    [version.createdBy, version.submittedBy].some((who) => String(who || "").toLowerCase() === username);
  const breakGlass = ownVersion && can(profile, "PUBLISH_OWN_RATE_TABLE");
  const problem = effectiveError(effectiveFrom, version, today());
  const approve = async () => {
    setError(null);
    const failed = await onApprove(approveBody({ effectiveFrom, overrideReason, breakGlass }));
    if (failed) setError(failed);
  };
  const scheduled = effectiveFrom && effectiveFrom > today();
  return (
    <Dialog
      title={"Approve " + version.label}
      eyebrow="RATE APPROVAL"
      description={
        scheduled
          ? "It will be scheduled and becomes the live price on " + day(effectiveFrom) + "."
          : "Effective today: it is published straight away and prices new quotes and policies."
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            icon={Check}
            busy={busy}
            disabled={Boolean(problem) || (breakGlass && !overrideReason.trim())}
            onClick={approve}
          >
            {scheduled ? "Approve and schedule" : "Approve and publish"}
          </Button>
        </>
      }
    >
      <div className="rt-dialog-grid">
        <Field
          label="Effective from"
          hint={
            version.reRate
              ? earliest
                ? "A re-rate takes effect no earlier than " + day(earliest) + " (" + (version.noticeDays ?? 90) +
                  " days after the recorded notice" + (version.noticeException?.status === "APPROVED" ? ", or now with the approved exception" : "") + ")."
                : "Record the written notice first; the date then follows from it."
              : "Today publishes now; a later date schedules it."
          }
        >
          <input
            className="input"
            type="date"
            min={earliest || today()}
            value={effectiveFrom}
            onChange={(e) => setEffectiveFrom(e.target.value)}
          />
        </Field>
        {version.reRate && (
          <Field label="Written notice" hint="Recorded on the version with its evidence. It cannot be changed here.">
            <p className="rt-notice-line">
              {version.notice
                ? version.notice.evidenceRef + " · " + version.notice.channel.toLowerCase() + " · issued " + day(version.notice.issuedOn)
                : "No notice recorded"}
            </p>
          </Field>
        )}
        {breakGlass && (
          <Field
            label="Break-glass reason"
            full
            hint="You authored or submitted this version. Your break-glass permission lets you publish it with a reason, which is recorded on the version."
          >
            <textarea
              className="textarea"
              rows={3}
              maxLength={450}
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
            />
          </Field>
        )}
      </div>
      {!live && <p className="rt-note">This is the table's first version: no notice is needed.</p>}
      {problem && !error && (
        <p className="rt-note">
          <TriangleAlert size={14} aria-hidden="true" /> {problem}
        </p>
      )}
      {error && (
        <p className="rt-error rt-dialog-error" role="alert">
          {error.message}
        </p>
      )}
    </Dialog>
  );
}

/** NS-10: the notice a re-rate rests on, and any exception, as the server recorded them. */
function NoticePanel({ version: v }) {
  const exception = v.noticeException;
  return (
    <section className="panel rt-notice" aria-label="Written notice">
      <div>
        <strong>
          <Mail size={15} aria-hidden="true" /> Written notice to policyholders
        </strong>
        {v.notice ? (
          <p>
            {v.notice.evidenceRef} · {v.notice.channel.toLowerCase()} · issued {day(v.notice.issuedOn)} · recorded by{" "}
            {v.notice.recordedBy} {when(v.notice.recordedAt)}
          </p>
        ) : (
          <p>
            Not recorded yet. A re-rate needs {v.noticeDays ?? 90} days' written notice, counted from the notice's issue
            date, which cannot be earlier than the day these rates were written ({day(v.contentAt)}).
          </p>
        )}
        {v.earliestEffectiveFrom && ["DRAFT", "REJECTED", "PENDING_APPROVAL"].includes(v.status) && (
          <p className="muted">Earliest effective date: {day(v.earliestEffectiveFrom)}.</p>
        )}
      </div>
      {exception && (
        <div className={"rt-exception " + exception.status.toLowerCase()}>
          <strong>
            <ShieldAlert size={15} aria-hidden="true" /> Notice exception #{exception.id} ·{" "}
            {exception.status.toLowerCase()}
          </strong>
          <p>
            Requested by {exception.requestedBy}: {exception.reason}
          </p>
          {exception.decidedBy && (
            <p>
              Decided by {exception.decidedBy}
              {exception.decisionNote ? ": " + exception.decisionNote : ""}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** NS-10: records the notice sent, with its evidence reference. The server stamps who recorded it and when. */
function NoticeDialog({ version, busy, onClose, onRecord }) {
  const [form, setForm] = useState({ evidenceRef: "", channel: "LETTER", issuedOn: today() });
  const [error, setError] = useState(null);
  const problem = noticeError(form, version, today());
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  return (
    <Dialog
      title={"Record written notice for " + version.label}
      eyebrow="RE-RATE NOTICE"
      description="The notice applies to these exact rates. It cannot be changed afterwards; if the rates change, record a new notice."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            icon={Mail}
            busy={busy}
            disabled={Boolean(problem)}
            onClick={async () => {
              setError(null);
              const failed = await onRecord({ ...form, evidenceRef: form.evidenceRef.trim() });
              if (failed) setError(failed);
            }}
          >
            Record notice
          </Button>
        </>
      }
    >
      <div className="rt-dialog-grid">
        <Field label="Evidence reference" hint="The letter, mailing batch or message reference of the notice sent.">
          <input className="input" maxLength={60} value={form.evidenceRef} onChange={set("evidenceRef")} />
        </Field>
        <Field label="Sent by">
          <select className="input" value={form.channel} onChange={set("channel")}>
            {NOTICE_CHANNELS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Issued on" hint={"Not before " + day(version.contentAt) + " (when these rates were written), not after today."}>
          <input
            className="input"
            type="date"
            min={String(version.contentAt || "").slice(0, 10) || undefined}
            max={today()}
            value={form.issuedOn}
            onChange={set("issuedOn")}
          />
        </Field>
      </div>
      {problem && form.evidenceRef && (
        <p className="rt-note">
          <TriangleAlert size={14} aria-hidden="true" /> {problem}
        </p>
      )}
      {error && (
        <p className="rt-error rt-dialog-error" role="alert">
          {error.message}
        </p>
      )}
    </Dialog>
  );
}

/** NS-10: Compliance approves or rejects someone else's notice exception, with a note. */
function DecideExceptionDialog({ version, busy, onClose, onDecide }) {
  const exception = version.noticeException;
  const [note, setNote] = useState("");
  const [error, setError] = useState(null);
  const decide = async (approve) => {
    setError(null);
    const failed = await onDecide(approve, note.trim());
    if (failed) setError(failed);
  };
  return (
    <Dialog
      title={"Notice exception #" + exception.id + " for " + version.label}
      eyebrow="COMPLIANCE DECISION"
      description={"Requested by " + exception.requestedBy + ": " + exception.reason}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Back
          </Button>
          <Button variant="danger" busy={busy} disabled={!note.trim()} onClick={() => decide(false)}>
            Reject exception
          </Button>
          <Button icon={ShieldCheck} busy={busy} disabled={!note.trim()} onClick={() => decide(true)}>
            Approve exception
          </Button>
        </>
      }
    >
      <Field label="Reason for your decision" full hint="Recorded on the exception and in the audit trail.">
        <textarea className="textarea" rows={3} maxLength={450} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {error && (
        <p className="rt-error rt-dialog-error" role="alert">
          {error.message}
        </p>
      )}
    </Dialog>
  );
}

/**
 * NS-09: a new rate table for a plan that has none, created with draft v1 (nothing is live until it is approved).
 * The rates come as age bands by life type (the plan's lives) or as the canonical CSV.
 */
function CreateTableDialog({ session, tables, onClose, onCreated }) {
  const [products, setProducts] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [configs, setConfigs] = useState([]);
  const [form, setForm] = useState({
    key: "",
    product: "",
    plan: "",
    configuration: "",
    coverBasis: "",
    mode: "grid",
    csv: "",
    lifeTypes: [],
    cover: {},
    bands: [{ key: bandKey(), ageFrom: "18", ageTo: "39", premiums: {} }],
  });
  useEffect(() => {
    request(session, "/portfolio/products")
      .then(({ data }) => setProducts(data || []))
      .catch((e) => setError(e.message));
    // SCRUM-48: plans of configurations not released yet may be rate-priced before their release. Someone who cannot
    // read configurations still sees the plans on sale.
    request(session, "/portfolio/product-configs")
      .then(({ data }) => setConfigs(data || []))
      .catch(() => setConfigs([]));
  }, []);
  const main = "Main Insured";
  const plans = useMemo(() => creatablePlans(products, tables, configs, main), [products, tables, configs]);
  const choice = plans.find((p) => p.key === form.key);
  const problems = createProblems(form, main);
  const choose = (value) => {
    const picked = plans.find((p) => p.key === value);
    const [product, plan] = picked ? [picked.product, picked.plan] : [];
    setForm((f) => ({
      ...f,
      key: picked ? picked.key : "",
      configuration: picked?.configuration || "",
      product: product || "",
      plan: plan || "",
      coverBasis: picked ? String(picked.cover) : "",
      lifeTypes: picked?.lives?.length ? picked.lives : [main],
      cover: {},
    }));
  };
  const setBand = (key, field, value) =>
    setForm((f) => ({ ...f, bands: f.bands.map((b) => (b.key === key ? { ...b, [field]: value } : b)) }));
  const setPremium = (key, type, value) =>
    setForm((f) => ({
      ...f,
      bands: f.bands.map((b) => (b.key === key ? { ...b, premiums: { ...b.premiums, [type]: value } } : b)),
    }));
  const addBand = () =>
    setForm((f) => {
      const last = f.bands[f.bands.length - 1];
      const from = last && last.ageTo !== "" ? Number(last.ageTo) + 1 : 18;
      return { ...f, bands: [...f.bands, { key: bandKey(), ageFrom: String(from), ageTo: String(from + 4), premiums: {} }] };
    });
  const create = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await request(session, "/admin/rate-tables", {
        method: "POST",
        body: createPayload(form, CURRENCY, main),
      });
      onCreated(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="New rate table"
      eyebrow="RATE TABLES"
      description="For a plan without one. It is created with draft v1; nothing is live until a second person approves it."
      size="lg"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={Save} busy={busy} disabled={problems.length > 0} onClick={create}>
            Create with draft v1
          </Button>
        </>
      }
    >
      <div className="rt-dialog-grid">
        <Field
          label="Product and plan"
          hint={
            products && !plans.length
              ? "Every plan already has a rate table."
              : choice?.configuration
                ? "Not on sale yet: " +
                  choice.configuration +
                  " releases it. Its rates price the main insured, ages " +
                  choice.ages.join("–") +
                  "; the release puts the plan on sale with this table."
                : undefined
          }
        >
          <select className="input" value={form.key} onChange={(e) => choose(e.target.value)}>
            <option value="">{products ? "Choose a plan…" : "Loading plans…"}</option>
            {plans.map((p) => (
              <option key={p.key} value={p.key}>
                {creatablePlanLabel(p)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Currency" hint="The installation's currency.">
          <input className="input" value={CURRENCY} readOnly />
        </Field>
        <Field
          label="Cover basis (main insured)"
          hint={
            choice
              ? choice.configuration
                ? choice.configuration + " offers cover of " + pula(choice.cover) + "."
                : "The plan sells " + pula(choice.cover) + " today."
              : undefined
          }
        >
          <input
            className="input"
            inputMode="decimal"
            value={form.coverBasis}
            onChange={(e) => setForm((f) => ({ ...f, coverBasis: e.target.value }))}
          />
        </Field>
        <Field label="Rates from">
          <select className="input" value={form.mode} onChange={(e) => setForm((f) => ({ ...f, mode: e.target.value }))}>
            <option value="grid">Age bands entered here</option>
            <option value="csv">A rate file (CSV import)</option>
          </select>
        </Field>
      </div>
      {form.mode === "csv" ? (
        <Field
          label="Rate file"
          full
          hint="product_code,plan,life_type,age_from,age_to,cover_amount,monthly_premium. Every row must name this product and plan."
        >
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) {
                const text = await file.text();
                setForm((f) => ({ ...f, csv: text }));
              }
            }}
          />
          <textarea
            className="textarea"
            rows={6}
            value={form.csv}
            onChange={(e) => setForm((f) => ({ ...f, csv: e.target.value }))}
          />
        </Field>
      ) : (
        form.product && (
          <div className="table-wrap">
            <table className="data-table rt-create-grid">
              <thead>
                <tr>
                  <th>Age from</th>
                  <th>Age to</th>
                  {form.lifeTypes.map((type) => (
                    <th key={type}>{type} / mo</th>
                  ))}
                  <th>
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
                <tr>
                  <th colSpan={2} className="muted">
                    Cover
                  </th>
                  {form.lifeTypes.map((type) => (
                    <th key={type}>
                      {type === main ? (
                        <span className="muted">{form.coverBasis || "—"}</span>
                      ) : (
                        <input
                          className="input"
                          aria-label={type + " cover"}
                          inputMode="decimal"
                          value={form.cover[type] || ""}
                          onChange={(e) => setForm((f) => ({ ...f, cover: { ...f.cover, [type]: e.target.value } }))}
                        />
                      )}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {form.bands.map((band) => (
                  <tr key={band.key}>
                    <td>
                      <input className="input" aria-label="Age from" inputMode="numeric" value={band.ageFrom} onChange={(e) => setBand(band.key, "ageFrom", e.target.value)} />
                    </td>
                    <td>
                      <input className="input" aria-label="Age to" inputMode="numeric" value={band.ageTo} onChange={(e) => setBand(band.key, "ageTo", e.target.value)} />
                    </td>
                    {form.lifeTypes.map((type) => (
                      <td key={type}>
                        <input
                          className="input"
                          aria-label={type + " premium " + band.ageFrom + "–" + band.ageTo}
                          inputMode="decimal"
                          value={band.premiums[type] || ""}
                          onChange={(e) => setPremium(band.key, type, e.target.value)}
                        />
                      </td>
                    ))}
                    <td>
                      <button
                        className="icon-btn"
                        aria-label="Remove band"
                        onClick={() => setForm((f) => ({ ...f, bands: f.bands.filter((b) => b.key !== band.key) }))}
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Button variant="secondary" icon={Plus} onClick={addBand}>
              Add age band
            </Button>
          </div>
        )
      )}
      {problems.length > 0 && form.product && (
        <ul className="rt-issues">
          {problems.slice(0, 5).map((p) => (
            <li key={p}>
              <TriangleAlert size={14} aria-hidden="true" /> {p}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="rt-error rt-dialog-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}

/** Reject (PENDING_APPROVAL) or cancel (SCHEDULED): a reason is required. */
function ReasonDialog({ title, description, label, confirmLabel, busy, onClose, onConfirm }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  return (
    <Dialog
      title={title}
      description={description}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Back
          </Button>
          <Button
            variant="danger"
            busy={busy}
            disabled={!reason.trim()}
            onClick={async () => {
              setError("");
              const failed = await onConfirm(reason.trim());
              if (failed) setError(failed.message);
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <Field label={label} full>
        <textarea
          className="textarea"
          rows={3}
          maxLength={450}
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
      {error && (
        <p className="rt-error rt-dialog-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}

function DiffStats({ added, removed, changed, averageMovementPct }) {
  return (
    <div className="rt-diff-stats">
      <span>
        <strong>{changed}</strong> changed
      </span>
      <span>
        <strong>{added}</strong> added
      </span>
      <span>
        <strong>{removed}</strong> removed
      </span>
      <span>
        <strong>{pct(averageMovementPct)}</strong> average movement
      </span>
    </div>
  );
}

function DiffLines({ lines }) {
  if (!lines?.length) return <p className="rt-empty">No differences.</p>;
  return (
    <ul className="rt-diff-lines">
      {lines.map((line, i) => (
        <li
          key={i}
          className={/^added/i.test(line) ? "added" : /^removed/i.test(line) ? "removed" : "changed"}
        >
          {line}
        </li>
      ))}
    </ul>
  );
}

/** "Compare with live": the readable diff from the live version to the shown one. */
function DiffDialog({ session, reference, from, to, onClose }) {
  const [diff, setDiff] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    request(session, "/admin/rate-tables/" + reference + "/versions/" + from.versionNo + "/diff/" + to.versionNo)
      .then(({ data }) => setDiff(data))
      .catch((e) => setError(e.message));
  }, [session, reference, from.versionNo, to.versionNo]);
  return (
    <Dialog
      title={to.label + " compared with live " + from.label}
      eyebrow="RATE CHANGES"
      description={diff?.summary}
      size="lg"
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {error && (
        <p className="rt-error rt-dialog-error" role="alert">
          {error}
        </p>
      )}
      {!diff && !error && <p className="rt-empty">Comparing…</p>}
      {diff && (
        <>
          <DiffStats {...diff} />
          <DiffLines lines={diff.lines} />
        </>
      )}
    </Dialog>
  );
}

/** Upload a CSV, see the dry run against the live version (nothing written), then confirm it as a DRAFT. */
function ImportDialog({ session, reference, live, onClose, onImported }) {
  const [file, setFile] = useState(null);
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const choose = async (event) => {
    const picked = event.target.files?.[0] || null;
    setResult(null);
    setError("");
    setFile(picked);
    // A spreadsheet's UTF-8 byte-order mark would hide the header row from the server's parser.
    setCsv(picked ? (await picked.text()).replace(/^﻿/, "") : "");
  };
  const dryRun = async () => {
    setBusy("check");
    setError("");
    try {
      const { data } = await request(session, "/admin/rate-tables/" + reference + "/import", {
        method: "POST",
        body: { csv },
      });
      setResult(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };
  const confirm = async () => {
    setBusy("confirm");
    setError("");
    try {
      const { data } = await request(session, "/admin/rate-tables/" + reference + "/import/confirm", {
        method: "POST",
        body: { csv, dryRunToken: result.dryRunToken },
      });
      onImported(data);
    } catch (e) {
      setError(e.message);
      if (e.status === 409) setResult(null);
    } finally {
      setBusy("");
    }
  };
  const clean = result && !result.issues?.length && result.dryRunToken;
  return (
    <Dialog
      title="Import rates from CSV"
      eyebrow="RATE IMPORT"
      description="Checked first against the live rates; nothing is saved until you confirm, and confirming creates a draft, never a live price."
      size="lg"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {clean ? (
            <Button icon={Check} busy={busy === "confirm"} onClick={confirm}>
              Create draft from this file
            </Button>
          ) : (
            <Button icon={RefreshCw} busy={busy === "check"} disabled={!csv.trim()} onClick={dryRun}>
              Check file
            </Button>
          )}
        </>
      }
    >
      <Field
        label="CSV file"
        full
        hint="Columns: product_code, plan, life_type, age_from, age_to, cover_amount, monthly_premium (the same format as Export CSV)."
      >
        <input className="input" type="file" accept=".csv,text/csv" onChange={choose} />
      </Field>
      {file && (
        <p className="rt-note">
          {file.name} · {csv.split(/\r?\n/).filter((line) => line.trim()).length} lines
        </p>
      )}
      {error && (
        <p className="rt-error rt-dialog-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div className="rt-import-result">
          <h3>Dry run against {live ? "live " + live.label : "an empty table"}</h3>
          <DiffStats
            added={result.addedRows}
            removed={result.removedRows}
            changed={result.changedRows}
            averageMovementPct={result.averageMovementPct}
          />
          {result.issues?.length > 0 && (
            <div className="rt-issues rt-issue-block">
              <strong>
                {result.issues.length === 1 ? "1 problem" : result.issues.length + " problems"} · fix the file and
                check it again
              </strong>
              <ul>
                {result.issues.map((text, i) => (
                  <li key={i}>
                    <TriangleAlert size={14} /> {text}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <DiffLines lines={result.diff} />
          {clean && <p className="rt-note">The file is clean. Confirming saves it as a draft for approval.</p>}
        </div>
      )}
    </Dialog>
  );
}

/** E-10: every premium (or one life type's) multiplied by a factor, saved as a DRAFT. */
function ScaleDialog({ session, reference, lifeTypes, base, onClose, onScaled }) {
  const [factor, setFactor] = useState("1.05");
  const [lifeType, setLifeType] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const value = Number(factor);
  const valid = factor.trim() !== "" && value > 0 && value <= 10;
  const scale = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await request(session, "/admin/rate-tables/" + reference + "/scale", {
        method: "POST",
        body: { factor: factor.trim(), ...(lifeType ? { lifeType } : {}) },
      });
      onScaled(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="Scale rates"
      eyebrow="BULK CHANGE"
      description={
        "Multiplies premiums from " +
        (base ? base.label + (base.status === "PUBLISHED" ? " (live)" : " (the open draft)") : "the current rates") +
        " and saves the result as a draft. Nothing changes live until it is approved."
      }
      size="sm"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={Percent} busy={busy} disabled={!valid} onClick={scale}>
            Save as draft
          </Button>
        </>
      }
    >
      <div className="rt-dialog-grid">
        <Field label="Factor" hint="e.g. 1.05 raises by 5%, 0.97 lowers by 3%.">
          <input
            className="input"
            type="number"
            step="0.0001"
            min="0.0001"
            max="10"
            value={factor}
            onChange={(e) => setFactor(e.target.value)}
          />
        </Field>
        <Field label="Life type">
          <select className="input" value={lifeType} onChange={(e) => setLifeType(e.target.value)}>
            <option value="">All life types</option>
            {lifeTypes.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {valid && (
        <p className="rt-note">
          {lifeType || "Every"} premium × {value} ({pct((value - 1) * 100)})
        </p>
      )}
      {error && (
        <p className="rt-error rt-dialog-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}

/**
 * SH03 workspace, calculation tester: prices any inputs (a date of birth, a plan, a date and versions) through the
 * same calculation as every quote, without a customer and without saving anything. The input hash lets a result be
 * matched with a golden case.
 */
function CalculationTester({ session }) {
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState({
    product: "",
    tier: "",
    dateOfBirth: "1985-06-15",
    gender: "",
    tobaccoUser: "",
    occupation: "",
    effectiveDate: "",
    rateTableVersion: "",
  });
  const [occupations, setOccupations] = useState([]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    request(session, "/public/products")
      .then(({ data }) => {
        setProducts(data || []);
        const first = (data || [])[0];
        if (first) setForm((f) => ({ ...f, product: first.name, tier: (first.tiers || [])[0]?.name || "" }));
      })
      .catch(() => setProducts([]));
    request(session, "/rating/occupations")
      .then(({ data }) => setOccupations(data || []))
      .catch(() => setOccupations([]));
  }, [session]);
  const tiers = (products.find((p) => p.name === form.product)?.tiers || []).map((t) => t.name);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const run = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = Object.fromEntries(Object.entries(form).filter(([, v]) => String(v).trim()));
      if (body.tobaccoUser) body.tobaccoUser = body.tobaccoUser === "true";
      setResult((await request(session, "/portfolio/calculation-test", { method: "POST", body })).data);
    } catch (err) {
      setResult(null);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const r = result?.result;
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Calculation tester</h2>
          <p className="subtitle">
            Price any inputs with the live calculation. Nothing is saved; the input hash identifies the case.
          </p>
        </div>
      </div>
      <form className="rt-tester" onSubmit={run}>
        <Field label="Product">
          <select
            className="select"
            value={form.product}
            onChange={(e) => {
              const p = products.find((x) => x.name === e.target.value);
              setForm((f) => ({ ...f, product: e.target.value, tier: (p?.tiers || [])[0]?.name || "" }));
            }}
          >
            {products.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Plan">
          <select className="select" value={form.tier} onChange={set("tier")}>
            {tiers.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Main insured's date of birth">
          <input className="input" type="date" value={form.dateOfBirth} onChange={set("dateOfBirth")} required />
        </Field>
        <Field label="Gender" hint="Needed where the product rates it">
          <select className="select" value={form.gender} onChange={set("gender")}>
            <option value="">Not stated</option>
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
          </select>
        </Field>
        <Field label="Tobacco or nicotine use">
          <select className="select" value={form.tobaccoUser} onChange={set("tobaccoUser")}>
            <option value="">Not stated</option>
            <option value="false">No</option>
            <option value="true">Yes</option>
          </select>
        </Field>
        <Field label="Occupation">
          <select className="select" value={form.occupation} onChange={set("occupation")}>
            <option value="">Not stated</option>
            {occupations.map((o) => (
              <option key={o.occupation} value={o.occupation}>
                {o.occupation} (class {o.occupationClass})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Priced on" hint="Empty: today">
          <input className="input" type="date" value={form.effectiveDate} onChange={set("effectiveDate")} />
        </Field>
        <Field label="Rate table version" hint="Empty: the one in force on that date">
          <input className="input" value={form.rateTableVersion} onChange={set("rateTableVersion")} />
        </Field>
        <div>
          <Button type="submit" busy={busy}>
            Calculate
          </Button>
        </div>
      </form>
      {error && (
        <p className="rt-error" role="alert">
          {error}
        </p>
      )}
      {r && (
        <div className="rt-tester-result" role="status">
          <p>
            <strong>{CURRENCY} {amount(r.premium)} a month</strong> for {r.product} · {r.tier} (cover {pula(r.cover)}), priced on{" "}
            {r.effectiveDate} {r.rated ? "from rate table " + r.rateTableVersion : "at the plan's flat premium"}; product
            version {r.productVersion ?? "—"}, age basis {r.ageBasis}.
          </p>
          {r.rating && (
            <p>
              Rating factors ({r.ratingBasis}): {r.rating}
            </p>
          )}
          {r.lives?.length > 0 && (
            <ul>
              {r.lives.map((l, i) => (
                <li key={i}>
                  {[l.relationship, l.fullName, l.age != null ? "age " + l.age : null, l.monthlyPremium != null ? CURRENCY + " " + amount(l.monthlyPremium) : null]
                    .filter(Boolean)
                    .join(" · ")}
                </li>
              ))}
            </ul>
          )}
          <small className="muted">
            Input hash {result.inputHash} · {result.pricingVersion} · not saved
          </small>
        </div>
      )}
    </section>
  );
}
