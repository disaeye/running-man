import { test, expect } from "@playwright/test";

/**
 * The data management section (`/settings?section=data`).
 */
test.describe("Data Sync", () => {
  test("renders the data section with dual data sources @smoke", async ({ page }) => {
    await page.goto("/settings?section=data");

    const section = page.getByTestId("profile-section-data");
    await expect(section).toBeVisible({ timeout: 10000 });
    await expect(section.getByText("数据源连接状态")).toBeVisible({ timeout: 10000 });
    await expect(section.getByTestId("exercise-dataset-card")).toBeVisible();
  });

  test("shows the intervals.icu source and its connection state", async ({ page }) => {
    await page.goto("/settings?section=data");

    await expect(page.getByTestId("profile-section-data").getByText(/Intervals\.icu/).first()).toBeVisible({
      timeout: 10000,
    });
  });

  test("shows sync health content", async ({ page }) => {
    await page.goto("/settings?section=data");

    await expect(page.getByTestId("profile-section-data").getByText("同步稳定性")).toBeVisible({
      timeout: 10000,
    });
  });
});
