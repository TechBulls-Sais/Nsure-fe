// NS-33 / NS-34 (SCRUM-15): one way to show dates and money on the release, rates, policy and claim screens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { businessDate, formatDateTime, formatDay, formatMoney, money, setCurrency, setTimeZones } from "../src/data.js";
import { comparisonRows } from "../src/servicing/endorsements.js";
import { amountText } from "../src/payments/paymentConfirm.js";
import { planChangeRows } from "../src/configuration/release.js";

setTimeZones("Africa/Gaborone", "UTC");
setCurrency("BWP");

test("NS-33: from 22:00 UTC the business date is already the next day in Gaborone", () => {
  assert.equal(businessDate("2026-12-15T21:59:59Z"), "2026-12-15");
  assert.equal(businessDate("2026-12-15T22:00:00Z"), "2026-12-16");
  // The API sends recorded-at times without an offset, on the server clock (UTC).
  assert.equal(businessDate("2026-12-15T22:30:00"), "2026-12-16");
  assert.equal(formatDay("2026-12-15T22:30:00"), "16 Dec 2026");
  assert.equal(formatDateTime("2026-12-15T22:30:00"), "16 Dec 2026, 00:30");
});

test("NS-33: a date-only value is shown as that date, never shifted by a zone", () => {
  assert.equal(businessDate("2026-12-31"), "2026-12-31");
  assert.equal(formatDay("2026-12-31"), "31 Dec 2026");
  assert.equal(formatDateTime("2026-12-31"), "31 Dec 2026");
  assert.equal(formatDay(null), "—");
  assert.equal(formatDay("", ""), "");
});

test("NS-33: the same instant renders the same on every screen, whichever way the API writes it", () => {
  const shown = ["2026-12-15T22:30:00", "2026-12-15T22:30:00.000000", "2026-12-15T22:30:00Z", "2026-12-16T00:30:00+02:00"]
    .map((v) => formatDateTime(v));
  assert.deepEqual(new Set(shown), new Set(["16 Dec 2026, 00:30"]));
});

test("NS-34: money is BWP with separators, thebe only when there are any or when asked", () => {
  assert.equal(formatMoney(1250), "BWP 1,250");
  assert.equal(formatMoney(34.1), "BWP 34.10");
  assert.equal(formatMoney(34, { cents: "always" }), "BWP 34.00");
  assert.equal(formatMoney(null), "—");
  assert.equal(formatMoney(1250, { currency: "ZAR" }), "ZAR 1,250");
  assert.equal(money(1250), "BWP 1,250");
  assert.equal(money(undefined), "BWP 0");
});

test("NS-34: endorsement, premium and release amounts all carry BWP, never a bare number or P", () => {
  const rows = comparisonRows({ oldSumAssured: 100000, newSumAssured: 300000, oldPremium: 112.5, newPremium: 337.5,
    loadingPercent: 0, premiumAdjustment: 0, commissionEffect: 0 });
  assert.equal(rows.find((r) => r.label === "Monthly premium").after, "BWP 337.50");
  assert.equal(rows.find((r) => r.label === "Sum assured").before, "BWP 100,000.00");
  assert.equal(amountText({ amountDue: 250, currency: "BWP" }), "BWP 250");
  const plan = planChangeRows({ active: { cover: 25000, premium: 105 }, proposed: { cover: 300000, premium: 15 }, changes: [] }, "BWP");
  for (const row of plan.filter((r) => r.label === "Cover")) {
    assert.match(row.active, /^BWP /);
    assert.match(row.proposed, /^BWP /);
  }
  for (const text of [formatMoney(5), money(5), amountText({ amountDue: 5, currency: "BWP" })]) {
    assert.doesNotMatch(text, /^P\s?\d/);
  }
});
