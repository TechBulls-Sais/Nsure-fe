// NS-NFR-006: automated WCAG 2.2 AA checks with axe-core, driven by Playwright, on the main screens, plus keyboard
// checks (every control reachable by Tab shows a visible focus indicator, and the sign-in form works from the keyboard).
//
//   npm run test:a11y          public screens + staff workspace + customer portal (needs the backend with demo data)
//   npm run test:a11y:public   public screens only (no backend needed: CI runs this against `vite preview`)
//
// Environment: as scripts/smoke-support.cjs (NSURE_BASE_URL, PLAYWRIGHT_CHANNEL, NSURE_PASSWORD, NSURE_SCREENSHOT_DIR),
// plus AXE_CORE_PATH (default: axe-core/axe.min.js from node_modules) and A11Y_FAIL_ON (default "serious": serious and
// critical violations fail the run; "moderate" or "minor" are stricter, "none" only reports).
// A JSON report is written to $NSURE_SCREENSHOT_DIR/a11y-report.json.
//
// axe finds about a third to a half of WCAG failures automatically; colour, focus and keyboard checks here add some
// more. A manual audit with assistive technology (screen reader, zoom 400%, reduced motion) is still needed for
// conformance — see README.md "Accessibility checks".
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { BASE, OUT, expect, openPage, run, signInStaff } = require("./smoke-support.cjs");

const PUBLIC_ONLY = process.argv.includes("--public");
const AXE_PATH = process.env.AXE_CORE_PATH || require.resolve("axe-core/axe.min.js");
const AXE = fs.readFileSync(AXE_PATH, "utf8");
const LEVELS = ["minor", "moderate", "serious", "critical"];
const FAIL_ON = process.env.A11Y_FAIL_ON || "serious";
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const STAFF_SCREENS = ["overview", "work-queue", "customers", "policies", "claims", "service-desk", "communications", "reports", "integration", "configuration", "migration", "access"];

/** Opens a workspace page by its route and waits for its main heading and data to settle. */
async function open(page, route) {
  await page.evaluate((key) => {
    window.location.hash = "#/" + key;
  }, route);
  await expect(page.locator("main h1, h1").first()).toBeVisible({ timeout: 15000 });
  await page.waitForLoadState("networkidle").catch(() => {});
}

const report = { base: BASE, axe: path.basename(path.dirname(AXE_PATH)), tags: TAGS, failOn: FAIL_ON, screens: [] };

async function audit(page, name) {
  if (!(await page.evaluate(() => typeof window.axe !== "undefined"))) {
    await page.addScriptTag({ content: AXE });
  }
  // Let entrance animations settle so colour contrast is measured on the final state.
  await page.waitForTimeout(600);
  const result = await page.evaluate(
    async (tags) =>
      window.axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] }),
    TAGS,
  );
  const violations = result.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    helpUrl: v.helpUrl,
    nodes: v.nodes.slice(0, 5).map((n) => ({ target: n.target.join(" "), summary: (n.failureSummary || "").split("\n").slice(0, 3).join(" ") })),
    count: v.nodes.length,
  }));
  report.screens.push({ screen: name, violations });
  const line = violations.length ? violations.map((v) => `${v.impact}:${v.id}(${v.count})`).join(", ") : "no violations";
  console.log(`${name}: ${line}`);
  return violations;
}

/** Tabs through the page: each focused control must show a visible focus indicator (WCAG 2.4.7 / 2.4.11). */
async function focusVisible(page, name, presses = 12) {
  const missing = [];
  await page.locator("body").click({ position: { x: 1, y: 1 } }).catch(() => {});
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      const outline = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
      const ring = s.boxShadow && s.boxShadow !== "none";
      return { tag: el.tagName.toLowerCase(), label: (el.getAttribute("aria-label") || el.textContent || el.name || "").trim().slice(0, 40), visible: outline || ring };
    });
    if (info && !info.visible) missing.push(`${info.tag} "${info.label}"`);
  }
  if (missing.length) {
    report.screens.push({ screen: name + " (focus)", violations: [{ id: "focus-visible", impact: "serious", help: "No visible focus indicator", count: missing.length, nodes: missing.map((m) => ({ target: m })) }] });
    console.log(`${name} (focus): serious:focus-visible(${missing.length}) ${missing.slice(0, 3).join("; ")}`);
  }
}

function failures() {
  if (FAIL_ON === "none") return [];
  const floor = LEVELS.indexOf(FAIL_ON);
  return report.screens.flatMap((s) => s.violations.filter((v) => LEVELS.indexOf(v.impact) >= floor).map((v) => `${s.screen}: ${v.impact} ${v.id} — ${v.help}`));
}

run(PUBLIC_ONLY ? "accessibility (public screens)" : "accessibility (public, workspace and portal screens)", async (browser) => {
  const page = await openPage(browser, { reducedMotion: "reduce" });
  if (PUBLIC_ONLY) {
    // No backend: public configuration and sign-in answer as an unreachable server would.
    await page.route("**/api/**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"message":"offline"}' }));
  }
  await page.goto(BASE + "/");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 15000 });
  await audit(page, "landing");
  await focusVisible(page, "landing");

  await page.goto(BASE + "/#/login/admin");
  await expect(page.getByRole("heading", { name: "Admin sign-in" })).toBeVisible();
  await audit(page, "admin sign-in");
  // The form works from the keyboard: Tab reaches the username field.
  let reached = false;
  for (let i = 0; i < 25 && !reached; i++) {
    await page.keyboard.press("Tab");
    reached = await page.evaluate(() => document.activeElement?.getAttribute("autocomplete") === "username");
  }
  assert(reached, "admin sign-in: the username field cannot be reached with Tab");
  await focusVisible(page, "admin sign-in", 6);

  await page.goto(BASE + "/#/login/customer");
  await expect(page.locator('input[autocomplete="username"]')).toBeVisible();
  await audit(page, "customer sign-in");

  if (!PUBLIC_ONLY) {
    await signInStaff(page, "admin");
    for (const route of STAFF_SCREENS) {
      await open(page, route);
      await audit(page, "workspace: " + route);
    }
    await open(page, "integration");
    const jobs = page.getByRole("tab", { name: /jobs/i });
    if (await jobs.count()) {
      await jobs.first().click();
      await audit(page, "workspace: integration / jobs & alerts");
    }
    await focusVisible(page, "workspace: integration");

    const customer = await openPage(browser, { reducedMotion: "reduce" });
    await customer.goto(BASE + "/#/login/customer");
    await customer.locator('input[autocomplete="username"]').fill("customer");
    await customer.locator('input[autocomplete="current-password"]').fill(process.env.NSURE_PASSWORD || "password");
    await customer.locator('form button[type="submit"]').click();
    await expect(customer.locator(".customer-shell")).toBeVisible({ timeout: 15000 });
    await audit(customer, "customer portal");
    await focusVisible(customer, "customer portal");
  }

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "a11y-report.json"), JSON.stringify(report, null, 2));
  const failed = failures();
  assert.deepEqual(failed, [], `Accessibility violations at or above "${FAIL_ON}" (report: ${path.join(OUT, "a11y-report.json")})`);
});
