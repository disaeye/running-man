#!/usr/bin/env node
/**
 * Box-style gate: how many distinct painted-box styles one screen renders.
 *
 * `docs/frontend-design-debt-review.md` §1.2 defines the measurement and §9 of
 * the plan sets the budget: fingerprint every element that has a background or
 * a border *and* a radius, deduplicate the fingerprints, and no screen may show
 * more than 12. The home page shipped 32. The metric had no gate at all, so the
 * claim "converged to 5–11" was unverifiable — this gate makes it reproducible.
 *
 * The fingerprint is exactly the five computed properties §1.2 names:
 * `borderWidth | borderColor | background | radius | shadow`. `borderColor` is
 * read only for sides that are actually painted: an unpainted side reports the
 * element's `currentColor`, which would make two identical boxes differ by text
 * colour and inflate the count for no visual reason.
 *
 * Needs a running app and QA auth; a gate that cannot measure fails (see
 * `web_measure_auth.mjs`), because a silent pass is how this metric drifted.
 *
 * Usage:
 *   node scripts/check_box_styles.mjs [--base URL] [--state FILE] [--routes a,b]
 *                                     [--json] [--baseline FILE] [--write-baseline FILE]
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  DEFAULT_BASE,
  DEFAULT_ROUTES,
  DEFAULT_STATE,
  REPO_ROOT,
  landingProblem,
  openContext,
} from "./web_measure.mjs";
import { failOnSkip } from "./web_measure_auth.mjs";

const BASELINE = path.join(REPO_ROOT, "scripts", "box_styles_baseline.json");
const CEILING = 12;
const AUDIT = `
const px = (v) => parseFloat(v) || 0;
const SIDES = ["Top", "Right", "Bottom", "Left"];
const CORNERS = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"];
const paintedSides = (cs) => SIDES.filter((s) => px(cs["border" + s + "Width"]) > 0 && cs["border" + s + "Style"] !== "none");
const rounded = (cs) => CORNERS.some((s) => px(cs["border" + s + "Radius"]) > 0);
const backgroundPainted = (cs) => {
  const match = /rgba?\\(([^)]+)\\)/.exec(cs.backgroundColor);
  if (match) {
    const parts = match[1].split(/[ ,/]+/).filter(Boolean);
    if ((parts.length > 3 ? parseFloat(parts[3]) : 1) > 0) return true;
  }
  return Boolean(cs.backgroundImage && cs.backgroundImage !== "none");
};
const fingerprint = (cs) => {
  const sides = paintedSides(cs);
  return [
    SIDES.map((s) => Math.round(px(cs["border" + s + "Width"]))).join("/"),
    sides.length ? sides.map((s) => cs["border" + s + "Color"]).join("|") : "none",
    cs.background,
    CORNERS.map((s) => Math.round(px(cs["border" + s + "Radius"]))).join("/"),
    cs.boxShadow,
  ].join(" | ");
};
window.__boxStyles = () => {
  const seen = new Map();
  let elements = 0;
  for (const el of document.querySelectorAll("body *")) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    if (!rounded(cs)) continue;
    if (!backgroundPainted(cs) && paintedSides(cs).length === 0) continue;
    elements += 1;
    const key = fingerprint(cs);
    if (seen.has(key)) continue;
    seen.set(key, {
      tag: el.tagName.toLowerCase(),
      testId: el.getAttribute("data-testid"),
      cls: String(el.className?.baseVal ?? el.className ?? "").slice(0, 100),
    });
  }
  // elements is reported next to the deduplicated count on purpose: §1.2
  // says "取指纹去重", so the budget is about distinct styles, not about how
  // many times a page repeats one. Reporting both keeps the two numbers from
  // being confused for each other.
  return { styles: [...seen.entries()].map(([key, sample]) => ({ key, ...sample })), elements };
};
`;

function parseArgs(argv) {
  const args = { base: DEFAULT_BASE, state: DEFAULT_STATE, routes: DEFAULT_ROUTES, json: false, baseline: BASELINE, writeBaseline: null, ceiling: CEILING };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = argv[i + 1];
    if (flag === "--base") { args.base = next; i += 1; }
    else if (flag === "--state") { args.state = next; i += 1; }
    else if (flag === "--routes") { args.routes = next.split(","); i += 1; }
    else if (flag === "--baseline") { args.baseline = next; i += 1; }
    else if (flag === "--write-baseline") { args.writeBaseline = next; i += 1; }
    else if (flag === "--ceiling") { args.ceiling = Number(next); i += 1; }
    else if (flag === "--json") { args.json = true; }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const opened = await openContext({ base: args.base, state: args.state });
if (opened.reason) failOnSkip(opened.reason);

const { browser, context } = opened;
const page = await context.newPage();
const found = {};
let skipReason = null;

for (const route of args.routes) {
  await page.goto(args.base + route, { waitUntil: "networkidle", timeout: 60000 });
  await page.waitForTimeout(1800);
  const problem = landingProblem(page.url());
  if (problem) { skipReason = `${route}: ${problem}`; break; }
  found[route] = await page.evaluate(`(()=>{${AUDIT};return window.__boxStyles()})()`);
}
await browser.close();

if (skipReason) failOnSkip(skipReason);

const counts = Object.fromEntries(Object.entries(found).map(([route, m]) => [route, m.styles.length]));
const elements = Object.fromEntries(Object.entries(found).map(([route, m]) => [route, m.elements]));

if (args.writeBaseline) {
  writeFileSync(args.writeBaseline, `${JSON.stringify({ counts }, null, 2)}\n`, "utf8");
  console.log(`wrote ${Object.keys(counts).length} route(s) to ${args.writeBaseline}`);
  process.exit(0);
}

let baseline = {};
try {
  baseline = JSON.parse(readFileSync(args.baseline, "utf8")).counts ?? {};
} catch {
  baseline = {};
}

const over = [];
const regressions = [];
const improvements = [];
const lines = [];
for (const [route, measured] of Object.entries(found)) {
  const rows = measured.styles;
  const ok = rows.length <= args.ceiling;
  lines.push(
    `[${ok ? "ok " : "over"}] ${route.padEnd(12)} ${String(rows.length).padStart(3)} box style(s) ` +
    `from ${String(measured.elements).padStart(3)} painted box(es) (ceiling ${args.ceiling})`,
  );
  if (!ok) over.push(`${route} ${rows.length} > ${args.ceiling}`);
  const before = baseline[route];
  if (before == null) continue;
  if (rows.length > before) regressions.push(`${route} ${before} -> ${rows.length}`);
  if (rows.length < before) improvements.push(`${route} ${before} -> ${rows.length}`);
}

if (args.json) {
  console.log(JSON.stringify({ counts, elements, ceiling: args.ceiling, over, regressions, improvements }, null, 2));
} else {
  for (const line of lines) console.log(line);
  for (const route of over) {
    console.log(`\nOVER CEILING ${route}`);
    for (const row of found[route.split(" ")[0]]?.styles ?? []) {
      console.log(`  <${row.tag}${row.testId ? `#${row.testId}` : ""}> ${row.cls}`);
      console.log(`      ${row.key.slice(0, 160)}`);
    }
  }
  for (const note of regressions) console.log(`REGRESSED ${note}`);
  for (const note of improvements) console.log(`improved ${note} — refresh the baseline`);
  console.log(`\n${over.length} over ceiling, ${regressions.length} regression(s), ${improvements.length} improvement(s), ${lines.length} route(s)`);
}
process.exit(over.length || regressions.length ? 1 : 0);
