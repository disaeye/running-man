#!/usr/bin/env node
/**
 * Chart-contract gate: every chart on a screen must carry a text alternative.
 *
 * `docs/frontend-refactor-plan.md` §9 requires "每张图都有图例或单序列标识、数据摘要、
 * 手势 crosshair". The summary half was only ever true of `TelemetryChart`: grep
 * `summary=` matched one file, so the SVG stream charts, the sparkline, the
 * five-pillar bar list and the daily load pulse had no `ChartDataSummary` at
 * all. The metric was listed as met with nothing measuring it — the same weak
 * verification the box-style count suffered from.
 *
 * This gate walks every `[data-chart-height]` plot on each route and verifies a
 * text summary, identity, and pointer behavior on the actual rendered plot. It
 * simulates a mouse move, then a horizontal touch drag; touch selection must
 * survive pointer-up and clear only through its close button. Empty plots are
 * exempt from data summary but must still expose the shared scrub surface.
 *
 * Needs a running app and QA auth; a gate that cannot measure fails (see
 * `web_measure_auth.mjs`).
 *
 * Usage:
 *   node scripts/check_chart_contract.mjs [--base URL] [--state FILE] [--routes a,b]
 *                                         [--json] [--baseline FILE] [--write-baseline FILE]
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
  settlePage,
} from "./web_measure.mjs";
import { failOnSkip } from "./web_measure_auth.mjs";

const BASELINE = path.join(REPO_ROOT, "scripts", "chart_contract_baseline.json");

const AUDIT = `
window.__chartContract = async () => {
  const rows = [];
  const nextPaint = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const pointer = (type, pointerType, pointerId, clientX, clientY) =>
    new PointerEvent(type, { bubbles: true, pointerType, pointerId, clientX, clientY, isPrimary: true });
  for (const figure of document.querySelectorAll("[data-chart-height]")) {
    const box = figure.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const cs = getComputedStyle(figure);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const plot = figure.querySelector("[data-chart-draw]");
    if (!plot) continue;
    const empty = plot.getAttribute("data-chart-draw") === "empty";
    const summary = Boolean(figure.querySelector('[data-testid="chart-data-summary-toggle"]'));
    const hasLegend = Boolean(figure.querySelector("[data-chart-legend]"));
    const hasIdentity = Boolean(figure.querySelector("figcaption")?.textContent?.trim() || plot.getAttribute("aria-label"));
    const sharedScrubSurface = plot.getAttribute("data-chart-scrub") === "shared";
    const rect = plot.getBoundingClientRect();
    const y = rect.top + rect.height / 2;
    const mouseId = 3;
    plot.dispatchEvent(pointer("pointermove", "mouse", mouseId, rect.left + rect.width * 0.4, y));
    await nextPaint();
    const mouseCrosshair = Boolean(plot.querySelector("[data-chart-crosshair]")) && plot.getAttribute("data-chart-scrub-active") === "true";
    plot.dispatchEvent(pointer("pointerleave", "mouse", mouseId, rect.left + rect.width * 0.4, y));
    await nextPaint();
    const touchId = 31;
    const startX = rect.left + rect.width * 0.25;
    plot.dispatchEvent(pointer("pointerdown", "touch", touchId, startX, y));
    plot.dispatchEvent(pointer("pointermove", "touch", touchId, startX + Math.max(12, rect.width * 0.12), y + 1));
    await nextPaint();
    const touchReading = plot.getAttribute("data-chart-scrub-active") === "true" && Boolean(plot.querySelector("[data-chart-crosshair]"));
    plot.dispatchEvent(pointer("pointerup", "touch", touchId, startX + Math.max(12, rect.width * 0.12), y + 1));
    await nextPaint();
    const touchPersists = touchReading && plot.getAttribute("data-chart-scrub-active") === "true";
    // The frame names the close control after the chart it closes ("关闭配速选定读数"),
    // so the contract matches the role, not one hard-coded title.
    const close = plot.querySelector('[aria-label^="关闭"][aria-label$="选定读数"]');
    const hasClose = Boolean(close);
    close?.click();
    await nextPaint();
    const closeClears = plot.getAttribute("data-chart-scrub-active") === "false" && !plot.querySelector("[data-chart-crosshair]");
    rows.push({
      testId: figure.getAttribute("data-testid") || "",
      title: (figure.querySelector("figcaption")?.textContent || "").trim().slice(0, 40),
      height: figure.getAttribute("data-chart-height"),
      empty, hasSummary: summary, hasLegend,
      hasLegendOrIdentity: hasLegend || hasIdentity,
      hasScrub: sharedScrubSurface && plot.getAttribute("data-chart-scrub-handlers") === "shared-pointer-v1",
      hasPersistentTouchSelection: plot.getAttribute("data-chart-scrub-persistent") === "touch-selection",
      hasMouseScrub: mouseCrosshair,
      hasTouchSelection: touchReading && touchPersists,
      hasScrubClose: hasClose && closeClears,
    });
  }
  return rows;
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
  await page.goto(args.base + route, { waitUntil: "load", timeout: 60000 });
  await page.waitForTimeout(1800);
  const problem = landingProblem(page.url());
  if (problem) { skipReason = `${route}: ${problem}`; break; }
  // A deferred section must be measured, not counted as absent: this gate
  // audits every chart a reader reaches, not only the ones above the fold.
  await settlePage(page);
  found[route] = await page.evaluate(`(async()=>{${AUDIT};return await window.__chartContract()})()`);
}
await browser.close();

if (skipReason) failOnSkip(skipReason);

/** Each requirement is tracked separately so a legend cannot mask a missing gesture. */
const missing = Object.fromEntries(
  Object.entries(found).map(([route, rows]) => [route, rows.filter((row) =>
    (!row.empty && !row.hasSummary) || !row.hasLegendOrIdentity || !row.hasScrub || !row.hasPersistentTouchSelection || !row.hasMouseScrub || !row.hasTouchSelection || !row.hasScrubClose,
  )]),
);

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

const failures = [];
const regressions = [];
const lines = [];
for (const [route, rows] of Object.entries(found)) {
  const without = missing[route] ?? [];
  const ok = without.length === 0;
  const withLegend = rows.filter((row) => row.hasLegend).length;
  const withScrub = rows.filter((row) => row.hasScrub && row.hasMouseScrub && row.hasTouchSelection && row.hasScrubClose).length;
  lines.push(
    `[${ok ? "ok " : "BAD"}] ${route.padEnd(12)} ${String(rows.length).padStart(2)} chart(s), ` +
    `${String(rows.filter((row) => row.empty || row.hasSummary).length).padStart(2)} with summary, ` +
    `${String(withLegend).padStart(2)} with legend, ${String(withScrub).padStart(2)} with shared scrub`,
  );
  for (const row of without) {
    const missingParts = [
    !row.empty && !row.hasSummary ? "summary" : null,
    !row.hasLegendOrIdentity ? "legend or identity" : null,
    !row.hasScrub ? "shared pointer handlers" : null,
    !row.hasPersistentTouchSelection ? "persistent-touch configuration" : null,
    !row.hasMouseScrub ? "mouse scrub/crosshair" : null,
    !row.hasTouchSelection ? "persistent touch selection" : null,
    !row.hasScrubClose ? "explicit close clears selection" : null,
    ].filter(Boolean).join(", ");
    failures.push(`${route}: <${row.testId || row.title || "chart"}> missing ${missingParts}`);
  }
  const before = baseline[route];
  if (before != null && rows.length < before) {
    regressions.push(`${route} ${before} -> ${rows.length} chart(s) — refresh the baseline`);
  }
}

if (args.json) {
  console.log(JSON.stringify({ found, missing, failures, regressions }, null, 2));
} else {
  for (const line of lines) console.log(line);
  for (const note of failures) console.log(`MISSING SUMMARY ${note}`);
  for (const note of regressions) console.log(`FEWER CHARTS ${note}`);
  console.log(`\n${failures.length} chart(s) without a text alternative, ${regressions.length} baseline note(s)`);
}
process.exit(failures.length || regressions.length ? 1 : 0);
