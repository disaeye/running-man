#!/usr/bin/env node
/**
 * Concentric-radius gate: a rounded box inside a rounded box must nest.
 *
 * The rule is `child radius ≤ parent radius − parent padding`. A 20px card with
 * 16px padding can only hold a 4px corner, so a 14px panel inside it reads as
 * "more rounded than its container" — the standard nested-radius mistake. It
 * shipped in seven places.
 *
 * A naive scan reports 95 "violations" on these pages, almost all of them marks
 * rather than containers. What is excluded, and why:
 *
 *  - a fully rounded element (`rounded-full`): a pill or dot has no corner to align
 *  - anything under 32px on either axis: chips, icons, legend swatches
 *  - a child of a zero-padding parent: nothing to be concentric with
 *  - an absolutely or fixed positioned child: an overlay floats, it does not nest
 *
 * Needs a running app and QA auth; skips loudly when either is missing.
 *
 * `scripts/concentric_radius_baseline.json` records what the currently deployed
 * build reports, so the gate fails on a *new* violation while the fix is not yet
 * deployed, and asks for a baseline refresh once the count drops.
 *
 * Usage:
 *   node scripts/check_concentric_radius.mjs [--base URL] [--state FILE] [--routes a,b]
 *                                            [--json] [--baseline FILE] [--write-baseline FILE]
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

const BASELINE = path.join(REPO_ROOT, "scripts", "concentric_radius_baseline.json");
const TOLERANCE_PX = 1.5;
const MIN_BOX_PX = 32;
const MAX_RADIUS = 9999;

const AUDIT = `
const px = (v) => parseFloat(v) || 0;
window.__concentric = () => {
  const out = [];
  const seen = new Set();
  for (const el of document.querySelectorAll("body *")) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const box = el.getBoundingClientRect();
    if (box.width < ${MIN_BOX_PX} || box.height < ${MIN_BOX_PX}) continue;
    if (cs.position === "absolute" || cs.position === "fixed") continue;
    const childRadius = px(cs.borderTopLeftRadius);
    if (childRadius <= 0 || childRadius >= ${MAX_RADIUS}) continue;
    const parent = el.parentElement;
    if (!parent || parent === document.body) continue;
    const pcs = getComputedStyle(parent);
    const parentRadius = px(pcs.borderTopLeftRadius);
    if (parentRadius <= 0 || parentRadius >= ${MAX_RADIUS}) continue;
    const pad = Math.max(px(pcs.paddingLeft), px(pcs.paddingTop));
    if (pad <= 0) continue;
    const allowed = parentRadius - pad + ${TOLERANCE_PX};
    if (childRadius <= allowed) continue;
    const key = [el.className, childRadius, parentRadius, pad].join("|").slice(0, 120);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      child: (el.getAttribute("data-testid") || el.className || el.tagName).toString().slice(0, 48),
      childRadius,
      parent: (parent.getAttribute("data-testid") || parent.className || parent.tagName).toString().slice(0, 48),
      parentRadius,
      parentPad: pad,
      allowed: Math.max(0, +(allowed).toFixed(1)),
    });
  }
  return out;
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
const found = {};
let skipReason = null;

for (const route of args.routes) {
  await page.goto(args.base + route, { waitUntil: "networkidle", timeout: 60000 });
  await page.waitForTimeout(1800);
  const problem = landingProblem(page.url());
  if (problem) { skipReason = `${route}: ${problem}`; break; }
  found[route] = await page.evaluate(`(()=>{${AUDIT};return window.__concentric()})()`);
}
await browser.close();

if (skipReason) failOnSkip(skipReason);

const total = Object.values(found).reduce((sum, rows) => sum + rows.length, 0);

if (args.writeBaseline) {
  const counts = Object.fromEntries(Object.entries(found).map(([route, rows]) => [route, rows.length]));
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

const regressions = [];
const improvements = [];
for (const [route, rows] of Object.entries(found)) {
  const before = baseline[route] ?? 0;
  if (rows.length > before) regressions.push(`${route} ${before} -> ${rows.length}`);
  if (rows.length < before) improvements.push(`${route} ${before} -> ${rows.length}`);
}

if (args.json) {
  console.log(JSON.stringify({ found, total, regressions, improvements }, null, 2));
} else {
  for (const [route, rows] of Object.entries(found)) {
    if (rows.length === 0) continue;
    console.log(`\n${route}  ${rows.length} non-concentric`);
    for (const row of rows) {
      console.log(
        `  ${row.childRadius}px "${row.child}" in ${row.parentRadius}px pad ${row.parentPad}px ` +
        `(allowed ${row.allowed}px) "${row.parent}"`,
      );
    }
  }
  for (const note of regressions) console.log(`REGRESSED ${note}`);
  for (const note of improvements) console.log(`improved ${note} — refresh the baseline`);
  console.log(
    `\n${total} non-concentric box(es) across ${Object.keys(found).length} route(s); ` +
    `${regressions.length} regression(s), ${improvements.length} improvement(s)`,
  );
}
process.exit(regressions.length ? 1 : 0);
