import { expect, test } from "@playwright/test";
import { mockDashboard } from "./ux-dashboard-mocks";

const headers = { "X-API-Version": "1" };

test("unrelated strength work does not fill running completion rings or replace actual zero", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockDashboard(page);
  const date = (day: number) => `2026-11-0${day}T08:00:00Z`;
  await page.route("**/api/v1/calendar?*", (route) => route.fulfill({ headers, json: [2, 3].map((day) => ({
    event_id: `run-${day}`, category: "workout", status: "planned", sport_type: "Run",
    start_time: date(day), predicted_distance_m: 5000, predicted_tss: 50,
    workout_prescription: { type: "easy", duration_min: 25, segments: [] },
  })) }));
  await page.route("**/api/v1/activities?*", (route) => route.fulfill({ headers, json: [
    { activity_id: "gym-zero", name: "力量训练", sport: "Workout", start_time: date(2), duration_s: 2880, tss: 0 },
    { activity_id: "gym-missing", name: "力量训练", sport: "Workout", start_time: date(3), duration_s: 0, tss: null },
  ] }));
  await page.goto("/training?date=2026-11-04");
  const summary = page.getByTestId("training-period-summary");
  const ring = summary.getByRole("img", { name: "完成度：距离 0%，时长 0%" });
  await expect(ring).toBeVisible();
  await expect(ring.locator("circle[pathLength]")).toHaveCount(0);
  const zero = page.getByTestId("plan-week-day-2026-11-02");
  const missing = page.getByTestId("plan-week-day-2026-11-03");
  await expect(zero.getByText("未完成", { exact: true })).toBeVisible();
  await expect(missing.getByText("未完成", { exact: true })).toBeVisible();
  await expect(zero.getByRole("img", { name: "实绩 TSS 0" }).locator("span")).toHaveCSS("width", "8px");
  await expect(missing.getByRole("img", { name: "实绩 负荷缺测" }).locator("span")).toHaveCSS("border-top-style", "dashed");
  await expect(summary.getByText("本周最高 0", { exact: true })).toBeVisible();
});

for (const [width, height] of [[390, 844], [1280, 800]] as const) {
  test(`no-GPS strength shows a sport color strip in week and log at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockDashboard(page);
    await page.route("**/api/v1/calendar?*", (route) => route.fulfill({ headers, json: [] }));
    await page.route("**/api/v1/activities?*", (route) => route.fulfill({ headers, json: [
      { activity_id: "gym", name: "无轨迹力量测试", sport: "Workout", start_time: "2026-11-03T08:00:00Z", duration_s: 1500, tss: 12 },
    ] }));
    const check = async (row: import("@playwright/test").Locator) => {
      const strip = row.locator("[data-sport-color-strip]:visible");
      await expect(strip).toBeVisible();
      await expect(strip).toHaveAttribute("title", "未记录 GPS 轨迹");
      await expect(strip.locator("span")).toHaveCSS("background-color", await strip.evaluate((node) => {
        const probe = document.createElement("span");
        probe.style.color = "var(--color-sport-workout)";
        node.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      }));
      await expect(row.locator("[data-route-thumbnail]")).toHaveCount(0);
    };
    await page.goto("/training?date=2026-11-04");
    await check(page.getByTestId("week-activity-gym"));
    await page.goto("/training?view=log&from=2026-11-02&to=2026-11-08");
    await check(page.getByTestId("activity-table"));
  });

  test(`only linked activity measurements fill weekly rings at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockDashboard(page);
    const start = "2026-11-03T08:00:00Z";
    const plan = {
      category: "workout", sport_type: "Run", start_time: start,
      predicted_distance_m: 5000, predicted_tss: 50,
      workout_prescription: { type: "easy", duration_min: 25, segments: [] },
      done: true, completed_distance_m: 5000, completed_duration_s: 1500,
    };
    let linkedPlan = { ...plan, event_id: "linked-run", linked_activity_id: "run" as string | null, start_time: "2026-11-04T08:00:00Z" };
    await page.route("**/api/v1/calendar?*", (route) => route.fulfill({ headers, json: [
      { ...plan, event_id: "unbound-run", done: false, start_time: "2026-11-02T08:00:00Z" },
      { ...plan, event_id: "missing-activity", linked_activity_id: "missing" },
      linkedPlan,
      { ...plan, event_id: "duplicate-link", linked_activity_id: "run", start_time: "2026-11-05T08:00:00Z" },
    ] }));
    await page.route("**/api/v1/calendar/linked-run", (route) => {
      expect(route.request().method()).toBe("PUT");
      expect(route.request().postDataJSON()).toEqual({ linked_activity_id: null, done: false, status: "planned" });
      linkedPlan = { ...linkedPlan, linked_activity_id: null, done: false };
      return route.fulfill({ headers, json: { ...linkedPlan, status: "planned" } });
    });
    await page.route("**/api/v1/activities?*", (route) => route.fulfill({ headers, json: [
      { activity_id: "unbound", sport: "Run", start_time: "2026-11-02T08:00:00Z", distance_m: 5000, duration_s: 1500, tss: 30 },
      { activity_id: "run", sport: "Run", start_time: start, distance_m: null, duration_s: 1500, tss: 0 },
    ] }));
    await page.goto("/training?date=2026-11-04");
    const summary = page.getByTestId("training-period-summary");
    const ring = summary.getByRole("img", { name: "完成度：时长 25%", exact: true });
    await expect(ring).toBeVisible();
    await expect(ring.locator("circle[pathLength]")).toHaveCount(0);
    await expect(ring.locator('[style*="width: 25%"]')).toHaveCount(1);
    await expect(summary.locator("dd").filter({ hasText: /1\s*\/\s*4\s*次/ })).toBeVisible();
    for (const day of ["2026-11-02", "2026-11-03"]) {
      const row = page.getByTestId(`plan-week-day-${day}`);
      await expect(row.getByText("未完成", { exact: true })).toBeVisible();
      await expect(row.getByText("已完成", { exact: true })).toHaveCount(0);
    }
    await expect(page.getByTestId("plan-week-day-2026-11-04").getByText("已完成", { exact: true })).toBeVisible();
    for (const day of ["2026-11-02", "2026-11-03", "2026-11-05"]) {
      await page.getByRole("button", { name: `编辑 ${day} 训练` }).click();
      const detail = page.getByTestId("day-plan-actual");
      await expect(detail.getByText("暂无已确认的关联活动")).toBeVisible();
      await expect(detail.getByText(/达标/)).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    await page.getByRole("button", { name: "编辑 2026-11-04 训练" }).click();
    const detail = page.getByTestId("day-plan-actual");
    await expect(detail.getByTestId("day-plan-actual-deltas")).toContainText("时长达标");
    await expect(detail.getByText(/距离达标/)).toHaveCount(0);
    await page.getByRole("button", { name: "取消关联" }).click();
    await expect(detail.getByText("暂无已确认的关联活动")).toBeVisible();
    await expect(detail.getByText(/达标/)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("plan-week-day-2026-11-04").getByText("未完成", { exact: true })).toBeVisible();
  });
}
