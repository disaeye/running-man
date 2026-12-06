#!/usr/bin/env node
/**
 * Mobile Lighthouse gate: median LCP, TBT and CLS on each primary route.
 *
 * Uses mobile Lighthouse throttling against an authenticated QA session and
 * compares against both hard ceilings and `scripts/lighthouse_mobile_baseline.json`.
 * Skips (exit 0, loudly) when Lighthouse, Chrome, the QA auth state, or the
 * target server is unavailable, or when the QA token has expired.
 *
 * Usage:
 *   node scripts/check_lighthouse_mobile.mjs [--base URL] [--state FILE] [--routes a,b]
 *                                            [--runs N] [--json]
 *                                            [--baseline FILE] [--write-baseline FILE]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  REPO_ROOT,
  chromiumPath,
  landingProblem,
  loadWebPackage,
  parseMeasureArgs,
  probe,
} from "./web_measure.mjs";
import { ensureQaAuth, failOnSkip } from "./web_measure_auth.mjs";

const BASELINE = path.join(REPO_ROOT, "scripts", "lighthouse_mobile_baseline.json");
const DEFAULT_RUNS = 3;
const DEFAULT_CAPS = { lcpMs: 6500, tbtMs: 2500, cls: 0.28 };
const ROUTE_CAPS = {
  "/": { lcpMs: 5500, tbtMs: 1500, cls: 0.05 },
  "/training": { lcpMs: 5000, tbtMs: 2000, cls: 0.1 },
  "/analysis": { lcpMs: 5500, tbtMs: 3800, cls: 0.15 },
  "/me": { lcpMs: 4500, tbtMs: 2400, cls: 0.25 },
  "/goals": { lcpMs: 4500, tbtMs: 2400, cls: 0.28 },
};

function parseRunsFlag(argv) {
  const index = argv.indexOf("--runs");
  if (index === -1) return DEFAULT_RUNS;
  return Math.max(1, Number(argv[index + 1]) || DEFAULT_RUNS);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function readAccessToken(stateFile) {
  try {
    const parsed = JSON.parse(readFileSync(stateFile, "utf8"));
    const token = parsed.cookies?.find((c) => c.name === "access_token")?.value;
    return token ? { token } : { error: `access_token missing in ${stateFile}` };
  } catch (error) {
    return { error: `${stateFile} is unreadable: ${error instanceof Error ? error.message : error}` };
  }
}

async function installCookie(port, token, host) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`);
  if (!res.ok) throw new Error(`Chrome CDP list returned ${res.status}`);
  const targets = await res.json();
  const target = targets.find((t) => t.type === "page" && typeof t.webSocketDebuggerUrl === "string");
  if (!target) throw new Error("Chrome CDP page target missing");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  try {
    await new Promise((resolve, reject) => {
      ws.addEventListener("message", (event) => {
        const msg = JSON.parse(String(event.data));
        if (msg.id !== 1) return;
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      });
      ws.addEventListener("error", reject, { once: true });
      ws.send(JSON.stringify({
        id: 1,
        method: "Network.setCookie",
        params: { name: "access_token", value: token, domain: host, path: "/", httpOnly: true, sameSite: "Lax" },
      }));
    });
  } finally {
    ws.close();
  }
}

async function auditRoute(lighthouse, port, base, route, token, runs) {
  const samples = [];
  for (let i = 0; i < runs; i += 1) {
    const result = await lighthouse(
      `${base}${route}`,
      {
        port,
        output: "json",
        onlyCategories: ["performance"],
        disableStorageReset: true,
        extraHeaders: { Cookie: `access_token=${token}` },
      },
      { extends: "lighthouse:default", settings: { formFactor: "mobile" } },
    );
    const lhr = result?.lhr;
    if (!lhr) return { error: `${route}: lighthouse returned no result` };
    const problem = landingProblem(lhr.finalDisplayedUrl);
    if (problem) return { error: `${route}: ${problem}` };
    const audits = lhr.audits;
    samples.push({
      performance: Math.round((lhr.categories.performance?.score ?? 0) * 100),
      lcpMs: Math.round(audits["largest-contentful-paint"]?.numericValue ?? 0),
      tbtMs: Math.round(audits["total-blocking-time"]?.numericValue ?? 0),
      cls: Number((audits["cumulative-layout-shift"]?.numericValue ?? 0).toFixed(4)),
    });
  }
  return {
    metric: {
      performance: median(samples.map((s) => s.performance)),
      lcpMs: median(samples.map((s) => s.lcpMs)),
      tbtMs: median(samples.map((s) => s.tbtMs)),
      cls: median(samples.map((s) => s.cls)),
    },
  };
}

async function measure({ base, state, routes, runs }) {
  const launcher = loadWebPackage("chrome-launcher");
  const lhMod = loadWebPackage("lighthouse");
  const lighthouse = lhMod?.default ?? lhMod;
  if (!launcher || !lighthouse) return { skipped: "lighthouse or chrome-launcher is not installed in apps/web", metrics: {} };
  const chromePath = chromiumPath();
  if (!chromePath) return { skipped: "no Chromium build found; run npx playwright install", metrics: {} };
  const unreachable = await probe(base);
  if (unreachable) return { skipped: `${base} is unreachable (${unreachable})`, metrics: {} };
  if (!existsSync(state)) return { skipped: `no QA auth state at ${state}; run npm run qa:auth-bootstrap`, metrics: {} };

  const authProblem = await ensureQaAuth({ base, state });
  if (authProblem) return { skipped: authProblem, metrics: {} };

  const auth = readAccessToken(state);
  if (auth.error) return { skipped: auth.error, metrics: {} };

  const chrome = await launcher.launch({ chromePath, chromeFlags: ["--headless=new", "--no-sandbox"] });
  const metrics = {};
  let skipReason = null;

  try {
    await installCookie(chrome.port, auth.token, new URL(base).hostname);
    for (const route of routes) {
      const outcome = await auditRoute(lighthouse, chrome.port, base, route, auth.token, runs);
      if (outcome.error) { skipReason = outcome.error; break; }
      metrics[route] = outcome.metric;
    }
  } finally {
    await chrome.kill();
  }
  return { skipped: skipReason, metrics };
}

function evaluate(metrics, baseline) {
  const overBudget = [];
  const regressions = [];
  const lines = [];
  for (const [route, m] of Object.entries(metrics)) {
    const cap = ROUTE_CAPS[route] ?? DEFAULT_CAPS;
    const ok = m.lcpMs <= cap.lcpMs && m.tbtMs <= cap.tbtMs && m.cls <= cap.cls;
    lines.push(
      `[${ok ? "ok " : "over"}] ${route.padEnd(10)} perf=${String(m.performance).padStart(3)} LCP=${m.lcpMs}ms(≤${cap.lcpMs}) TBT=${m.tbtMs}ms(≤${cap.tbtMs}) CLS=${m.cls}(≤${cap.cls})`,
    );
    if (m.lcpMs > cap.lcpMs) overBudget.push(`${route} LCP ${m.lcpMs}ms > ${cap.lcpMs}ms`);
    if (m.tbtMs > cap.tbtMs) overBudget.push(`${route} TBT ${m.tbtMs}ms > ${cap.tbtMs}ms`);
    if (m.cls > cap.cls) overBudget.push(`${route} CLS ${m.cls} > ${cap.cls}`);
    const b = baseline[route];
    if (!b) continue;
    if (m.tbtMs > Math.max(b.tbtMs + 800, b.tbtMs * 1.8)) regressions.push(`${route} TBT ${b.tbtMs}ms -> ${m.tbtMs}ms`);
    if (m.lcpMs > Math.max(b.lcpMs + 1200, b.lcpMs * 1.5)) regressions.push(`${route} LCP ${b.lcpMs}ms -> ${m.lcpMs}ms`);
    if (m.cls > Math.max(0.15, b.cls + 0.15)) regressions.push(`${route} CLS ${b.cls} -> ${m.cls}`);
  }
  return { lines, overBudget, regressions };
}

function loadBaseline(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8")).metrics ?? {};
  } catch {
    return {};
  }
}

const argv = process.argv.slice(2);
const args = { ...parseMeasureArgs(argv, BASELINE), runs: parseRunsFlag(argv) };
const { skipped, metrics } = await measure(args);

// A gate that could not measure must fail before it can write anything: a
// baseline recorded from a skipped run would lock in "no data" as the truth.
if (skipped) failOnSkip(skipped);

if (args.writeBaseline) {
  writeFileSync(args.writeBaseline, `${JSON.stringify({ runs: args.runs, metrics }, null, 2)}\n`, "utf8");
  console.log(`wrote ${Object.keys(metrics).length} route(s) to ${args.writeBaseline}`);
  process.exit(0);
}

const { lines, overBudget, regressions } = evaluate(metrics, loadBaseline(args.baseline));
if (args.json) {
  console.log(JSON.stringify({ metrics, overBudget, regressions }, null, 2));
} else {
  for (const line of lines) console.log(line);
  for (const note of overBudget) console.log(`OVER BUDGET ${note}`);
  for (const note of regressions) console.log(`REGRESSED ${note}`);
  console.log(`\n${overBudget.length} over budget, ${regressions.length} regression(s), ${lines.length} route(s)`);
}
process.exit(overBudget.length || regressions.length ? 1 : 0);
