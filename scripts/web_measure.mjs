/**
 * Shared browser plumbing for the web measurement gates.
 *
 * `check_color_area.mjs` and `check_bundle_budget.mjs` both need the same three
 * things: a Chromium that exists on this machine, a QA-authenticated context,
 * and a base URL that answers. Keeping that here means each gate stays a
 * measurement plus a threshold.
 */
import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { ensureQaAuth } from "./web_measure_auth.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..");
const WEB_DIR = path.join(REPO_ROOT, "apps", "web");

// Playwright lives in apps/web; a repo-level script has to reach it explicitly.
const require = createRequire(path.join(WEB_DIR, "package.json"));

export const DEFAULT_BASE = process.env.MEASURE_BASE ?? "http://127.0.0.1:31000";
export const DEFAULT_STATE = path.join(WEB_DIR, "e2e", ".auth", "storageState.json");
export const DEFAULT_ROUTES = ["/", "/training", "/analysis", "/me", "/goals"];

/** Playwright's own browser, or the one this machine has, or none. */
export function loadPlaywright() {
  return loadWebPackage("@playwright/test");
}

/** Load an optional dependency installed inside `apps/web`. */
export function loadWebPackage(name) {
  try {
    return require(name);
  } catch {
    return null;
  }
}

/** Shared CLI flag parser for measurement gates. */
export function parseMeasureArgs(argv, defaultBaseline) {
  const args = {
    base: DEFAULT_BASE,
    state: DEFAULT_STATE,
    routes: DEFAULT_ROUTES,
    json: false,
    baseline: defaultBaseline,
    writeBaseline: null,
  };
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

export function chromiumPath() {
  const explicit = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (explicit && existsSync(explicit)) return explicit;
  const cached = path.join(
    process.env.HOME ?? "",
    ".cache/ms-playwright",
  );
  if (!existsSync(cached)) return undefined;
  // Prefer a full chrome over headless-shell: backdrop-filter and canvas read
  // back correctly there, and the colour-area gate measures both.
  const builds = readdirSync(cached)
    .filter((entry) => entry.startsWith("chromium-"))
    .sort((a, b) => b.localeCompare(a));
  for (const build of builds) {
    for (const candidate of [
      path.join(cached, build, "chrome-linux-arm64", "chrome"),
      path.join(cached, build, "chrome-linux", "chrome"),
    ]) {
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

export async function probe(base) {
  try {
    const response = await fetch(base, { signal: AbortSignal.timeout(4000) });
    return response.ok ? null : `HTTP ${response.status}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * Open an authenticated mobile context.
 *
 * Returns `{ context, reason }`; `reason` is set when the gate could not
 * measure — no Playwright, no browser, no QA state, or a token that stays
 * rejected after a refresh. A stale token is refreshed here, because a
 * 15-minute read-only QA token expiring is a fixable precondition and not a
 * reason to report nothing. Callers must turn a `reason` into a failure (see
 * `failOnSkip`), never into a pass.
 */
export async function openContext({ base = DEFAULT_BASE, state = DEFAULT_STATE, theme = "light" } = {}) {
  const playwright = loadPlaywright();
  if (!playwright) return { reason: "playwright is not installed in apps/web" };
  const executablePath = chromiumPath();
  if (!executablePath && !process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return { reason: "no Chromium build found; run npx playwright install" };
  }
  const unreachable = await probe(base);
  if (unreachable) return { reason: `${base} is unreachable (${unreachable})` };
  if (!existsSync(state)) {
    return { reason: `no QA auth state at ${state}; run npm run qa:auth-bootstrap` };
  }

  const authProblem = await ensureQaAuth({ base, state });
  if (authProblem) return { reason: authProblem };

  let cookies = [];
  try {
    cookies = JSON.parse(readFileSync(state, "utf8")).cookies ?? [];
  } catch (error) {
    return { reason: `${state} is unreadable: ${error instanceof Error ? error.message : error}` };
  }

  const browser = await playwright.chromium.launch({
    executablePath,
    args: ["--no-sandbox"],
  });
  let context;
  try {
    context = await browser.newContext({
      ...playwright.devices["iPhone 14"],
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      colorScheme: theme,
    });
    // `ThemeProvider` reads `rm.theme` from localStorage and defaults to
    // `"light"` when unset, ignoring prefers-color-scheme unless initialized.
    await context.addInitScript((selectedTheme) => {
      window.localStorage.setItem("rm.theme", selectedTheme);
      document.documentElement.classList.toggle("dark", selectedTheme === "dark");
      document.documentElement.style.colorScheme = selectedTheme;
    }, theme);
  } catch (error) {
    await browser.close();
    return { reason: `browser context failed: ${error instanceof Error ? error.message : error}` };
  }
  let host;
  try {
    host = new URL(base).hostname;
  } catch (error) {
    await browser.close();
    return { reason: `${base} is not a URL: ${error instanceof Error ? error.message : error}` };
  }
  await context.addCookies(cookies.map((cookie) => ({ ...cookie, domain: host })));
  return { browser, context, reason: null };
}

/** A reason string when the page we landed on is not the app, else null. */
export function landingProblem(url) {  let pathname;
  try {
    pathname = new URL(url).pathname;
  } catch (error) {
    return `unparseable URL ${url}: ${error instanceof Error ? error.message : error}`;
  }
  return pathname.startsWith("/login") ? `bounced to ${pathname} (QA token expired?)` : null;
}

/**
 * Scroll the whole page so lazily mounted sections exist before measuring.
 *
 * A gate that reads only the first screen reports a deferred section as
 * absent: the moment the home grid deferred, `check_chart_contract` counted 0
 * charts on `/` and `check_type_budget` 70 text nodes instead of 108, while the
 * page was unchanged for a reader who scrolls. Measurement must see the page a
 * reader sees. `check_bundle_budget` deliberately does not use this — it
 * measures what the first screen downloads.
 */
export async function settlePage(page) {
  await page.evaluate(async () => {
    const step = window.innerHeight;
    for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    window.scrollTo(0, 0);
    await new Promise((resolve) => setTimeout(resolve, 600));
  });
}

/** Hue-family share of a PNG, measured in a blank page's canvas. */
export const HUE_ANALYSER = `
window.__hue = (b64) => new Promise((resolve) => {
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const families = { violet: 0, blue: 0, apricot: 0, red: 0, teal: 0, neutral: 0, white: 0 };
    const total = canvas.width * canvas.height;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      const chroma = (max - min) / 255;
      const lightness = (max + min) / 510;
      if (chroma < 0.045) { if (lightness > 0.97) families.white++; else families.neutral++; continue; }
      let hue;
      if (max === r) hue = ((g - b) / (max - min)) % 6;
      else if (max === g) hue = (b - r) / (max - min) + 2;
      else hue = (r - g) / (max - min) + 4;
      hue *= 60;
      if (hue < 0) hue += 360;
      if (hue >= 245 && hue < 305) families.violet++;
      else if (hue >= 195 && hue < 245) families.blue++;
      else if (hue >= 20 && hue < 80) families.apricot++;
      else if (hue < 20 || hue >= 335) families.red++;
      else if (hue >= 150 && hue < 195) families.teal++;
      else families.neutral++;
    }
    const out = {};
    for (const key of Object.keys(families)) out[key] = +(families[key] / total * 100).toFixed(2);
    resolve(out);
  };
  img.src = "data:image/png;base64," + b64;
});
`;
