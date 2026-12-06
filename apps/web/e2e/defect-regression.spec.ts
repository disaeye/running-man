import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const EVIDENCE_DIR = path.resolve(__dirname, "../../../.omo/evidence/visual-audit-v1/b1-b7");
const TILE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function parseColorAlpha(raw: string): number {
  const slashMatch = /\/\s*([0-9.]+%?)\s*\)$/.exec(raw);
  if (slashMatch) {
    const v = slashMatch[1]!;
    return v.endsWith("%") ? Number.parseFloat(v) / 100 : Number.parseFloat(v);
  }
  const rgbaMatch = /^rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\)$/.exec(raw);
  return rgbaMatch ? Number.parseFloat(rgbaMatch[1]!) : 1;
}

async function applyTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  await page.addInitScript((selectedTheme) => {
    window.localStorage.setItem("rm.theme", selectedTheme);
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(selectedTheme);
  }, theme);
}

async function captureEvidence(page: Page, filename: string): Promise<void> {
  if (process.env.RECORD_DEFECT_EVIDENCE !== "1") return;
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  await page.screenshot({ path: path.join(EVIDENCE_DIR, filename) });
}

async function mockGpsActivity(page: Page): Promise<string[]> {
  const tileUrls: string[] = [];
  await page.route("**/tiles/**", (route) => {
    tileUrls.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "image/png", body: TILE_PNG });
  });
  const base = "2026-07-01T08:00:";
  const streams = [
    { sample_time: `${base}00Z`, metric_type: "heart_rate", value: 142, lat: 39.904, lon: 116.407, alt: 44 },
    { sample_time: `${base}10Z`, metric_type: "heart_rate", value: 152, lat: 39.908, lon: 116.412, alt: 48 },
    { sample_time: `${base}20Z`, metric_type: "heart_rate", value: 158, lat: 39.912, lon: 116.417, alt: 52 },
    { sample_time: `${base}00Z`, metric_type: "speed", value: 3.1, lat: 39.904, lon: 116.407, alt: 44 },
    { sample_time: `${base}10Z`, metric_type: "speed", value: 3.6, lat: 39.908, lon: 116.412, alt: 48 },
    { sample_time: `${base}20Z`, metric_type: "speed", value: 3.9, lat: 39.912, lon: 116.417, alt: 52 },
    { sample_time: `${base}00Z`, metric_type: "altitude", value: 44, lat: 39.904, lon: 116.407, alt: 44 },
    { sample_time: `${base}10Z`, metric_type: "altitude", value: 48, lat: 39.908, lon: 116.412, alt: 48 },
    { sample_time: `${base}20Z`, metric_type: "altitude", value: 52, lat: 39.912, lon: 116.417, alt: 52 },
  ];
  const fulfillJson = (pattern: string, body: unknown) =>
    page.route(pattern, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", headers: { "X-API-Version": "1" }, body: JSON.stringify(body) }),
    );
  await fulfillJson("**/api/v1/activities/activity-b-defect", {
    activity_id: "activity-b-defect", start_time: `${base}00Z`, sport: "Run",
    distance_m: 10000, duration_s: 2700, avg_hr: 151, max_hr: 171, avg_power: null, np: null,
    intensity_factor: null, tss: 78, icu_ctl: null, avg_cadence: 180, avg_speed: 3.7,
    elevation_gain_m: 40, calories: null, external_id: null, source: "intervals_icu",
    file_type: "fit", device_name: null, raw_data: null, has_hr: true, has_power: false,
    has_cadence: true, has_gps: true,
  });
  await fulfillJson("**/api/v1/activities/activity-b-defect/laps*", []);
  await fulfillJson("**/api/v1/activities/activity-b-defect/streams*", streams);
  await fulfillJson("**/api/v1/activities/activity-b-defect/analysis*", { laps: [], zone_residence: [], biomechanics: {} });
  return tileUrls;
}

test.describe("B1-B7 defect regression assertions", () => {
  test("B1 & B2: mobile bottom nav and strength dock stay opaque without active-tab underline @smoke", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const theme of ["light", "dark"] as const) {
      await applyTheme(page, theme);
      await page.goto("/", { waitUntil: "networkidle" });
      const nav = page.locator('[data-layout-token="mobile-nav"]');
      await expect(nav).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(200);
      const navCss = await nav.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { bg: cs.backgroundColor, blur: cs.backdropFilter };
      });
      expect(parseColorAlpha(navCss.bg), `${theme} bottom nav alpha`).toBeGreaterThanOrEqual(0.95);
      expect(navCss.blur).not.toBe("none");
      await captureEvidence(page, `b1-bottom-bar-${theme}.png`);
    }

    await applyTheme(page, "light");
    for (const route of ["/", "/training"]) {
      await page.goto(route, { waitUntil: "networkidle" });
      const activeTab = page.locator('[data-layout-token="mobile-nav"] a[aria-current="page"]');
      await expect(activeTab).toBeVisible();
      expect(await activeTab.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe("none");
    }

    await page.goto("/strength", { waitUntil: "networkidle" });
    const dock = page.getByTestId("strength-save-dock");
    await expect(dock).toBeVisible();
    const dockBg = await dock.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(parseColorAlpha(dockBg)).toBeGreaterThanOrEqual(0.95);
  });

  test("B3, B4 & B7: map theme tiles, gps-map-bg token, stream chart roles and speed ramp @smoke", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const theme of ["light", "dark"] as const) {
      await page.unrouteAll();
      const tileUrls = await mockGpsActivity(page);
      await applyTheme(page, theme);
      await page.goto("/activities/activity-b-defect", { waitUntil: "networkidle" });
      const map = page.getByTestId("gps-map");
      await expect(map).toBeVisible();
      await expect.poll(() => tileUrls.length).toBeGreaterThan(0);
      expect(tileUrls.every((url) => url.includes(`theme=${theme}`))).toBe(true);

      const bgProbe = await map.locator("> div").first().evaluate((el) => {
        const probe = document.createElement("span");
        probe.style.backgroundColor = "var(--color-gps-map-bg)";
        document.body.append(probe);
        const tokenBg = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return { actual: getComputedStyle(el).backgroundColor, token: tokenBg };
      });
      expect(bgProbe.actual).toBe(bgProbe.token);
      await captureEvidence(page, `b3-map-${theme}.png`);

      if (theme === "light") {
        expect(await page.getByTestId("stream-chart-pace").locator("svg path").nth(1).getAttribute("stroke")).toBe("var(--color-chart-pace)");
        expect(await page.getByTestId("stream-chart-hr").locator("svg path").nth(1).getAttribute("stroke")).toBe("var(--color-chart-heart-rate)");
        expect(await page.getByTestId("stream-chart-altitude").locator("svg path").nth(1).getAttribute("stroke")).toBe("var(--color-chart-altitude)");
        const segStyles = await map.locator("svg polyline[style]").evaluateAll((els) => els.map((e) => e.getAttribute("style") ?? ""));
        expect(segStyles.length).toBeGreaterThan(0);
        for (const s of segStyles) {
          expect(s).toContain("--color-chart-ramp-");
          expect(s).not.toMatch(/--color-(?:error|hr-rest|recovery-poor)/);
        }
      }
    }
  });

  test("B5 & B6: indicatorTone dot renders and SVG text effective font size >= 11px @smoke", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await applyTheme(page, "light");

    await page.goto("/analysis", { waitUntil: "networkidle" });
    const dots = page.locator("h2 span.bg-chart-load");
    await expect(dots.first()).toBeVisible();
    expect(await dots.count()).toBeGreaterThanOrEqual(2);
    const dotBox = await dots.first().boundingBox();
    expect(dotBox?.width).toBeGreaterThanOrEqual(5);
    expect(dotBox?.height).toBeGreaterThanOrEqual(5);

    await page.goto("/me", { waitUntil: "networkidle" });
    await expect(page.getByTestId("profile-pb-grid")).toBeVisible();
    const svgTextSizes = await page.evaluate(() =>
      Array.from(document.querySelectorAll<SVGTextElement>("svg text")).flatMap((node) => {
        const svg = node.ownerSVGElement;
        const rect = svg?.getBoundingClientRect();
        const vb = svg?.viewBox.baseVal;
        if (!rect || !rect.width || !vb || !vb.width) return [];
        const raw = Number.parseFloat(node.getAttribute("font-size") || getComputedStyle(node).fontSize || "0");
        return [{ text: (node.textContent ?? "").trim(), effectivePx: +(raw * (rect.width / vb.width)).toFixed(2) }];
      }),
    );
    expect(svgTextSizes.length).toBeGreaterThan(0);
    for (const item of svgTextSizes) {
      expect(item.effectivePx, `SVG text "${item.text}" effective px`).toBeGreaterThanOrEqual(11);
    }
  });

  test("/me hero has a human conclusion and a 40px display metric @smoke", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await applyTheme(page, "light");
    await page.goto("/me", { waitUntil: "networkidle" });

    const conclusion = page.getByTestId("me-hero-conclusion");
    await expect(conclusion).toBeVisible();
    await expect(conclusion).toContainText(/你|开始记录/);
    await expect(conclusion).toContainText(/[。]/);

    const metric = page.getByTestId("me-hero-metric");
    await expect(metric).toBeVisible();
    await expect.poll(() => metric.evaluate((el) => getComputedStyle(el).fontSize)).toBe("40px");
    await expect(metric).toContainText(/\d+|未记录/);
  });

  test("strain readings use data ink, not the brand-interactive violet @smoke", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await applyTheme(page, "light");
    await page.goto("/", { waitUntil: "networkidle" });

    const colors = await page.evaluate(() => {
      const metric = document.querySelector('[aria-label="当前核心状态指标"] > div:first-child span.num');
      if (!metric) return null;
      const probe = document.createElement("span");
      probe.style.color = "var(--color-text-primary)";
      document.body.append(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      return { actual: getComputedStyle(metric).color, expected };
    });
    expect(colors, "the VDOT reading must exist").not.toBeNull();
    expect(colors!.actual, "VDOT is a non-interactive data reading, not a brand link").toBe(colors!.expected);
  });

  test("read-only gauges are ticks, not slider thumbs (P3-3 / D8) @smoke", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await applyTheme(page, "light");
    await page.goto("/", { waitUntil: "networkidle" });

    // The 2×2 personal corridors are `role="img"`: they are readings, not
    // controls. A round knob with a white ring is exactly what an iOS slider
    // looks like, and a reader tries to drag it. The marker must therefore be a
    // thin vertical tick crossing the track, like `LinearGauge`.
    const markers = await page.evaluate(() => {
      const found: { width: number; height: number; radius: number; shadow: string; label: string }[] = [];
      for (const cell of document.querySelectorAll('[data-corridor]')) {
        for (const span of Array.from(cell.querySelectorAll("span"))) {
          const inline = span.getAttribute("style") ?? "";
          if (inline.includes("width")) continue; // the safety band, not the marker
          if (!inline.includes("left")) continue;
          if (!span.className.includes("top-1/2")) continue; // skip decorative dots
          const cs = getComputedStyle(span);
          const box = span.getBoundingClientRect();
          found.push({
            width: Math.round(box.width),
            height: Math.round(box.height),
            radius: parseFloat(cs.borderTopLeftRadius) || 0,
            shadow: cs.boxShadow,
            label: cell.getAttribute("data-corridor") ?? "",
          });
        }
      }
      return found;
    });

    expect(markers.length, "corridor markers rendered").toBeGreaterThan(0);
    for (const marker of markers) {
      expect(marker.width, `${marker.label} marker is a tick, not a thumb`).toBeLessThanOrEqual(3);
      expect(marker.height, `${marker.label} marker crosses the track`).toBeGreaterThanOrEqual(12);
      expect(marker.shadow, `${marker.label} marker has no slider ring`).toBe("none");
    }
    await captureEvidence(page, "p3-3-readonly-gauges-tick.png");
  });
});
