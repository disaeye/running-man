#!/usr/bin/env node
/**
 * Type-budget gate: the mobile screens must actually use the type scale.
 *
 * `type-scale.test.ts` guards the *tokens*; this guards what the screens do
 * with them. Measured on the shipped pages, 58–78% of text nodes render at
 * 12px and the largest glyph on any screen is 24px — so `--text-display-*`,
 * `--text-metric-*` and `--text-conclusion` exist but are never used, and a
 * page has no visual anchor. The budget:
 *
 *  - at most 15% of text nodes may render at 12px (it is the auxiliary step)
 *  - every screen must show at least one glyph at 28px or larger
 *
 * "Text node" means an element whose own text children are non-empty, which is
 * what a reader sees as a line of text. SVG `<text>` is excluded: its rendered
 * size depends on the `viewBox` scale and `type-scale.test.ts` already guards it.
 *
 * Needs a running app and QA auth; skips loudly when either is missing.
 * `scripts/type_budget_baseline.json` records the current shares so the gate
 * fails on a regression while the screens are still being retyped.
 *
 * Usage:
 *   node scripts/check_type_budget.mjs [--base URL] [--state FILE] [--routes a,b]
 *                                      [--json] [--baseline FILE] [--write-baseline FILE]
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  DEFAULT_BASE,
  DEFAULT_STATE,
  REPO_ROOT,
  landingProblem,
  openContext,
  settlePage,
} from "./web_measure.mjs";
import { failOnSkip } from "./web_measure_auth.mjs";

const BASELINE = path.join(REPO_ROOT, "scripts", "type_budget_baseline.json");
const AUXILIARY_PX = 12;
const AUXILIARY_SHARE_MAX = 15;
// §9 asks for a 34–40px display tier on the first screen, not “at least 28px”.
// A floor alone let four routes sit at 28px and still pass, which is exactly the
// gap the audit found: the metric was listed as met with a weaker rule behind it.
const DISPLAY_MIN_PX = 34;
const DISPLAY_MAX_PX = 40;
const DEFAULT_ROUTES = ["/", "/training", "/analysis", "/me", "/goals"];

const AUDIT = `
window.__typeBudget = () => {
  const dist = new Map();
  let largest = 0;
  for (const el of document.querySelectorAll("body *")) {
    if (el.closest("svg")) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const text = [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent.trim())
      .join("");
    const box = el.getBoundingClientRect();
    if (!text || !box.width || !box.height) continue;
    const px = Math.round(parseFloat(cs.fontSize));
    dist.set(px, (dist.get(px) ?? 0) + 1);
    if (px > largest) largest = px;
  }
  const total = [...dist.values()].reduce((a, b) => a + b, 0);
  const aux = dist.get(${AUXILIARY_PX}) ?? 0;
  return {
    total,
    largest,
    auxiliaryShare: total ? +((aux / total) * 100).toFixed(1) : 0,
    distribution: Object.fromEntries([...dist.entries()].sort((a, b) => a[0] - b[0])),
  };
};
`;

function parseArgs(argv) {
  const args = { base: DEFAULT_BASE, state: DEFAULT_STATE, routes: DEFAULT_ROUTES, json: false, baseline: BASELINE, writeBaseline: null };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = argv[i + 1];
    if (flag === "--base") { args.base = next; i += 1; }
    else if (flag === "--state") { args.state = next; i += 1; }
    else if (flag === "--routes") { args.routes = next.split(","); i += 1; }
    else if (flag === "--baseline") { args.baseline = next; i += 1; }
    else if (flag === "--write-baseline") { args.writeBaseline = next; i += 1; }
    else if (flag === "--json") { args.json = true; }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const opened = await openContext({ base: args.base, state: args.state });
if (opened.reason) failOnSkip(opened.reason);

const { browser, context } = opened;
const page = await context.newPage();
const measured = {};
let skipReason = null;

for (const route of args.routes) {
  await page.goto(args.base + route, { waitUntil: "networkidle", timeout: 60000 });
  await page.waitForTimeout(1500);
  const problem = landingProblem(page.url());
  if (problem) { skipReason = `${route}: ${problem}`; break; }
  // The type budget is a whole-page budget; a deferred section still renders
  // its type to a reader who scrolls, so it must be measured.
  await settlePage(page);
  measured[route] = await page.evaluate(`(()=>{${AUDIT};return window.__typeBudget()})()`);
}
await browser.close();

if (skipReason) failOnSkip(skipReason);

if (args.writeBaseline) {
  writeFileSync(args.writeBaseline, `${JSON.stringify({ routes: measured }, null, 2)}\n`, "utf8");
  console.log(`wrote ${Object.keys(measured).length} route(s) to ${args.writeBaseline}`);
  process.exit(0);
}

let baseline = {};
try {
  baseline = JSON.parse(readFileSync(args.baseline, "utf8")).routes ?? {};
} catch {
  baseline = {};
}

const regressions = [];
const violations = [];
const lines = [];
for (const [route, m] of Object.entries(measured)) {
  const auxOk = m.auxiliaryShare <= AUXILIARY_SHARE_MAX;
  const displayOk = m.largest >= DISPLAY_MIN_PX && m.largest <= DISPLAY_MAX_PX;
  lines.push(
    `[${auxOk ? "ok " : "over"}] ${route.padEnd(12)} 12px ${String(m.auxiliaryShare).padStart(5)}% of ${String(m.total).padStart(3)} ` +
    `(max ${AUXILIARY_SHARE_MAX}%)   [${displayOk ? "ok " : "BAD"}] largest ${m.largest}px (${DISPLAY_MIN_PX}–${DISPLAY_MAX_PX}px)`,
  );
  if (!auxOk) violations.push(`${route}: 12px share ${m.auxiliaryShare}% > ${AUXILIARY_SHARE_MAX}%`);
  if (!displayOk) {
    violations.push(`${route}: largest ${m.largest}px is outside ${DISPLAY_MIN_PX}–${DISPLAY_MAX_PX}px`);
  }
  const before = baseline[route];
  if (!before) continue;
  if (m.auxiliaryShare > before.auxiliaryShare + 0.5) {
    regressions.push(`${route} 12px share ${before.auxiliaryShare}% -> ${m.auxiliaryShare}%`);
  }
  if (m.largest < before.largest) {
    regressions.push(`${route} largest ${before.largest}px -> ${m.largest}px`);
  }
}

if (args.json) {
  console.log(JSON.stringify({ routes: measured, violations, regressions }, null, 2));
} else {
  for (const line of lines) console.log(line);
  for (const note of violations) console.log(`VIOLATION ${note}`);
  for (const note of regressions) console.log(`REGRESSED ${note}`);
  console.log(
    `\n${violations.length} violation(s), ${regressions.length} regression(s) across ${lines.length} route(s)`,
  );
}
process.exit(violations.length || regressions.length ? 1 : 0);
