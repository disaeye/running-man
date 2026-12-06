import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { expectAuthenticatedPage } from "./auth-login";
import { PRODUCT_ROUTE_MATRIX } from "./product-route-matrix";

interface VisualRoute {
  readonly path: string;
  readonly name: string;
}

const PUBLIC_ROUTES: readonly VisualRoute[] = PRODUCT_ROUTE_MATRIX
  .filter((entry) => entry.routeKind === "public" && entry.aliasOf === undefined)
  .map((entry) => ({ path: entry.path, name: entry.evidenceName }));

const DASHBOARD_ROUTES: readonly VisualRoute[] = PRODUCT_ROUTE_MATRIX
  .filter(
    (entry) =>
      (entry.routeKind === "dashboard" || entry.routeKind === "settings") &&
      entry.aliasOf === undefined,
  )
  .map((entry) => ({ path: entry.path, name: entry.evidenceName }));

interface ConsoleHealth {
  readonly errors: readonly string[];
  readonly failedStaticUrls: readonly string[];
}

function themeFromProject(projectName: string): "light" | "dark" {
  return projectName.endsWith("-light") ? "light" : "dark";
}

function viewportWidthFromProject(projectName: string): number {
  if (projectName.includes("mobile")) return 375;
  if (projectName.includes("tablet")) return 768;
  return 1280;
}

async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  await page.addInitScript((selectedTheme) => {
    window.localStorage.setItem("rm.theme", selectedTheme);
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(selectedTheme);
  }, theme);
}

async function collectConsoleHealth(page: Page): Promise<ConsoleHealth> {
  const errors: string[] = [];
  const failedStaticUrls: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const location = msg.location();
      // Next.js emits a benign 404 console entry for its internal
      // /_not-found route when a URL has no match; not an app defect.
      if (location.url.includes("/_not-found")) return;
      errors.push(`${msg.text()} @ ${location.url}`);
    }
  });
  page.on("response", (response) => {
    const url = response.url();
    if (response.status() >= 400 && /\/_next\/static|\.js($|\?)/u.test(url)) {
      failedStaticUrls.push(`${response.status()} ${url}`);
    }
  });
  return { errors, failedStaticUrls };
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    overflow.scrollWidth,
    `scrollWidth (${overflow.scrollWidth}) must be <= innerWidth (${overflow.innerWidth})`,
  ).toBeLessThanOrEqual(overflow.innerWidth);
}

async function assertBottomNavClearance(
  page: Page,
  viewportWidth: number,
): Promise<void> {
  if (viewportWidth >= 768) return;
  const nav = page.locator('[data-layout-token="mobile-nav"]');
  if ((await nav.count()) === 0) return;
  const main = page.locator('[data-shell-region="main"]');
  if ((await main.count()) === 0) return;
  const sentinel = page.getByTestId("content-end-sentinel");
  if ((await sentinel.count()) === 0) return;
  await main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  // `.shell-main` sets only `overflow-x`, so the page itself is the scroll
  // container. Scroll the window too, then re-measure until the sentinel stops
  // moving: a chart that finishes laying out after the scroll would otherwise
  // leave the sentinel below the fold and report a phantom overlap.
  let sentinelBottom = 0;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(250);
    sentinelBottom = await sentinel.evaluate((el) => el.getBoundingClientRect().bottom);
    if (sentinelBottom <= (await nav.evaluate((el) => el.getBoundingClientRect().top)) + 1) break;
  }
  const navTop = await nav.evaluate((el) => el.getBoundingClientRect().top);
  expect(sentinelBottom, "content-end sentinel must not overlap mobile nav").toBeLessThanOrEqual(navTop + 1);
}

async function captureRoute(
  page: Page,
  testInfo: TestInfo,
  route: VisualRoute,
  viewportWidth: number,
): Promise<void> {
  const health = await collectConsoleHealth(page);
  // A baseline cannot contain a relative timestamp: "最近一次同步 · 26 分钟前"
  // became "27 分钟前" between two runs of the same build and failed the
  // comparison, which is flake, not regression. Freezing `Date` (timers keep
  // running) makes every time-derived label — "N 分钟前", "今天", week ranges —
  // deterministic, so a diff means the layout or colour actually changed.
  await page.clock.setFixedTime(new Date("2026-12-05T12:00:00Z"));
  await page.goto(route.path, { waitUntil: "networkidle" });
  await expect(page.locator("body")).toBeVisible();
  // `networkidle` resolves before a client component's SWR fetch settles, so a
  // capture taken here can be the empty skeleton. Wait for the page to stop
  // growing, otherwise the baseline records a shorter page than the real one.
  await page.waitForFunction(() => {
    const h = document.documentElement.scrollHeight;
    const w = window as unknown as { __settledHeight?: number; __settledAt?: number };
    if (w.__settledHeight === h) {
      w.__settledAt = (w.__settledAt ?? 0) + 1;
    } else {
      w.__settledHeight = h;
      w.__settledAt = 0;
    }
    return (w.__settledAt ?? 0) >= 3;
  }, undefined, { timeout: 15_000 }).catch(() => undefined);
  await assertNoHorizontalOverflow(page);
  await assertBottomNavClearance(page, viewportWidth);
  await assertUxContract(page, health);
  await expect(page).toHaveScreenshot([route.name, "page.png"], {
    animations: "disabled",
    fullPage: true,
    threshold: 0.2,
    timeout: 30_000,
  });
  expect(health.failedStaticUrls, `failed static resources: ${health.failedStaticUrls.join(", ")}`).toEqual([]);
  testInfo.annotations.push({ type: "baseline", description: route.path });
}

/**
 * UX contract gate (极致用户体验): every captured surface must have
 *  - zero console errors,
 *  - tap targets ≥ 40px tall for interactive controls (buttons, selects,
 *    inputs; inline text links are excluded by design),
 *  - WCAG contrast floors on the core text tokens in the active theme.
 */
async function assertUxContract(page: Page, health: ConsoleHealth): Promise<void> {
  expect(health.errors, `console errors: ${health.errors.join("; ")}`).toEqual([]);

  const smallTargets = await page.evaluate(() => {
    const viol: Array<{ tag: string; label: string; height: number }> = [];
    for (const el of document.querySelectorAll('button, [role="button"], [role="combobox"], select, input')) {
      if (el.hasAttribute("disabled")) continue;
      const rect = (el as HTMLElement).getBoundingClientRect();
      if (rect.height === 0) continue; // hidden / display:none
      if (rect.height < 40) {
        const label =
          el.getAttribute("aria-label") ||
          el.getAttribute("name") ||
          (el.textContent ?? "").trim().slice(0, 24) ||
          el.tagName;
        viol.push({ tag: el.tagName, label, height: Math.round(rect.height) });
      }
    }
    return viol;
  });
  expect(
    smallTargets,
    `touch targets <40px tall: ${JSON.stringify(smallTargets)}`,
  ).toEqual([]);

  const tokens = await page.evaluate(() => {
    // The tokens are authored in oklch() and Chromium computes them to lab(),
    // neither of which a hex/rgb parser can read. Paint each token onto a 1px
    // canvas and read the sRGB bytes back, so the ratio below never depends on
    // the colour syntax the browser happens to emit.
    const toSrgb = (name: string): [number, number, number] => {
      const probe = document.createElement("span");
      probe.style.color = `var(${name})`;
      document.body.append(probe);
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return [0, 0, 0];
      ctx.fillStyle = getComputedStyle(probe).color;
      ctx.fillRect(0, 0, 1, 1);
      probe.remove();
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return [r ?? 0, g ?? 0, b ?? 0];
    };
    return {
      primary: toSrgb("--color-text-primary"),
      secondary: toSrgb("--color-text-secondary"),
      card: toSrgb("--color-surface-card"),
    };
  });
  expect(contrastRatio(tokens.primary, tokens.card), "text-primary vs surface-card").toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(tokens.secondary, tokens.card), "text-secondary vs surface-card").toBeGreaterThanOrEqual(3.5);
}

/** WCAG relative-luminance contrast ratio for 0–255 sRGB triples. */
function contrastRatio(a: readonly number[], b: readonly number[]): number {
  const luminance = (color: readonly number[]): number => {
    const linear = color.map((v) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0);
  };
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

test.describe("visual regression baseline", () => {
  for (const route of PUBLIC_ROUTES) {
    test(`captures ${route.name}`, async ({ page, context }, testInfo) => {
      const theme = themeFromProject(testInfo.project.name);
      const width = viewportWidthFromProject(testInfo.project.name);
      // The visual projects carry the QA storage state, so `/login` would
      // redirect to the dashboard and the capture would be the wrong surface.
      // A public route has to be captured signed out.
      await context.clearCookies();
      await setTheme(page, theme);
      await captureRoute(page, testInfo, route, width);
    });
  }

  for (const route of DASHBOARD_ROUTES) {
    test(`captures ${route.name}`, async ({ page }, testInfo) => {
      const theme = themeFromProject(testInfo.project.name);
      const width = viewportWidthFromProject(testInfo.project.name);
      await setTheme(page, theme);
      await expectAuthenticatedPage(page);
      await captureRoute(page, testInfo, route, width);
    });
  }

  // A "latest activity" capture cannot be a baseline: it renders whatever the
  // newest row in the live database is, so the same build diffs against itself
  // after a sync. It was recorded for six projects and then drifted purely by
  // data. Activity detail is still covered — `activity-detail.spec.ts` asserts
  // it against fixtures, which is where reproducibility belongs.
});
