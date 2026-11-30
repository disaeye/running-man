import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 375, height: 812 } });

test("训练摘要展示主要数据并进入活动详情", async ({ page }) => {
  await page.goto("/training?view=log", { waitUntil: "domcontentloaded" });
  const summary = page.getByTestId("activity-table").locator("a[href^='/activities/']").first();
  await expect(summary).toBeVisible({ timeout: 15000 });
  await expect(summary.getByTestId("session-card-label")).toBeVisible();
  await expect(summary.getByTestId("session-card-metrics")).toBeVisible();
  await expect(summary).toContainText("TSS");
  const typography = await summary.evaluate((element) => {
    const title = element.querySelector('[data-testid="session-card-label"]')!;
    const metrics = element.querySelector('[data-testid="session-card-metrics"]')!;
    return {
      titleSize: parseFloat(getComputedStyle(title).fontSize),
      metricSize: parseFloat(getComputedStyle(metrics).fontSize),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  expect(typography.titleSize).toBeGreaterThanOrEqual(14);
  expect(typography.metricSize).toBeGreaterThanOrEqual(12);
  expect(typography.overflow).toBeLessThanOrEqual(1);
  await summary.click();
  await expect(page.getByTestId("activity-detail-page")).toBeVisible({ timeout: 15000 });
});

test("记录台账筛选栏与列表支持移动视口", async ({ page }) => {
  await page.goto("/training?view=log", { waitUntil: "domcontentloaded" });
  await expect(page.getByLabel("搜索训练名称")).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId("activity-table")).toBeVisible({ timeout: 15000 });
});
