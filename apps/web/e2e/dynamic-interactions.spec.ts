import { expect, test } from "@playwright/test";
import { findRunWithPace } from "./activity-data";

test("PMC 遥测图表与数据摘要表格正常交互", async ({ page }) => {
  await page.goto("/analysis?tab=load");
  const load = page.getByTestId("analysis-load");
  await expect(load).toBeVisible({ timeout: 15000 });
  await expect(load).toContainText("CTL 体能");
  const canvas = load.locator("canvas").first();
  if ((await canvas.count()) > 0) {
    await expect(canvas).toBeVisible();
  }
  const toggle = page.getByTestId("chart-data-summary-toggle").first();
  if ((await toggle.count()) > 0) {
    await toggle.click();
    await expect(page.getByTestId("chart-data-table").first()).toBeVisible();
  }
});

test("训练工作台首次读取后返回保持静态，减少动态效果始终静态", async ({ page }) => {
  await page.goto("/training");
  const summary = page.getByTestId("training-period-summary");
  await expect(summary).toBeVisible();
  await expect(summary).not.toHaveClass(/reading-active/);
  await page.goto("/analysis");
  await page.goto("/training");
  await expect(summary).not.toHaveClass(/reading-active/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(summary).not.toHaveClass(/reading-active|reading-updated/);
});

test("周切换只给日期列表一个方向过渡", async ({ page }) => {
  await page.goto("/training");
  const grid = page.getByTestId("plan-week-grid");
  await grid.getByRole("button", { name: "下一周", exact: true }).click();
  await expect(grid.locator(".week-shift")).toHaveAttribute("data-week-direction", "next");
  await grid.getByRole("button", { name: "上一周", exact: true }).click();
  await expect(grid.locator(".week-shift")).toHaveAttribute("data-week-direction", "previous");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(grid.locator(".week-shift")).toHaveCSS("animation-duration", "1e-05s");
});

test("窄屏恢复与负荷标签保持完整可读", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const recovery = page.getByTestId("home-recovery");
  await expect(recovery).toBeVisible();
  await expect(recovery).toContainText("HRV");
  await expect(page.getByTestId("home-readings")).toBeVisible();
  await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 390);
});

test("活动页头在窄屏分行，桌面侧边栏展示四项主入口", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/activities/${await findRunWithPace(page.request)}`);
  const title = page.locator("h1");
  const share = page.getByRole("button", { name: "分享" });
  await expect(share).toBeVisible();
  const titleBox = await title.boundingBox();
  const shareBox = await share.boundingBox();
  expect(shareBox!.y).toBeGreaterThanOrEqual(titleBox!.y + titleBox!.height - 1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByTestId("sidebar").locator('nav[aria-label="主导航"] a')).toHaveCount(4);
});

test("桌面侧边栏不遮挡首屏内容，横屏底部留白匹配图标导航", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const sidebar = await page.getByTestId("sidebar").boundingBox();
  const content = await page.locator("main .page-stack").first().boundingBox();
  expect(content!.x).toBeGreaterThanOrEqual(sidebar!.x + sidebar!.width - 1);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/");
  const padding = await page.locator("main").evaluate((element) => Number.parseFloat(getComputedStyle(element).paddingBottom));
  const navHeight = await page.locator("nav[data-shell-region='bottom']").evaluate((element) => element.getBoundingClientRect().height);
  expect(padding).toBeLessThanOrEqual(navHeight + 17);
});

test("添加训练抽屉里手动补录 Escape 关闭后焦点返回页头入口", async ({ page }) => {
  await page.goto("/training?view=log");
  const trigger = page.getByTestId("training-add-button");
  await trigger.click();
  await page.getByRole("button", { name: /手动补录活动/ }).click();
  await expect(page.getByRole("form", { name: "手动记录训练" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("账号分区外观切换和 Alt+T 都能切换主题", async ({ page }) => {
  await page.goto("/settings?section=account");
  const selector = page.getByTestId("theme-mode-selector");
  await expect(selector).toBeVisible();
  const before = await page.locator("html").evaluate((element) => element.classList.contains("dark"));
  const target = before ? "日光浅色" : "夜间深色";
  await selector.getByRole("button", { name: target }).click();
  await expect.poll(() => page.locator("html").evaluate((element) => element.classList.contains("dark"))).toBe(!before);
  await page.keyboard.press("Alt+t");
  await expect.poll(() => page.locator("html").evaluate((element) => element.classList.contains("dark"))).toBe(before);
});
