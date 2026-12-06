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
    // 周期 chip 在筛选面板里（p4-2 折叠了控件条）。
    await page.getByTestId("analysis-range").click();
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
    await page.getByTestId("analysis-range").click();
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
    // 周期 chip 在筛选面板里（p4-2 折叠了控件条）。
    await page.getByTestId("analysis-range").click();
    await page.getByRole("button", { name: "4周" }).click();
    await expect(page.getByText("正在计算负荷曲线")).toHaveCount(0);
    await expect(page.getByText("正在计算这一期的变化")).toHaveCount(0);
    await expect(chartCanvas).toBeVisible();
    await expect(page.getByRole("button", { name: "4周" })).toHaveAttribute("aria-pressed", "true");
  });

  test("可点击按钮显示手形光标，按下过渡比松开快", async ({ page }) => {
    await page.goto("/analysis?tab=load");
    await page.getByTestId("analysis-range").click();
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
  test("图表入场由 ChartFrame 触发，且 reduced-motion 下关闭", async ({ page }) => {
    // 真实数据：mockDashboard 会拦截图表请求，页面就没有绘图区可测。
    await page.goto("/analysis?tab=load", { waitUntil: "networkidle" });
    const plot = page.locator("[data-chart-draw='ready']").first();
    await expect(plot).toBeVisible();
    const playing = await plot.evaluate((element) => getComputedStyle(element).animationName);
    expect(playing).toBe("chart-plot-in");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload({ waitUntil: "networkidle" });
    const reduced = page.locator("[data-chart-draw='ready']").first();
    await expect(reduced).toBeVisible();
    expect(await reduced.evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
  });

  test("绘图区高度固定，空态与有数据时不产生位移", async ({ page }) => {
    await page.goto("/analysis?tab=load", { waitUntil: "networkidle" });
    const plot = page.locator("[data-chart-draw]").first();
    await expect(plot).toBeVisible();
    const height = await plot.evaluate((element) => Math.round(element.getBoundingClientRect().height));
    // standard 档是 220px；空态与有数据必须同高，否则数据到达会推动页面。
    expect(height).toBe(220);
  });

  test("列表行在筛选后错峰入场，首屏不播放", async ({ page }) => {
    await page.goto("/training?view=log", { waitUntil: "networkidle" });
    // 首屏：没有任何行带错峰类。
    await expect(page.locator(".stagger-item")).toHaveCount(0);

    await page.getByTestId("training-more").click();
    await page.getByRole("button", { name: "跑步" }).first().click();
    const staggered = page.locator(".stagger-item");
    if ((await staggered.count()) > 0) {
      const delays = await staggered.evaluateAll((elements) =>
        elements.map((element) => getComputedStyle(element).animationDelay),
      );
      // 40ms 步进，且第 8 项之后不再增加。
      expect(delays[0]).toBe("0s");
      for (const delay of delays) {
        expect(Number.parseFloat(delay)).toBeLessThanOrEqual(0.28);
      }
    }
  });

  test("列表→详情共享元素名称成对", async ({ page }) => {
    await page.goto("/training?view=log", { waitUntil: "networkidle" });
    // PC 视口渲染表格行，移动视口渲染卡片行；两者都必须带共享元素名。
    const label = page.locator("a[style*='vt-activity-title']").first();
    await expect(label).toBeVisible();
    const listName = await label.evaluate((element) => getComputedStyle(element).viewTransitionName);
    expect(listName).toMatch(/^vt-activity-title-/);

    await label.click();
    await page.waitForURL(/\/activities\//);
    // 客户端导航后要等详情页提交，名称才会出现在 DOM 上。
    await page.waitForFunction(
      () => [...document.querySelectorAll("body *")].some((element) =>
        getComputedStyle(element).viewTransitionName.startsWith("vt-activity-title"),
      ),
      undefined,
      { timeout: 15000 },
    );
    const detailNames = await page.evaluate(() =>
      [...document.querySelectorAll("body *")]
        .map((element) => getComputedStyle(element).viewTransitionName)
        .filter((name) => name.startsWith("vt-activity")),
    );
    expect(detailNames).toContain(listName);
  });

  test("reduced-motion 下列表错峰与共享元素都不生效", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/training?view=log", { waitUntil: "networkidle" });
    // 运动筛选在「更多」面板里（p4-2）。
    await page.getByTestId("training-more").click();
    await page.getByRole("button", { name: "跑步" }).first().click();
    const animated = await page.locator(".stagger-item").evaluateAll((elements) =>
      elements.map((element) => getComputedStyle(element).animationName),
    );
    for (const name of animated) expect(name).toBe("none");
  });
});
