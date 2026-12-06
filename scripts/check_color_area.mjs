#!/usr/bin/env node
/**
 * Colour-area gate: how much of each screen each hue family actually occupies.
 *
 * The palette's problem is not contrast, it is distribution. Measured on the
 * shipped pages, the brand violet covered 0.2–1.8% of pixels — the app read as
 * a blue-grey dashboard — while the warning apricot covered 8.8% of the
 * training page, so a page of unfinished workouts looked like an error screen.
 * No token gate can see that: it needs the rendered pixels.
 *
 * Two scopes are measured, and they answer different questions:
 *
 *  - **first screen** (the viewport the reader lands on) is where the brand
 *    budget is enforced: violet 5–8%, apricot ≤ 2%. A screen that opens with
 *    no brand presence reads as a generic admin panel.
 *  - **full page** is reported and guarded against regression. `DESIGN.md` D4
 *    restricts brand violet to "interactive + current state", so a 3000px page
 *    cannot reach 5% without painting non-interactive surfaces violet, which is
 *    the very rule the palette was rebuilt around. The full-page figure is
 *    therefore a floor that must not fall, not a target. This scope decision
 *    amends `docs/frontend-design-debt-review.md` §1.2 and is recorded there.
 *
 * The apricot ceiling applies to **both** scopes: a warning colour must never
 * dominate a screen, wherever it sits.
 *
 * Both themes are measured. A budget that holds only in light mode is not a
 * budget.
 *
 * A gate that cannot measure fails (see `web_measure_auth.mjs`).
 *
 * Usage:
 *   node scripts/check_color_area.mjs [--base URL] [--state FILE] [--routes a,b]
 *                                     [--themes light,dark] [--json]
 *                                     [--baseline FILE] [--write-baseline FILE]
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  DEFAULT_BASE,
  DEFAULT_ROUTES,
  DEFAULT_STATE,
  HUE_ANALYSER,
  REPO_ROOT,
  landingProblem,
  openContext,
} from "./web_measure.mjs";
import { failOnSkip } from "./web_measure_auth.mjs";

const BASELINE = path.join(REPO_ROOT, "scripts", "color_area_baseline.json");
const BRAND_RANGE = [5, 8];
const WARN_CEILING = 2;
// Full-page shares are a descriptive non-regression snapshot rather than a
// target (the enforced brand target is the first screen). Chromium screenshot
// compositing can move a tiny fraction of pixels across a hue-bucket boundary;
// a 0.15 percentage-point epsilon avoids treating a 0.05pp rasterisation wobble
// as a palette regression while still failing any material drift.
const FULL_PAGE_VIOLET_EPSILON = 0.15;
const THEMES = ["light", "dark"];

function parseArgs(argv) {
  const args = { base: DEFAULT_BASE, state: DEFAULT_STATE, routes: DEFAULT_ROUTES, themes: THEMES, json: false, baseline: BASELINE, writeBaseline: null };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = argv[i + 1];
    if (flag === "--base") { args.base = next; i += 1; }
    else if (flag === "--state") { args.state = next; i += 1; }
    else if (flag === "--routes") { args.routes = next.split(","); i += 1; }
    else if (flag === "--themes") { args.themes = next.split(","); i += 1; }
    else if (flag === "--baseline") { args.baseline = next; i += 1; }
    else if (flag === "--write-baseline") { args.writeBaseline = next; i += 1; }
    else if (flag === "--json") { args.json = true; }
  }
  return args;
}

/** Scroll the whole page so lazily mounted sections exist before a full-page capture. */
const SETTLE = `
window.__settle = async () => {
  const step = window.innerHeight;
  for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
    window.scrollTo(0, y);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  window.scrollTo(0, 0);
  await new Promise((resolve) => setTimeout(resolve, 800));
};
`;

async function measure({ base, state, routes, themes }) {
  const measured = {};
  for (const theme of themes) {
    const opened = await openContext({ base, state, theme });
    if (opened.reason) return { skipped: opened.reason, measured };
    const { browser, context } = opened;
    const analyser = await context.newPage();
    await analyser.goto("about:blank");
    await analyser.evaluate(HUE_ANALYSER);
    const page = await context.newPage();

    for (const route of routes) {
      await page.goto(base + route, { waitUntil: "load", timeout: 60000 });
      await page.waitForTimeout(1800);
      const problem = landingProblem(page.url());
      if (problem) { await browser.close(); return { skipped: `${route}: ${problem}`, measured }; }
      await page.evaluate(`(()=>{${SETTLE};return window.__settle()})()`);
      const first = await page.screenshot({ fullPage: false });
      const full = await page.screenshot({ fullPage: true });
      const share = (png) => analyser.evaluate(([b64]) => window.__hue(b64), [png.toString("base64")]);
      measured[route] ??= {};
      measured[route][theme] = { first: await share(first), full: await share(full) };
    }
    await browser.close();
  }
  return { skipped: null, measured };
}

function loadBaseline(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8")).routes ?? {};
  } catch {
    return {};
  }
}

const args = parseArgs(process.argv.slice(2));
const { skipped, measured } = await measure(args);

// A gate that could not measure must fail before it can write anything: a
// baseline recorded from a skipped run would lock in "no data" as the truth.
if (skipped) failOnSkip(skipped);

if (args.writeBaseline) {
  writeFileSync(args.writeBaseline, `${JSON.stringify({ routes: measured }, null, 2)}\n`, "utf8");
  console.log(`wrote ${Object.keys(measured).length} route(s) to ${args.writeBaseline}`);
  process.exit(0);
}

const baseline = loadBaseline(args.baseline);
const violations = [];
const regressions = [];
const lines = [];

for (const [route, byTheme] of Object.entries(measured)) {
  for (const [theme, scopes] of Object.entries(byTheme)) {
    const brand = scopes.first.violet ?? 0;
    const warnFirst = scopes.first.apricot ?? 0;
    const warnFull = scopes.full.apricot ?? 0;
    const brandOk = brand >= BRAND_RANGE[0] && brand <= BRAND_RANGE[1];
    const warnOk = warnFirst <= WARN_CEILING && warnFull <= WARN_CEILING;
    lines.push(
      `[${brandOk ? "ok " : "BAD"}] ${route.padEnd(10)} ${theme.padEnd(5)} first-screen violet ${String(brand).padStart(5)}% ` +
      `(target ${BRAND_RANGE[0]}–${BRAND_RANGE[1]}%)   [${warnOk ? "ok " : "BAD"}] apricot ${String(warnFirst).padStart(5)}% / full ${String(warnFull).padStart(5)}% ` +
      `(ceiling ${WARN_CEILING}%)   full-page violet ${String(scopes.full.violet ?? 0).padStart(5)}%`,
    );
    if (!brandOk) violations.push(`${route} ${theme}: first-screen violet ${brand}% is outside ${BRAND_RANGE[0]}–${BRAND_RANGE[1]}%`);
    if (warnFirst > WARN_CEILING) violations.push(`${route} ${theme}: first-screen apricot ${warnFirst}% > ${WARN_CEILING}%`);
    if (warnFull > WARN_CEILING) violations.push(`${route} ${theme}: full-page apricot ${warnFull}% > ${WARN_CEILING}%`);

    const before = baseline[route]?.[theme]?.full?.violet;
    if (before != null && (scopes.full.violet ?? 0) < before - FULL_PAGE_VIOLET_EPSILON) {
      regressions.push(`${route} ${theme}: full-page violet ${before}% -> ${scopes.full.violet}% (epsilon ${FULL_PAGE_VIOLET_EPSILON}pp)`);
    }
  }
}

if (args.json) {
  console.log(JSON.stringify({ routes: measured, violations, regressions }, null, 2));
} else {
  for (const line of lines) console.log(line);
  for (const note of violations) console.log(`VIOLATION ${note}`);
  for (const note of regressions) console.log(`REGRESSED ${note}`);
  console.log(`\n${violations.length} violation(s), ${regressions.length} regression(s), ${lines.length} measurement(s)`);
}
process.exit(violations.length || regressions.length ? 1 : 0);
