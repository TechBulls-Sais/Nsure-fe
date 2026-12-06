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

// Whole amounts print as "BWP 1,250"; a rate-table premium summed from per-life rates keeps its cents ("BWP 34.13").
export const money = (value) => {
  const amount = Number(value || 0);
  return CURRENCY + " " + amount.toLocaleString("en-GB", Number.isInteger(amount)
    ? {}
    : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
export const initials = (name) =>
  String(name || "")
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("");
