import { test, expect } from "@playwright/test";

/**
 * 图表的文本替代层。
 *
 * SVG 图表对读屏与键盘都不可达，所以每条带标签的序列都要有文字摘要：
 * 键盘用户按「查看数据」展开读数表，读屏用户直接读到首尾值与拐点。
 */
test.describe("chart data alternative", () => {
  test("keyboard opens the chart data table", async ({ page }) => {
    await page.goto("/analysis?tab=load", { waitUntil: "domcontentloaded" });
    const toggle = page.getByTestId("chart-data-summary-toggle").first();
    await expect(toggle).toBeVisible({ timeout: 15000 });

    // 键盘操作：聚焦后回车展开，不依赖鼠标悬停读数。
    await toggle.focus();
    await page.keyboard.press("Enter");
    const table = page.getByTestId("chart-data-table").first();
    await expect(table).toBeVisible();
    await expect(table).toContainText("起点");
    await expect(table).toContainText("拐点");
    await expect(table).toContainText("终点");

    // 再按一次收起。
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("chart-data-table").first()).toHaveCount(0);
  });

  test("mouse scrub shows a live readout and crosshair on a data plot", async ({ page }) => {
    await page.goto("/analysis?tab=load", { waitUntil: "domcontentloaded" });
    const plot = page.locator('[data-chart-scrub="shared"][data-chart-draw="ready"]').first();
    await expect(plot).toBeVisible({ timeout: 15000 });
    const box = await plot.boundingBox();
    if (!box) throw new Error("chart plot has no box");
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2);
    await expect(plot.locator("[data-chart-crosshair]")).toBeVisible();
    await expect(plot.locator("[data-chart-scrub-value]")).not.toBeEmpty();
  });

  test("touch selection persists until the explicit close action", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/analysis?tab=load", { waitUntil: "domcontentloaded" });
    const plot = page.locator('[data-chart-scrub="shared"][data-chart-draw="ready"]').first();
    await expect(plot).toBeVisible({ timeout: 15000 });
    const box = await plot.boundingBox();
    if (!box) throw new Error("chart plot has no box");
    const startX = box.x + box.width * 0.25;
    const endX = box.x + box.width * 0.55;
    const clientY = box.y + box.height / 2;
    await plot.dispatchEvent("pointerdown", { pointerType: "touch", pointerId: 17, clientX: startX, clientY });
    await plot.dispatchEvent("pointermove", { pointerType: "touch", pointerId: 17, clientX: endX, clientY: clientY + 1 });
    await plot.dispatchEvent("pointerup", { pointerType: "touch", pointerId: 17, clientX: endX, clientY: clientY + 1 });
    await expect(plot.locator("[data-chart-crosshair]")).toBeVisible();
    await expect(plot.getByRole("button", { name: "关闭负荷与恢复选定读数" })).toBeVisible();
    await plot.getByRole("button", { name: "关闭负荷与恢复选定读数" }).click();
    await expect(plot.locator("[data-chart-crosshair]")).toHaveCount(0);
  });

  test("the table lists the labelled series with their readings", async ({ page }) => {
    await page.goto("/analysis?tab=load", { waitUntil: "domcontentloaded" });
    const toggle = page.getByTestId("chart-data-summary-toggle").first();
    await expect(toggle).toBeVisible({ timeout: 15000 });
    await toggle.click();
    const table = page.getByTestId("chart-data-table").first();
    await expect(table).toBeVisible();
    // PMC 图有 CTL、ATL、TSB 三条带标签的线，每条都要有一行读数。
    // Wait for the rows: the chart fetches its data after first paint, so the
    // table can open with the series it already had and fill in afterwards.
    await expect(table.locator("tbody tr")).toHaveCount(4, { timeout: 15000 });
    await expect(table).toContainText("CTL");
  });
});
