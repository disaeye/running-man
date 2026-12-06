import { expect, test, type Page } from "@playwright/test";

const GOAL_ID = "1b5b5000-4064-41b2-99d6-91b1bb9cdd10";
const ATHLETE_ID = "1b5b5000-4064-41b2-99d6-91b1bb9cdd11";
const goal = {
  goal_id: GOAL_ID, athlete_id: ATHLETE_ID, title: "半马目标 · QA 场景", type: "event", status: "active",
  is_primary: true, start_date: "2026-11-01", target_date: "2027-01-01", current_value: 0,
  race_distance_m: 21097.5, race_target_time_s: 5400,
  created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z",
};

async function mockGet(page: Page, endpoint: string, json: object) {
  await page.route((url) => url.pathname === `/api/v1${endpoint}`, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 200, headers: { "X-API-Version": "1" }, json })
      : route.fallback());
}

for (const width of [390, 1280]) {
  test.describe(`running visuals at ${width}px`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 800 } });

    test("an active race renders a date-driven countdown, prediction, and canonical half-marathon PB", async ({ page }) => {
      await page.clock.setFixedTime(new Date("2026-12-01T12:00:00Z"));
      await mockGet(page, "/goals", [goal]);
      await mockGet(page, `/goals/${GOAL_ID}`, goal);
      await mockGet(page, `/goals/${GOAL_ID}/milestones`, []);
      await mockGet(page, "/plan/periodization", []);
      await mockGet(page, "/race/predict", { predictions: [{ label: "半马", distance_m: 21097.5, time_s: 5580 }], confidence: null, data_sufficient: true });
      await mockGet(page, "/insights/personal-records", [{ type: "fastest_21097m", label: "半马", sport: "Run", date: "2026-09-01", activity_id: "qa-pb", value_formatted: "1:36:00", value_seconds: 5760 }]);
      await page.goto("/goals");
      const ring = page.getByRole("img", { name: "距离开赛 31 天" });
      await expect(ring).toBeVisible();
      const activeArc = ring.locator("circle[pathLength='100']");
      await expect(activeArc).toHaveCount(1);
      const dash = await activeArc.getAttribute("stroke-dasharray");
      expect(Number(dash?.split(" ")[0])).toBeCloseTo(100 * 30 / 61);
      const track = page.getByTestId("goal-time-scale");
      await expect(track.locator("[data-finish-lane]")).toHaveCount(3);
      const summary = page.getByTestId("goal-race-summary");
      for (const time of ["1:30:00", "1:33:00", "1:36:00"]) {
        await expect(track.getByText(time, { exact: true })).toBeVisible();
        await expect(summary.getByText(time, { exact: true })).toHaveCount(1);
      }
      await expect(track.getByText("差 3:00", { exact: true })).toBeVisible();
    });

    test("an active race with only a target time shows one finish lane", async ({ page }) => {
      await page.clock.setFixedTime(new Date("2026-12-01T12:00:00Z"));
      await mockGet(page, "/goals", [goal]);
      await mockGet(page, `/goals/${GOAL_ID}`, goal);
      await mockGet(page, `/goals/${GOAL_ID}/milestones`, []);
      await mockGet(page, "/plan/periodization", []);
      await mockGet(page, "/race/predict", { predictions: [], confidence: null, data_sufficient: false });
      await mockGet(page, "/insights/personal-records", []);
      await page.goto("/goals");
      await expect(page.getByRole("img", { name: "距离开赛 31 天" })).toBeVisible();
      const track = page.getByTestId("goal-time-scale");
      const lanes = track.locator("[data-finish-lane]");
      await expect(lanes).toHaveCount(1);
      await expect(lanes.first()).toHaveAttribute("data-finish-lane", "targetTimeS");
      await expect(track.getByText("1:30:00", { exact: true })).toBeVisible();
      await expect(page.getByTestId("goal-race-summary").getByText("1:30:00", { exact: true })).toHaveCount(1);
      await expect(track.getByText(/较快|较慢/)).toHaveCount(0);
    });

    test("home track keeps the current phase after retained plan revisions", async ({ page }) => {
      await page.route("**/api/v1/home/summary?*", async (route) => {
        const response = await route.fetch();
        const home = await response.json();
        const phases = ["基础期", "强化期", "巅峰期", "基础期", "强化期", "巅峰期", "减量期"].map((label, index) => ({
          name: ["base", "build", "peak", "base", "build", "peak", "taper"][index],
          label, start_date: `2026-11-${10 + index * 2}`, end_date: `2026-11-${11 + index * 2}`,
          is_current: index === 4,
        }));
        await route.fulfill({ response, json: {
          ...home,
          goals: [goal],
          active_plan: { ...home.active_plan, goal_id: GOAL_ID, phases, current_phase: phases[4] },
        } });
      });
      await page.goto("/");
      // The phase track lives below the fold and mounts as it nears the
      // viewport, so scroll to it the way a reader does.
      await page.getByTestId("home-below-fold-shell").scrollIntoViewIfNeeded();
      const track = page.getByTestId("home-phase-track");
      await expect(track.locator("span:not([aria-hidden] *)")).toHaveText(["基础期", "强化期", "巅峰期", "减量期"]);
      await expect(track.locator('[aria-current="step"]')).toHaveText("强化期");
    });

    test("My gear shows the real mileage slot and preserves shoe management", async ({ page }) => {
      await mockGet(page, "/gear/shoes", [{ id: "qa-shoe", name: "日常训练鞋 · QA 场景", brand: null, model: null, purchase_date: null, mileage_m: 320000, total_activities: 18, last_used_at: null, retirement_alert: false, retired_at: null, notes: null }]);
      await page.goto("/me?section=gear");
      const gear = page.getByTestId("profile-gear-summary");
      const row = gear.getByRole("listitem").filter({ hasText: "日常训练鞋 · QA 场景" });
      await expect(row).toContainText("320.0 km / 800 km");
      await expect(row.locator("[data-shoe-wear] rect").last()).toHaveAttribute("width", "24.8");
      await expect(gear.getByRole("button", { name: "新增跑鞋" })).toBeVisible();
      await row.getByRole("button", { name: "标记退役" }).click();
      await expect(page.getByRole("button", { name: "确认退役", exact: true })).toBeVisible();
    });
  });
}
