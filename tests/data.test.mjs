// NS-QA-001: frontend unit tests that run in CI without a server (node --test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { money, setCurrency, initials } from "../src/data.js";

test("money shows the installation currency with thousands separators", () => {
  setCurrency("BWP");
  assert.equal(money(1250), "BWP 1,250");
  assert.equal(money(34.1), "BWP 34.10");
});

test("an invalid currency code is ignored", () => {
  setCurrency("BWP");
  setCurrency("not-a-code");
  assert.equal(money(5), "BWP 5");
  setCurrency("zar");
  assert.equal(money(5), "ZAR 5");
  setCurrency("BWP");
});

test("initials take the first letters of up to two names", () => {
  assert.equal(initials("Neo Modise"), "NM");
  assert.equal(initials(""), "");
});
