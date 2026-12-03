import { expect, test } from "@playwright/test";
import { mockDashboard } from "./ux-dashboard-mocks";

const headers = { "X-API-Version": "1" };

for (const { actual, planned, expected } of [
  { actual: 100, planned: null, expected: "100 / 未记录 TSS" },
  { actual: null, planned: 100, expected: "未记录 / 100 TSS" },
  { actual: 0, planned: 100, expected: "0 / 100 TSS" },
]) {
  test(`load comparison distinguishes missing from zero: ${expected}`, async ({ page }) => {
    await mockDashboard(page);
    await page.route("**/api/v1/insights/plan-quality?*", (route) => route.fulfill({ headers, json: {
      grade: "C", score: 40, message: "", strengths: [], risks: [], recommendations: [], concerns: [],
      weekly_tss: 100, target_tss: 100, key_sessions_completed: 1, key_sessions_total: 2,
      load_comparison: { actual_tss: actual, planned_tss: planned },
    } }));
    await page.goto("/analysis?tab=load&from=2026-11-01&to=2026-11-07");
    const card = page.getByTestId("plan-execution-comparison");
    await expect(card.getByText(expected, { exact: true })).toBeVisible();
    const complete = actual !== null && planned !== null;
    await expect(card.locator("[data-comparison-bars]")).toHaveCount(complete ? 2 : 1);
    await expect(card.getByText(/计划负荷的/)).toHaveCount(complete ? 1 : 0);
    if (complete) await expect(card.getByText("计划负荷的 0%")).toBeVisible();
  });
}

test("historical zone shares are not labeled with current bpm boundaries", async ({ page }) => {
  await mockDashboard(page);
  await page.route("**/api/v1/insights/intensity-distribution?*", (route) => route.fulfill({ headers, json: [{
    bucket: "2026-11-02", zone_seconds: [120, 60, 30, 20, 10], by_zone: {}, distribution_type: "pyramidal",
  }] }));
  await page.route("**/api/v1/insights/zones*", (route) => route.fulfill({ headers, json: {
    hr_max: 198, hr_scheme: "hrmax", hr_scheme_label: "HRmax", hr_zones: [{
      zone: "Z1", label: "恢复", min_value: 0, max_value: 177,
    }],
  } }));
  await page.goto("/analysis?tab=load&from=2026-11-01&to=2026-11-07");
  const donut = page.getByRole("img", { name: "心率五区强度分布" });
  await expect(donut).toBeVisible();
  await expect(page.getByText("按有连续心率采样的时段统计")).toBeVisible();
  await expect(page.getByText("Z1 恢复")).toBeVisible();
  await expect(donut.getByText("75%", { exact: true })).toBeVisible();
  await expect(page.getByText(/低强度 Z1–Z2/)).toHaveCount(0);
  await expect(page.getByText("0–177", { exact: true })).toHaveCount(0);
});

for (const [width, height] of [[390, 844], [1280, 800]] as const) {
  test(`load status reports ACWR and TSB only on their rails at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockDashboard(page);
    await page.route("**/api/v1/pmc?*", (route) => route.fulfill({ headers, json: [{
      day: "2026-11-04", ctl: 24.5, atl: 31.7, tsb: -7.2, tss: 40, acwr: 1.17,
    }] }));
    await page.goto("/analysis?tab=load&from=2026-11-01&to=2026-11-07");
    const status = page.getByTestId("analysis-load-status");
    for (const value of ["1.17", "-7.2"]) {
      await expect(status.getByText(value, { exact: true })).toHaveCount(1);
    }
    await expect(status.getByRole("img", { name: /ACWR 安全走廊刻度/ })).toBeVisible();
    await expect(status.getByRole("img", { name: /TSB 区间刻度/ })).toBeVisible();
  });
}

test("no sampled time does not render a zero-percent heart-rate chart", async ({ page }) => {
  await mockDashboard(page);
  await page.route("**/api/v1/insights/intensity-distribution?*", (route) => route.fulfill({ headers, json: [] }));
  await page.goto("/analysis?tab=load&from=2026-11-01&to=2026-11-07");
  await expect(page.getByText("所选时段暂无连续心率采样")).toBeVisible();
  await expect(page.getByRole("img", { name: "心率五区强度分布" })).toHaveCount(0);
  await expect(page.getByText(/低强度 Z1–Z2/)).toHaveCount(0);
});
