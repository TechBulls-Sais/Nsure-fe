// NS-UX-003: money is shown in the installation currency from GET /public/config (insurer.js sets it at start-up).
// BWP until the config has loaded. ES module live binding: every importer sees the value once it is set.
export let CURRENCY = "BWP";
export const setCurrency = (code) => {
  if (typeof code === "string" && /^[A-Z]{3}$/.test(code.trim().toUpperCase())) CURRENCY = code.trim().toUpperCase();
};

// Times are shown on the insurer's clock (Africa/Gaborone for Botswana), whatever the browser's own zone. The API
// sends recorded-at times without an offset, on the server clock (CLOCK_ZONE, UTC in every installation); both zones
// come from GET /public/config (insurer.js sets them at start-up).
let DISPLAY_ZONE = "Africa/Gaborone";
let CLOCK_ZONE = "UTC";
const isZone = (zone) => {
  try {
    return Boolean(zone) && Boolean(new Intl.DateTimeFormat("en-GB", { timeZone: zone }));
  } catch {
    return false;
  }
};
export const setTimeZones = (display, clock) => {
  if (isZone(display)) DISPLAY_ZONE = display;
  if (isZone(clock)) CLOCK_ZONE = clock;
};
export const displayZone = () => DISPLAY_ZONE;

// How far a zone's wall clock is ahead of UTC at an instant, in milliseconds.
function zoneOffset(zone, ms) {
  const parts = {};
  for (const p of new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms))) {
    parts[p.type] = p.value;
  }
  const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
  return wall - Math.floor(ms / 1000) * 1000;
}

/**
 * A value from the API as an instant. A time without an offset is on the server clock; a bare date is the start of
 * that day on the insurer's clock; a value with Z or an offset is taken as it is.
 */
export function toInstant(value) {
  if (value == null || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number") return new Date(value);
  const text = String(value).trim();
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?$/);
  if (m) {
    const [, y, mo, d, h, mi, s, frac] = m;
    const zone = h === undefined ? DISPLAY_ZONE : CLOCK_ZONE;
    const guess = Date.UTC(+y, +mo - 1, +d, +(h || 0), +(mi || 0), +(s || 0), frac ? +(frac + "00").slice(0, 3) : 0);
    let t = guess - zoneOffset(zone, guess);
    const again = guess - zoneOffset(zone, t); // across a clock change the offset at the result decides
    if (again !== t) t = again;
    return new Date(t);
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** A time from the API, formatted on the insurer's clock; null when it is not a time. */
export function formatWhen(value, options) {
  const date = toInstant(value);
  return date ? date.toLocaleString("en-GB", { ...options, timeZone: DISPLAY_ZONE }) : null;
}

/** Today's date on the insurer's clock, as YYYY-MM-DD (date inputs, "as of" defaults). */
export const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: DISPLAY_ZONE });

// ── NS-33/NS-34 (SCRUM-15): one way to show dates and money on every screen ─────────────────────────────────────
// Two kinds of time come from the API. A date-only value ("2026-12-16": due, paid-to, effective, event dates) is the
// insurer's business date and is shown as that date, never shifted by any zone. A recorded-at time is an instant: it
// is shown on the insurer's clock, so 22:30 UTC on 15 December is 16 December in Gaborone, on every screen.

const DAY = { day: "2-digit", month: "short", year: "numeric" };
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The business date (YYYY-MM-DD) a value falls on: a date-only value as it is, a time on the insurer's clock. */
export function businessDate(value) {
  if (value == null || value === "") return null;
  if (DATE_ONLY.test(String(value).trim())) return String(value).trim();
  const date = toInstant(value);
  return date ? date.toLocaleDateString("en-CA", { timeZone: DISPLAY_ZONE }) : null;
}

/** A date as "16 Dec 2026". A time shows the business date it falls on. `empty` when there is none. */
export function formatDay(value, empty = "—") {
  const iso = businessDate(value);
  const m = iso && iso.match(DATE_ONLY);
  if (!m) return value == null || value === "" ? empty : String(value);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString("en-GB", { ...DAY, timeZone: "UTC" });
}

/** A recorded-at time as "16 Dec 2026, 00:30" on the insurer's clock; a date-only value as its date. */
export function formatDateTime(value, empty = "—") {
  if (value == null || value === "") return empty;
  if (DATE_ONLY.test(String(value).trim())) return formatDay(value, empty);
  return formatWhen(value, { ...DAY, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) || String(value);
}

/**
 * Money with the installation's currency code, e.g. "BWP 1,250" or "BWP 34.13": never the bare "P" symbol.
 * cents: "auto" shows thebe only when there are any, "always" shows two places (rates, premiums per life).
 */
export function formatMoney(value, { cents = "auto", empty = "—", currency = CURRENCY } = {}) {
  if (value == null || value === "" || Number.isNaN(Number(value))) return empty;
  const amount = Number(value);
  const places = cents === "always" || !Number.isInteger(Math.round(amount * 100) / 100)
    ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
    : { maximumFractionDigits: 0 };
  return (currency || CURRENCY) + " " + amount.toLocaleString("en-GB", places);
}

// Whole amounts print as "BWP 1,250"; a rate-table premium summed from per-life rates keeps its cents ("BWP 34.13").
export const money = (value) => formatMoney(Number(value || 0));
export const initials = (name) =>
  String(name || "")
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("");
