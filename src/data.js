// NS-UX-003: money is shown in the installation currency from GET /public/config (insurer.js sets it at start-up).
// BWP until the config has loaded. ES module live binding: every importer sees the value once it is set.
export let CURRENCY = "BWP";
export const setCurrency = (code) => {
  if (typeof code === "string" && /^[A-Z]{3}$/.test(code.trim().toUpperCase())) CURRENCY = code.trim().toUpperCase();
};

// NS-DAT-003: the currency's minor units come from GET /public/money-policy (2 until it has loaded).
export let MINOR_UNITS = 2;
export const setMinorUnits = (units) => {
  if (Number.isInteger(units) && units >= 0 && units <= 4) MINOR_UNITS = units;
};

// Whole amounts print as "BWP 1,250"; a rate-table premium summed from per-life rates keeps its cents ("BWP 34.13").
export const money = (value) => {
  const amount = Number(value || 0);
  return CURRENCY + " " + amount.toLocaleString("en-GB", Number.isInteger(amount)
    ? {}
    : { minimumFractionDigits: MINOR_UNITS, maximumFractionDigits: MINOR_UNITS });
};
export const initials = (name) =>
  String(name || "")
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("");
