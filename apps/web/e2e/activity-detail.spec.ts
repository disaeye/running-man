import { test, expect, type Page } from "@playwright/test";
import type { ActivityDetail, StreamPoint } from "../shared/types/activity";
import { findRunWithPace } from "./activity-data";

const activityBase: Omit<ActivityDetail, "has_gps"> = {
  activity_id: "activity-gps",
  start_time: "2026-07-01T08:00:00Z",
  sport: "Run",
  distance_m: 10000,
  duration_s: 2700,
  avg_hr: 150,
  max_hr: 170,
  avg_power: null,
  np: null,
  intensity_factor: null,
  tss: 80,
  icu_ctl: null,
  avg_cadence: 180,
  avg_speed: 3.7,
  elevation_gain_m: 50,
  calories: null,
  external_id: null,
  source: "intervals_icu",
  file_type: "fit",
  device_name: null,
  raw_data: null,
  has_hr: true,
  has_power: false,
  has_cadence: true,
};

function metadataRow(index: number, lat: number | null, lon: number | null): StreamPoint {
  return {
    sample_time: new Date(Date.UTC(2026, 6, 1, 8, 0, index)).toISOString(),
    metric_type: "heart_rate",
    value: 140 + index,
    lat,
    lon,
    alt: 20 + index,
  };
}

async function mockActivityDetail(page: Page, hasGps: boolean, streams: readonly StreamPoint[]): Promise<void> {
  const fulfillJson = (pattern: string, body: unknown) =>
    page.route(pattern, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", headers: { "X-API-Version": "1" }, body: JSON.stringify(body) }),
    );
  await fulfillJson("**/api/v1/activities/activity-gps", { ...activityBase, has_gps: hasGps });
  await fulfillJson("**/api/v1/activities/activity-gps/laps*", []);
  await fulfillJson("**/api/v1/activities/activity-gps/streams*", streams);
  await fulfillJson("**/api/v1/activities/activity-gps/analysis*", { laps: [], hr_zones: null, power_curve: [] });
}

test.describe("activity workflow", () => {
  test("renders activities list view", async ({ page }) => {
    await page.goto("/training?view=log");
    await expect(page).toHaveURL(/\/training\?view=log/);
    await expect(page.locator('[data-shell-region="main"] h1')).toHaveText("训练");
    await expect(page.getByTestId("calendar-view-switch")).toBeVisible();
    await expect(page.getByLabel("搜索训练名称")).toBeVisible();

    await expect(page.getByRole("status")).not.toBeVisible({ timeout: 15000 });
  });

  test("navigates to activity detail when clicking an activity @smoke", async ({
    page,
  }) => {
    await page.goto("/training?view=log");
    await expect(page).toHaveURL(/\/training\?view=log/);

    // 取列表里第一条活动：数据来自真实库，活动名称不是固定的。
    const activityLink = page.locator('[data-testid="activity-table"] a[href*="/activities/"]').first();
    await expect(activityLink).toBeVisible({ timeout: 15000 });
    await activityLink.click();
    await page.waitForURL(/\/activities\//);

    await expect(page.getByTestId("activity-detail-page")).toBeVisible({ timeout: 10000 });
  });

  test("renders a stored course expression and quality metrics for a real run", async ({ page }) => {
    const response = await page.request.get("/api/v1/activities/classifications");
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.activity_count).toBeGreaterThan(0);
    const first = body.results[0];
    const activityId = first.session_classification.activity_id as string;
    const displayLine = first.session_classification.display_line as string;
    expect(activityId.length).toBeGreaterThan(0);
    expect(displayLine.length).toBeGreaterThan(0);

    await page.goto(`/activities/${activityId}`);
    await expect(page.getByTestId("activity-detail-page")).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("session-classification-panel")).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("session-display-line")).toContainText(
      displayLine.slice(0, 12),
      { timeout: 15000 },
    );
    await page.getByTestId("session-classification-disclosure").getByRole("button").first().click();
    await expect(page.getByTestId("session-quality-metrics")).toContainText("判断依据");
    await expect(page.getByTestId("session-quality-metrics")).toContainText("把握程度");
    await expect(page.getByTestId("session-quality-metrics")).toContainText("配速稳定度");
  });

  test("shows stored classification in the training archive", async ({ page }) => {
    const response = await page.request.get("/api/v1/activities/classifications");
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.activity_count).toBeGreaterThan(0);

    await page.goto("/training?view=log");
    const table = page.getByTestId("activity-table");
    await expect(table).toBeVisible({ timeout: 15000 });
    await expect(table.getByTestId("activity-table-classification").first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("session-quality-metrics")).toHaveCount(0);
  });

  test("shows filter controls on activities log view", async ({ page }) => {
    await page.goto("/training?view=log");

    await expect(page.getByRole("status")).not.toBeVisible({
      timeout: 15000,
    });

    await expect(page.getByRole("searchbox", { name: "搜索训练名称" })).toBeVisible();
    await expect(page.getByRole("button", { name: "GPS", exact: true })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "活动类型" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "训练强度" })).toBeVisible();

    const typeSelect = page.getByRole("combobox", { name: "活动类型" });
    await expect
      .poll(async () => typeSelect.locator("option").allInnerTexts(), { timeout: 15000 })
      .toEqual([
      "全部类型",
      "跑步",
      "室内跑步",
      "力量训练",
      "健身",
    ]);
  });

  test("filters live in the URL so a filtered view can be shared", async ({ page }) => {
    await page.goto("/training?view=log");
    await expect(page.getByRole("status")).not.toBeVisible({ timeout: 15000 });

    await page.getByRole("button", { name: "GPS", exact: true }).click();
    await expect(page).toHaveURL(/[?&]gps=1/);

    await page.getByRole("searchbox", { name: "搜索训练名称" }).fill("间歇");
    await expect(page).toHaveURL(/[?&]q=/);

    await page.goto("/training?view=log&intensity=hard");
    await expect(page.getByRole("combobox", { name: "训练强度" })).toHaveValue("hard");
    await expect(page).toHaveURL(/intensity=hard/);
  });

  test("analysis and laps start in the same wave as the activity", async ({ page }) => {
    const starts: Record<string, number> = {};
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/v1/activities/activity-gps")) {
        starts[url.pathname] ??= Date.now();
      }
    });

    await mockActivityDetail(page, true, [metadataRow(0, 35, 139)]);
    await page.goto("/activities/activity-gps", { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);

    const detail = starts["/api/v1/activities/activity-gps"];
    expect(detail, "activity detail request missing").toBeDefined();
    for (const suffix of ["/streams", "/analysis", "/laps"]) {
      const at = starts[`/api/v1/activities/activity-gps${suffix}`];
      expect(at, `${suffix} request missing`).toBeDefined();
      expect(Math.abs((at ?? 0) - (detail ?? 0)), `${suffix} started a wave late`).toBeLessThan(300);
    }
  });

  test("运动流横轴使用活动有效训练时长", async ({ page }) => {
    await mockActivityDetail(page, false, [
      { ...metadataRow(0, null, null), metric_type: "speed", value: 3 },
      { ...metadataRow(60, null, null), metric_type: "speed", value: 3 },
      { ...metadataRow(3600, null, null), metric_type: "speed", value: 3 },
    ]);

    await page.goto("/activities/activity-gps");

    await expect(page.getByText("45:00", { exact: true })).toBeVisible();
    await expect(page.getByText("1:00:00", { exact: true })).toHaveCount(0);
    await expect(page.getByText("按活动记录的有效训练时长展示")).toBeVisible();
  });

  test("鼠标和触摸都能读取运动流对应时刻", async ({ page }) => {
    await page.goto(`/activities/${await findRunWithPace(page.request)}`);
    const chart = page.getByTestId("stream-chart-pace").locator("[data-chart-stream-surface]");
    await chart.scrollIntoViewIfNeeded();
    const box = await chart.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await expect(chart.locator("path").nth(1)).toHaveCSS("stroke", /oklch|lab/);
    const before = await page.getByTestId("stream-chart-pace").innerText();
    await chart.dispatchEvent("pointermove", { pointerType: "mouse", bubbles: true, clientX: box.x + box.width * 0.4, clientY: box.y + 20 });
    await expect.poll(() => page.getByTestId("stream-chart-pace").innerText()).not.toBe(before);
    await expect(chart.locator("circle")).toHaveAttribute("fill", "var(--color-chart-pace)");
    const mouseText = await page.getByTestId("stream-chart-pace").innerText();
    await chart.dispatchEvent("pointerdown", { pointerType: "touch", pointerId: 1, bubbles: true, clientX: box.x + box.width * 0.6, clientY: box.y + 20 });
    await chart.dispatchEvent("pointermove", { pointerType: "touch", pointerId: 1, bubbles: true, clientX: box.x + box.width * 0.7, clientY: box.y + 20 });
    await expect.poll(() => page.getByTestId("stream-chart-pace").innerText()).not.toBe(mouseText);
    await chart.dispatchEvent("pointerup", { pointerType: "touch", pointerId: 1, bubbles: true, clientX: box.x + box.width * 0.7, clientY: box.y + 20 });
    await expect(page.getByRole("button", { name: "关闭配速选定读数" })).toBeVisible();
    await page.getByRole("button", { name: "关闭配速选定读数" }).click();
    await expect(page.getByTestId("stream-chart-pace")).toContainText("均 ");
  });

  test("点击分段定位共享运动流读数", async ({ page }) => {
    await page.goto(`/activities/${await findRunWithPace(page.request)}`);
    const perKilometer = page.getByRole("tab", { name: "每公里" });
    await expect(page.getByTestId("activity-splits")).toBeVisible();
    if (await perKilometer.isVisible()) await perKilometer.click();
    await page.getByRole("button", { name: "查看第 1 段运动流" }).click();
    await expect(page.getByTestId("stream-chart-pace").locator("circle")).toBeVisible();
    await expect(page.getByRole("button", { name: "关闭配速选定读数" })).toBeVisible();
  });

  test("renders GPS map when valid metadata lat/lon rows exist", async ({ page }) => {
    await mockActivityDetail(page, true, [
      metadataRow(0, 35, 139),
      metadataRow(1, 35.1, 139.1),
      metadataRow(2, 35.2, 139.2),
    ]);

    await page.goto("/activities/activity-gps");

    await expect(page.getByTestId("gps-map")).toBeVisible();
    await expect(page.getByTestId("gps-track-polyline")).toBeVisible();
    await expect(page.getByTestId("gps-empty-state")).toHaveCount(0);
    await expect(page.getByText("此活动无 GPS 数据")).toHaveCount(0);
    await page.getByTestId("activity-admin-menu").click();
    await expect(page.getByTestId("availability-GPS 轨迹")).toHaveAttribute("data-state", "available");
  });

  test("renders empty GPS state without a map when no GPS is available", async ({ page }) => {
    await mockActivityDetail(page, false, [metadataRow(0, null, null)]);

    await page.goto("/activities/activity-gps");

    await expect(page.getByTestId("gps-empty-state")).toBeVisible();
    await expect(page.getByTestId("gps-map")).toHaveCount(0);
    await page.getByTestId("activity-admin-menu").click();
    await expect(page.getByTestId("availability-GPS 轨迹")).toHaveAttribute("data-state", "missing");
  });

  test("renders partial GPS state for backend-flagged invalid coordinates", async ({ page }) => {
    await mockActivityDetail(page, true, [
      metadataRow(0, 35, 139),
      metadataRow(1, 91, 139.1),
      metadataRow(2, 35.2, 181),
    ]);

    await page.goto("/activities/activity-gps");

    await expect(page.getByTestId("gps-partial-state")).toBeVisible();
    await expect(page.getByTestId("gps-map")).toHaveCount(0);
    await page.getByTestId("activity-admin-menu").click();
    await expect(page.getByTestId("availability-GPS 轨迹")).toHaveAttribute("data-state", "missing");
  });
});
