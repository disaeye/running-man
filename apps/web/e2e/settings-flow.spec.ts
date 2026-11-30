import { test, expect } from "@playwright/test";

test.describe("Me and legacy settings/profile redirects flow", () => {
  test("canonical /me opens physiology training section @smoke", async ({ page }) => {
    await page.goto("/me");
    await expect(page).toHaveURL(/\/me$/);
    await expect(page.getByRole("heading", { name: "我的", exact: true })).toBeVisible();
    await expect(page.getByTestId("profile-section-training")).toBeVisible();
  });

  test("me page displays inline sections across training, data, gear and account", async ({ page }) => {
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/me$/);

    await expect(page.getByRole("heading", { name: "我的", exact: true })).toBeVisible();
    await expect(page.getByTestId("profile-pb-grid")).toBeVisible();
    await expect(page.getByTestId("profile-section-training")).toBeVisible();

    await page.goto("/me?section=data");
    await expect(page.getByTestId("profile-section-data")).toBeVisible();
    await expect(page.getByTestId("exercise-dataset-card")).toBeVisible();

    await page.goto("/me?section=gear");
    await expect(page.getByTestId("profile-section-gear")).toBeVisible();
    await expect(page.getByRole("button", { name: "新增跑鞋" })).toBeVisible();
  });

  test("legacy strength section deep link redirects to /strength", async ({ page }) => {
    await page.goto("/settings?section=strength");
    await expect(page).toHaveURL(/\/strength$/);
  });

  test("legacy /profile?drawer=account deep link redirects to /me account section", async ({ page }) => {
    await page.goto("/profile?drawer=account");
    await expect(page).toHaveURL(/\/me\?section=account/);
    await expect(page.getByTestId("profile-section-account")).toBeVisible();
  });

  test("account section displays logout button and logs out", async ({ page }) => {
    await page.goto("/me?section=account");
    await expect(page.getByRole("button", { name: "退出登录" })).toBeVisible();
    await page.getByRole("button", { name: "退出登录" }).click();
    await page.waitForURL(/\/login$/);
    await expect(page.locator('input[name="email"]')).toBeVisible();
  });
});
