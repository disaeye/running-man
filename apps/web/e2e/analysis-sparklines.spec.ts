import { expect, test } from "@playwright/test";
import { mockDashboard } from "./ux-dashboard-mocks";

const headers = { "X-API-Version": "1" };
const dates = "from=2026-11-01&to=2026-11-07";

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`analysis inlines only recorded trends in the selected range at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await mockDashboard(page);
    await page.route("**/api/v1/athletes/me/thresholds*", (route) => route.fulfill({ headers, json: [
      { effective_from: "2026-10-31", lthr: 165 },
      { effective_from: "2026-11-02", threshold_pace: 280, lthr: null },
      { effective_from: "2026-11-04", threshold_pace: 270, lthr: 172 },
      { effective_from: "2026-11-06", threshold_pace: 260 },
    ] }));
    await page.route("**/api/v1/metrics/series/batch?*", (route) => route.fulfill({ headers, json: {
      grain: "daily",
      series: [
        { metric: "hrv", points: [{ period: "2026-11-02", value: 65 }, { period: "2026-11-05", value: 71 }] },
        { metric: "weight", points: [{ period: "2026-11-05", value: 68.3 }] },
      ],
    } }));

    await page.goto(`/analysis?tab=performance&${dates}`);
    const performance = page.getByTestId("analysis-performance");
    const pace = performance.locator('[data-sparkline-chart][aria-label="所选时段的阈值配速走势，越高越快"]');
    await expect(pace.locator("polyline")).toHaveAttribute("points", "2.0,20.0 38.0,12.0 74.0,4.0");
    const noHeartRate = performance.locator('[data-sparkline-chart][aria-label="所选时段的阈值心率走势：暂无足够数据"]');
    await expect(noHeartRate).toBeVisible();
    await expect(noHeartRate.locator("polyline")).toHaveCount(0);
    await expect(noHeartRate.locator("xpath=ancestor::figure").getByTestId("chart-data-summary-toggle")).toBeVisible();

    await page.goto(`/analysis?tab=body&${dates}`);
    const body = page.getByTestId("analysis-body");
    const hrv = body.locator('[data-sparkline-chart][aria-label="最新 HRV走势"]');
    await expect(hrv.locator("polyline")).toHaveAttribute("points", "2.0,20.0 74.0,4.0");
    const noWeight = body.locator('[data-sparkline-chart][aria-label="最新体重走势：暂无足够数据"]');
    await expect(noWeight).toBeVisible();
    await expect(noWeight.locator("polyline")).toHaveCount(0);
    await expect(noWeight.locator("xpath=ancestor::figure").getByTestId("chart-data-summary-toggle")).toBeVisible();
  });
}
