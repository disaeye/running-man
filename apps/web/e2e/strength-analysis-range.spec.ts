import { expect, test } from "@playwright/test";

const start = "2026-11-21";
const earlier = "2026-11-20";
const headers = { "X-API-Version": "1" };
const regions = [
  ["hip_glute", "臀髋稳定"], ["posterior", "后链腘绳"], ["quad_knee", "股四头抗冲"],
  ["calf_ankle", "小腿跟腱"], ["core_anti_rot", "核心抗旋"],
] as const;

for (const width of [390, 1280]) {
  test(`strength analysis highlights only the selected range at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    await page.route("**/api/v1/strength/analytics/kinetic-chains?*", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      expect(params.get("from_date")).toBe(params.get("to_date"));
      const selected = params.get("from_date") === start;
      await route.fulfill({ headers, json: {
        window_days: 1, total_hard_sets: selected ? 3 : 0, total_volume_kg: 0, exercises: [],
        chains: regions.map(([key, label]) => ({
          key, label, hard_sets: selected && key === "calf_ankle" ? 3 : 0,
          target_sets: 6, volume_kg: 0,
        })),
      } });
    });
    await page.route("**/api/v1/strength/workouts?*", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      expect(params.get("from_date")).toBe(params.get("to_date"));
      await route.fulfill({ headers, json: [] });
    });
    for (const [day, coverage, count] of [[start, "recorded", 3], [earlier, "uncovered", 0]] as const) {
      await page.goto(`/analysis?tab=strength&from=${day}&to=${day}`);
      const matrix = page.getByTestId("kinetic-chain-matrix");
      await expect(matrix.locator('[data-chain-region="calf_ankle"]')).toHaveAttribute("data-coverage", coverage);
      const calf = matrix.getByRole("listitem").filter({ hasText: "小腿跟腱" });
      await expect(calf.getByText(`${count} / 6 组`)).toBeVisible();
      await expect(matrix.locator("svg text")).toHaveCount(0);
      const figure = matrix.getByTestId("kinetic-chain-figure");
      await expect(figure.getByRole("list", { name: "动力链有效组数" })).toBeVisible();
      const spills = await figure.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return [...element.children].some((child) => {
          const rect = child.getBoundingClientRect();
          return rect.left < bounds.left - 1 || rect.right > bounds.right + 1;
        });
      });
      expect(spills).toBe(false);
    }
  });
}
