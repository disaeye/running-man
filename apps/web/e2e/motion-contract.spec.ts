import { expect, test, type Page } from "@playwright/test";
import { mockDashboard } from "./ux-dashboard-mocks";

async function openAnalysis(page: Page): Promise<void> {
  await mockDashboard(page);
  await page.goto("/analysis?tab=load");
  await expect(page.getByTestId("analysis-load")).toBeVisible();
}

test.describe("操作型界面的动效", () => {
  test("分段控件切换保持中性选中状态", async ({ page }) => {
    await openAnalysis(page);
    const btn12 = page.getByRole("button", { name: "12周" });
    const btn4 = page.getByRole("button", { name: "4周" });
    await expect(btn12).toHaveAttribute("aria-pressed", "true");
    await btn4.click();
    await expect(btn4).toHaveAttribute("aria-pressed", "true");
    await expect(btn12).toHaveAttribute("aria-pressed", "false");
  });

  test("按钮的点按反馈含 transform 过渡", async ({ page }) => {
    await mockDashboard(page);
    await page.goto("/settings");
    const save = page.getByRole("button", { name: "保存" });
    const transition = await save.evaluate((element) => {
      const style = getComputedStyle(element);
      return { property: style.transitionProperty, duration: style.transitionDuration };
    });
    expect(transition.property).toContain("transform");
    expect(Number.parseFloat(transition.duration)).toBeGreaterThan(0);
  });

  test("首页主决策卡无垂直跳变位移", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const workout = page.getByTestId("home-readiness-hero");
    await expect(workout).toBeVisible();
    await expect(workout).not.toHaveClass(/reading-active/);
  });

  test("减少动态效果时移除位移并保留颜色反馈", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openAnalysis(page);
    const tab = page.getByRole("button", { name: "4周" });
    const tabStyle = await tab.evaluate((element) => getComputedStyle(element).transitionProperty);
    expect(tabStyle).toContain("color");
    await tab.click();
    await expect(tab).toHaveAttribute("aria-pressed", "true");
  });

  test("减少动态效果时选中滑块与实际页签对齐", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openAnalysis(page);
    const tablist = page.getByRole("tablist", { name: "分析维度" });
    const indicator = tablist.locator(".motion-indicator");
    const assertAligned = async (name: string) => {
      const tab = tablist.getByRole("tab", { name });
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await expect(indicator).toHaveCSS("transition-property", "none");
      await expect.poll(async () => {
        const [pill, button] = await Promise.all([indicator.boundingBox(), tab.boundingBox()]);
        return pill && button ? Math.abs(pill.x - button.x) : Infinity;
      }).toBeLessThan(2);
    };
    await assertAligned("负荷与恢复");
    await tablist.getByRole("tab", { name: "身体基线" }).click();
    await expect(page.getByTestId("analysis-body")).toBeVisible();
    await assertAligned("身体基线");
  });

  test("移动端分段切换器不撑出可视区", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openAnalysis(page);
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.getByRole("tablist", { name: "分析维度" })).toBeVisible();
  });
});

test.describe("路由、骨架与数据切换", () => {
  test("首页 HTML 可正常返回完整文档结构", async ({ page }) => {
    const response = await page.request.get("/");
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain("<!DOCTYPE html>");
  });

  test("切换观察周期时图表原地更新，不回到加载文案", async ({ page }) => {
    await page.goto("/analysis?tab=load");
    await expect(page.getByTestId("analysis-load")).toBeVisible();
    const chartCanvas = page.getByTestId("analysis-load").locator("canvas").first();
    await expect(chartCanvas).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: "4周" }).click();
    await expect(page.getByText("正在计算负荷曲线")).toHaveCount(0);
    await expect(page.getByText("正在计算这一期的变化")).toHaveCount(0);
    await expect(chartCanvas).toBeVisible();
    await expect(page.getByRole("button", { name: "4周" })).toHaveAttribute("aria-pressed", "true");
  });

  test("可点击按钮显示手形光标，按下过渡比松开快", async ({ page }) => {
    await page.goto("/analysis?tab=load");
    const preset = page.getByRole("button", { name: "4周" });
    await expect(preset).toHaveCSS("cursor", "pointer");
    const idle = await preset.evaluate((element) => getComputedStyle(element).transitionDuration);
    const box = await preset.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    const pressed = await preset.evaluate((element) => getComputedStyle(element).transitionDuration);
    await page.mouse.up();
    expect(Number.parseFloat(pressed)).toBeLessThan(Number.parseFloat(idle));
  });

  test("路由入场没有位移，View Transition 与 template 淡入互斥", async ({ page }) => {
    await mockDashboard(page);
    await page.goto("/");
    await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "训练", exact: true }).click();
    await expect(page).toHaveURL(/\/training/);
    await expect(page.locator(".page-arrival")).toHaveCount(0);
    await expect(page.locator(".route-arrival")).toHaveCount(0);

    const plain = await page.context().newPage();
    await plain.addInitScript(() => {
      Object.defineProperty(Document.prototype, "startViewTransition", {
        value: undefined,
        configurable: true,
        writable: true,
      });
    });
    await mockDashboard(plain);
    await plain.goto("/");
    await plain.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "分析", exact: true }).click();
    await expect(plain).toHaveURL(/\/analysis/);
    const arrival = plain.locator(".route-arrival");
    await expect(arrival).toHaveCount(1);
    const style = await arrival.evaluate((element) => {
      const computed = getComputedStyle(element);
      return { name: computed.animationName, transform: computed.transform };
    });
    expect(style.name).toBe("page-in");
    expect(style.transform).toBe("none");
    await plain.close();
  });
});
