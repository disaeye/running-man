/**
 * App shell — Playwright spec for responsive scroll ownership and 4 + 1 navigation.
 *
 * @tag: app-shell
 */
import { test, expect } from "@playwright/test";

const MOBILE = { width: 375, height: 812 };
const TABLET = { width: 768, height: 1024 };
const DESKTOP = { width: 1280, height: 800 };

const DASHBOARD_ROUTES = [
  "/",
  "/training",
  "/training?view=log",
  "/analysis",
  "/analysis?tab=strength",
  "/goals",
  "/me",
];

test.describe("app shell", () => {
  test.describe("mobile 375x812", () => {
    test.use({ viewport: MOBILE });

    test("shell regions are present @smoke", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator('[data-shell="root"]')).toBeVisible();
      await expect(page.locator('[data-shell-region="main"]')).toBeVisible();
      await expect(page.locator('[data-shell-region="bottom"]')).toBeVisible();
    });

    test("content-end sentinel exists", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByTestId("content-end-sentinel")).toBeAttached();
    });

    test("mobile nav bar is visible and has layout token", async ({ page }) => {
      await page.goto("/");
      const nav = page.locator('[data-layout-token="mobile-nav"]');
      await expect(nav).toBeVisible();
    });

    test("no desktop sidebar is rendered", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByTestId("sidebar")).toHaveCount(0);
    });

    test("all tab bar items meet 44px touch target", async ({ page }) => {
      await page.goto("/");
      const nav = page.locator('[data-layout-token="mobile-nav"]');
      await expect(nav).toBeVisible();
      const links = nav.locator("a");
      await expect(links.first()).toBeVisible();
      const count = await links.count();
      expect(count).toBe(4);

      for (let i = 0; i < count; i++) {
        const box = await links.nth(i).boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }
    });

    test("training tab opens /training and me tab opens /me", async ({ page }) => {
      await page.goto("/");
      const tab = page.locator('[data-layout-token="mobile-nav"] a').filter({ hasText: "训练" });
      await expect(tab).toBeVisible();
      await tab.click();
      await expect(page).toHaveURL(/\/training$/);

      const meTab = page.locator('[data-layout-token="mobile-nav"] a').filter({ hasText: "我的" });
      await expect(meTab).toBeVisible();
      await meTab.click();
      await expect(page).toHaveURL(/\/me$/);
    });

    test("immersive routes hide bottom navigation on mobile", async ({ page }) => {
      await page.goto("/strength");
      await expect(page.locator('[data-layout-token="mobile-nav"]')).toHaveCount(0);
    });

    test("me page switches inline sections", async ({ page }) => {
      await page.goto("/me");
      await expect(page.getByTestId("profile-section-training")).toBeVisible();
      await page.getByRole("tab", { name: "同步与动作" }).click();
      await expect(page).toHaveURL(/\/me\?section=data/);
      await expect(page.getByTestId("profile-section-data")).toBeVisible();
    });

    test("content end never sits under the mobile nav", async ({ page }) => {
      for (const route of DASHBOARD_ROUTES) {
        await page.goto(route);
        const main = page.locator('[data-shell-region="main"]');
        const sentinel = page.getByTestId("content-end-sentinel");
        const nav = page.locator('[data-layout-token="mobile-nav"]');

        await expect(sentinel).toBeAttached();
        await expect(nav).toBeVisible();

        await expect
          .poll(
            async () => {
              await main.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
              return page.evaluate(() => {
                const sentinelEl = document.querySelector('[data-testid="content-end-sentinel"]');
                const navEl = document.querySelector('[data-layout-token="mobile-nav"]');
                if (!sentinelEl || !navEl) return Number.POSITIVE_INFINITY;
                return sentinelEl.getBoundingClientRect().bottom - navEl.getBoundingClientRect().top;
              });
            },
            { message: `${route}: content end should clear the nav` },
          )
          .toBeLessThanOrEqual(25);
      }
    });

    test("main content clears the bottom navigation", async ({ page }) => {
      await page.goto("/");
      const navEl = page.locator('[data-layout-token="mobile-nav"]');
      const navHeight = await navEl.evaluate((el) => el.getBoundingClientRect().height);
      expect(navHeight).toBeGreaterThan(0);
      const padding = await page.locator('[data-shell-region="main"]').evaluate(
        (el) => parseFloat(getComputedStyle(el).paddingBottom),
      );
      expect(padding).toBeGreaterThanOrEqual(navHeight);
    });

    test("legacy profile and settings routes settle into /me", async ({ page }) => {
      for (const route of ["/profile", "/profile?drawer=account", "/settings"] as const) {
        await page.goto(route);
        await expect(page).toHaveURL(/\/me/);
        await expect(page.locator('[data-shell-region="main"] h1')).toHaveText("我的");
      }
    });

    test("alias active state: /activities maps to training tab", async ({ page }) => {
      await page.goto("/activities");
      await expect(page).toHaveURL(/\/training\?view=log/);
      const trainingTab = page
        .locator('[data-layout-token="mobile-nav"] a')
        .filter({ hasText: "训练" });
      await expect(trainingTab).toHaveAttribute("aria-current", "page");
    });

    test("focus order: skip link → header controls → main content", async ({ page }) => {
      await page.goto("/");
      await page.keyboard.press("Tab");
      const skipLink = page.locator('a[href="#main-content"]');
      await expect(skipLink).toBeFocused();
    });
  });

  test.describe("tablet 768x1024", () => {
    test.use({ viewport: TABLET });

    test("bottom navigation stays visible on tablet", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator('[data-layout-token="mobile-nav"]')).toBeVisible();
      await expect(page.getByTestId("sidebar")).toHaveCount(0);
    });

    test("tablet navigation has four entries", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator('[data-layout-token="mobile-nav"] a')).toHaveCount(4);
    });
  });

  test.describe("desktop 1280x800", () => {
    test.use({ viewport: DESKTOP });

    test("desktop sidebar is visible and mobile nav is hidden", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByTestId("sidebar")).toBeVisible();
      await expect(page.locator('[data-layout-token="mobile-nav"]')).not.toBeVisible();
    });

    test("desktop content column stays within 82.5rem", async ({ page }) => {
      await page.goto("/");
      const content = page.locator(".shell-main-inner");
      await expect(content).toBeVisible();
      const width = await content.evaluate((element) => element.getBoundingClientRect().width);
      expect(width).toBeGreaterThan(672);
      expect(width).toBeLessThanOrEqual(1320);
    });

    test("desktop navigation links preserve the 4 primary tabs and goals shortcut", async ({ page }) => {
      await page.goto("/");
      const nav = page.getByTestId("sidebar");
      await expect(nav.locator('a[href="/"]')).toBeVisible();
      await expect(nav.locator('a[href="/training"]')).toBeVisible();
      await expect(nav.locator('a[href="/analysis"]')).toBeVisible();
      await expect(nav.locator('a[href="/me"]')).toBeVisible();
      await expect(nav.getByTestId("sidebar-goals-link")).toHaveAttribute("href", "/goals");
    });
  });

  test.describe("safe-area tokens", () => {
    test.use({ viewport: MOBILE });

    test("mobile nav has safe-area bottom attribute", async ({ page }) => {
      await page.goto("/");
      await expect(
        page.locator('[data-layout-token="mobile-nav"][data-safe-area="bottom"]'),
      ).toBeVisible();
    });
  });
});
