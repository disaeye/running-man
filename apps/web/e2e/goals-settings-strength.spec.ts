import { test, expect } from "@playwright/test";

test.describe("goals settings strength", () => {
  test.describe("goals lifecycle", () => {
    test("renders goals page with create button", async ({ page }) => {
      await page.goto("/goals");
      await expect(page.getByRole("button", { name: "创建目标" })).toBeVisible({ timeout: 15000 });
    });

    test("shows goals page content @smoke", async ({ page }) => {
      await page.goto("/goals");
      await expect(page.getByText("目标").first()).toBeVisible({ timeout: 15000 });
    });

    test("create button opens form", async ({ page }) => {
      await page.goto("/goals");
      const createBtn = page.getByRole("button", { name: "创建目标" }).first();
      await expect(createBtn).toBeVisible({ timeout: 15000 });
      await createBtn.click();
      await expect(page.getByRole("dialog", { name: "创建目标" })).toBeVisible({ timeout: 5000 });
    });
  });

  test.describe("me data and account sections", () => {
    test("renders dataset source card via deep link", async ({ page }) => {
      await page.goto("/me?section=data");
      await expect(page.getByTestId("profile-section-data")).toBeVisible({ timeout: 10000 });
      await expect(page.getByTestId("exercise-dataset-card").first()).toBeVisible({ timeout: 10000 });
    });

    test("account section exposes sign out", async ({ page }) => {
      await page.goto("/me?section=account");
      await expect(page.getByRole("button", { name: "退出登录" })).toBeVisible({ timeout: 10000 });
    });
  });

  test.describe("strength workflow", () => {
    test("unified training workbench links directly to the strength workbench", async ({ page }) => {
      await page.goto("/training");
      await page.getByTestId("training-more").click();
      const link = page.getByRole("link", { name: "记录力量" });
      await expect(link).toHaveAttribute("href", "/strength");
      await link.click();
      await page.waitForURL(/\/strength$/);
      await expect(page.getByTestId("add-exercise-button")).toBeVisible({ timeout: 10000 });
    });

    test("analysis strength lens shows kinetic chain matrix", async ({ page }) => {
      await page.goto("/analysis?tab=strength");
      await expect(page.getByTestId("analysis-strength")).toBeVisible({ timeout: 10000 });
      await expect(page.getByTestId("kinetic-chain-matrix")).toBeVisible({ timeout: 10000 });
    });
  });
});
