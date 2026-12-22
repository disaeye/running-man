import { test, expect } from "@playwright/test";

test.describe("Smoke", () => {
  test("login → cockpit → settings logout @smoke", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByTestId("athlete-home-page")).toBeVisible();
    await expect(
      page.getByTestId("home-readiness-hero").or(page.getByTestId("home-starting-point")),
    ).toBeVisible();

    await page.goto("/agent");
    await expect(page.getByRole("heading", { level: 1, name: "智能协同助手" })).toBeVisible();

    await page.goto("/settings?section=account");

    await page.getByRole("button", { name: "退出登录" }).click();

    await page.waitForURL(/\/login(\?|$)/);

    await expect(page.locator('input[name="email"]')).toBeVisible();
  });
});
