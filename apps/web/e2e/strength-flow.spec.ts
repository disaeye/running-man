import { test, expect } from "@playwright/test";

/**
 * 力量训练入口收敛为 `/training` 头部「记录力量」进入 `/strength`（动作模板与虚拟化选动作），
 * 多周力量动力链与进阶分析迁至 `/analysis?tab=strength`。
 */
test.describe("Strength Flow", () => {
  test("unified training home links directly to the strength workbench", async ({ page }) => {
    await page.goto("/training");
    const link = page.getByRole("link", { name: "记录力量" });
    await expect(link).toBeVisible({ timeout: 10000 });
    await expect(link).toHaveAttribute("href", "/strength");
  });

  test("the retired calendar strength view redirects to /strength", async ({ page }) => {
    await page.goto("/calendar?view=strength");
    await expect(page).toHaveURL(/\/strength$/);
    await expect(page.getByTestId("add-exercise-button")).toBeVisible({ timeout: 10000 });
  });

  test("strength route renders runner templates and virtualized exercise picker @smoke", async ({ page }) => {
    await page.goto("/strength");
    await expect(page.getByTestId("strength-template-grid")).toBeVisible({ timeout: 10000 });
    await page.getByTestId("add-exercise-button").click();
    await expect(page.getByTestId("exercise-picker-sheet")).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole("button", { name: /跑者精选/ })).toBeVisible();
  });

  test("strength analytics lives under /analysis?tab=strength", async ({ page }) => {
    await page.goto("/analysis?tab=strength");
    await expect(page.getByTestId("analysis-strength")).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId("kinetic-chain-matrix")).toBeVisible({ timeout: 10000 });
  });

  test("legacy settings strength section redirects to /strength", async ({ page }) => {
    await page.goto("/settings?section=strength");
    await expect(page).toHaveURL(/\/strength$/);
  });
});
