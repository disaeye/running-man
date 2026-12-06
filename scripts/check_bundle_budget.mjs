#!/usr/bin/env node
/**
 * Bundle-budget gate: how much JavaScript each route actually downloads.
 *
 * `/` must stay at or below 700KB uncompressed; non-chart routes (`/training`,
 * `/me`) cap at 1200KB; chart routes (`/analysis`, `/goals`) dynamically load
 * ECharts (~550KB) when charts render and cap at 1750KB. Fails when any route
 * exceeds its budget or regresses against `scripts/bundle_budget_baseline.json`.
 *
 * Skips (exit 0, loudly) when Playwright, a Chromium build, the QA auth state
 * or the base URL is missing, or when the QA token has expired.
 *
 * Usage:
 *   node scripts/check_bundle_budget.mjs [--base URL] [--state FILE] [--routes a,b]
 *                                        [--json] [--baseline FILE] [--write-baseline FILE]
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  REPO_ROOT,
  landingProblem,
  openContext,
  parseMeasureArgs,
} from "./web_measure.mjs";
import { failOnSkip } from "./web_measure_auth.mjs";

const BASELINE = path.join(REPO_ROOT, "scripts", "bundle_budget_baseline.json");
const DEFAULT_ROUTE_BUDGET_KB = 1200;
const ROUTE_BUDGETS_KB = {
  "/": 700,
  "/training": 1200,
  "/me": 1200,
  "/analysis": 1750,
  "/goals": 1750,
};

async function measure({ base, state, routes }) {
  const opened = await openContext({ base, state });
  if (opened.reason) return { skipped: opened.reason, sizes: {} };

  const { browser, context } = opened;
  const page = await context.newPage();
  const sizes = {};
  let skipReason = null;

  for (const route of routes) {
    const seen = new Map();
    const onResponse = (response) => {
      const url = response.url();
      if (!url.endsWith(".js")) return;
      response.body().then(
        (body) => seen.set(url, body.length),
        () => seen.set(url, 0),
      );
    };
    page.on("response", onResponse);
    await page.goto(base + route, { waitUntil: "networkidle", timeout: 60000 });
    await page.waitForTimeout(2500);
    page.off("response", onResponse);

    const problem = landingProblem(page.url());
    if (problem) { skipReason = `${route}: ${problem}`; break; }
    const bytes = [...seen.values()].reduce((total, size) => total + size, 0);
    sizes[route] = { kb: Math.round(bytes / 1024), files: seen.size };
  }

  await browser.close();
  return { skipped: skipReason, sizes };
}

function loadBaseline(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8")).sizes ?? {};
  } catch {
    return {};
  }
}

const args = parseMeasureArgs(process.argv.slice(2), BASELINE);
const { skipped, sizes } = await measure(args);

// A gate that could not measure must fail before it can write anything: a
// baseline recorded from a skipped run would lock in "no data" as the truth.
if (skipped) failOnSkip(skipped);

if (args.writeBaseline) {
  writeFileSync(args.writeBaseline, `${JSON.stringify({ sizes }, null, 2)}\n`, "utf8");
  console.log(`wrote ${Object.keys(sizes).length} route(s) to ${args.writeBaseline}`);
  process.exit(0);
}

const baseline = loadBaseline(args.baseline);
const overBudget = [];
const regressions = [];
const improvements = [];
const lines = [];

for (const [route, { kb, files }] of Object.entries(sizes)) {
  const budget = ROUTE_BUDGETS_KB[route] ?? DEFAULT_ROUTE_BUDGET_KB;
  const ok = kb <= budget;
  lines.push(
    `[${ok ? "ok " : "over"}] ${route.padEnd(12)} ${String(kb).padStart(5)}KB in ${String(files).padStart(2)} files (budget ${budget}KB)`,
  );
  if (!ok) overBudget.push(`${route} ${kb}KB > ${budget}KB`);
  const before = baseline[route]?.kb;
  if (before == null) continue;
  if (kb > before + 5) regressions.push(`${route} ${before}KB -> ${kb}KB`);
  if (kb < before - 5) improvements.push(`${route} ${before}KB -> ${kb}KB`);
}

if (args.json) {
  console.log(JSON.stringify({ sizes, overBudget, regressions, improvements }, null, 2));
} else {
  for (const line of lines) console.log(line);
  for (const note of overBudget) console.log(`OVER BUDGET ${note}`);
  for (const note of regressions) console.log(`REGRESSED ${note}`);
  for (const note of improvements) console.log(`improved ${note} — refresh the baseline`);
  console.log(
    `\n${overBudget.length} over budget, ${regressions.length} regression(s), ${improvements.length} improvement(s), ${lines.length} route(s)`,
  );
}
process.exit(overBudget.length || regressions.length ? 1 : 0);
