import { test, expect, type Page } from "@playwright/test";

const BLOCKS = ["training-today-strip", "training-period-summary", "plan-week-grid"] as const;

async function blockTops(page: Page) {
  return page.evaluate((ids) => {
    const out: Record<string, number> = {};
    for (const id of ids) {
      const element = document.querySelector(`[data-testid="${id}"]`);
      if (element) out[id] = Math.round(element.getBoundingClientRect().top);
    }
    return out;
  }, [...BLOCKS]);
}

test.describe("home page information flow", () => {
  test("mobile first screen leads with readiness & training CTA above the fold @smoke", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "networkidle" });

    const hero = page.getByTestId("home-readiness-hero");
    const vdot = page.getByTestId("home-vdot-card");
    const cta = page.getByTestId("home-primary-cta");

    await expect(hero).toBeVisible();
    await expect(vdot).toBeVisible();
    await expect(cta).toBeVisible();

    const boxes = await page.evaluate(() => {
      const rect = (id: string) => {
        const r = document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom) };
      };
      return {
        hero: rect("home-readiness-hero"),
        vdot: rect("home-vdot-card"),
        cta: rect("home-primary-cta"),
      };
    });

    expect(boxes.hero.top, "readiness hero precedes VDOT card on mobile").toBeLessThan(boxes.vdot.top);
    expect(boxes.cta.bottom, "primary CTA stays above the fold on 390x844 mobile").toBeLessThanOrEqual(844);
  });

  for (const [width, height] of [[390, 844], [1280, 800]]) {
    test(`baseline rails omit repeated text at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width: width!, height: height! });
      await page.goto("/");
      const rails = page.getByTestId("home-readings").locator("[data-corridor]");
      await expect(rails).toHaveCount(4);
      for (const [index, name] of [/^HRV；/, /^静息心率；/, /^TSB 状态；/, /^ACWR 负荷比；/].entries()) {
        await expect(rails.nth(index)).toHaveAccessibleName(name);
        await expect(rails.nth(index)).not.toContainText(/HRV|静息心率|TSB|ACWR|常态|暂无|平衡|甜区|基线/);
      }
    });
  }

  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    test(`home charts replace repeated text at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/", { waitUntil: "networkidle" });
      const recovery = page.getByTestId("home-recovery");
      await expect(recovery.getByRole("img", { name: /^今日就绪度/ })).toBeVisible();
      await expect(recovery.getByText(/准备就绪度.*分/)).toHaveCount(0);
      const reason = recovery.getByTestId("home-readiness-reason");
      await expect(reason).toBeVisible();
      await expect(reason).not.toHaveCSS("text-overflow", "ellipsis");
      await expect(reason).not.toHaveCSS("white-space", "nowrap");
      expect(await reason.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

      const card = page.getByTestId("home-vdot-card");
      await expect(recovery.getByText("跑力 VDOT", { exact: true })).toBeVisible();
      await expect(card.getByText(/VDOT\s+\d|^[+-]\d+\.\d$/)).toHaveCount(0);
      // The pillar grid mounts when it nears the viewport, so a reader scrolls
      // to reach it; the assertion below is unchanged.
      await page.getByTestId("home-below-fold-shell").scrollIntoViewIfNeeded();
      const aerobic = page.getByTestId("home-pillars-card").locator('[data-pillar-key="aerobic"]');
      await expect(aerobic.getByRole("link", { name: "有氧跑力", exact: true })).toHaveAttribute("href", "/analysis?tab=performance&focus=aerobic");
      const ruler = card.getByRole("figure", { name: "四距离等效与 PB 差距" });
      await expect(ruler.getByRole("listitem")).toHaveCount(4);
      await expect(card.getByRole("table")).toHaveCount(0);
      await card.getByRole("button", { name: "五区标尺" }).click();
      await expect(card.getByRole("listitem")).toHaveCount(5);
      await expect(ruler).toHaveCount(0);
    });
  }

  test("a keyboard user reaches the below-fold grid without scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "networkidle" });

    // The grid is deferred so its chunk stays out of the first-screen bundle.
    await expect(page.getByTestId("home-below-fold-shell")).toBeVisible();
    await expect(page.getByTestId("home-pillars-card")).toHaveCount(0);

    // Without the Tab trigger its links would be absent from the DOM and focus
    // would skip them, so a keyboard reader could never reach them.
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("home-pillars-card")).toBeVisible();
    await expect(page.getByTestId("home-pillars-card").getByRole("link").first()).toBeVisible();
  });

  test("desktop training week summary on /training is in the first screen", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/training", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);

    const shellHeight = await page.evaluate(() => window.innerHeight);
    const starting = await page.getByTestId("home-starting-point").count();
    if (starting > 0) {
      const top = await page.evaluate(() =>
        Math.round(document.querySelector('[data-testid="home-starting-point"]')!.getBoundingClientRect().top),
      );
      expect(top, "starting point must be on the first screen").toBeLessThan(shellHeight);
      return;
    }

    const tops = await blockTops(page);
    expect(tops["training-period-summary"], "week summary must render").toBeDefined();
    expect(tops["plan-week-grid"], "week calendar must render").toBeDefined();
    expect(tops["training-period-summary"]!).toBeLessThan(shellHeight);
    expect(tops["plan-week-grid"]!).toBeLessThan(shellHeight);
  });

  test("narrow screens on /training show summary before week list cleanly", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto("/training", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);

    const tops = await blockTops(page);
    const present = BLOCKS.filter((id) => id in tops);
    if (present.length === 0) {
      await expect(page.getByTestId("home-starting-point")).toBeVisible();
      return;
    }
    expect(present).toContain("training-period-summary");
    expect(present).toContain("plan-week-grid");
    for (let index = 1; index < present.length; index += 1) {
      expect(tops[present[index]!]).toBeGreaterThanOrEqual(tops[present[index - 1]!]!);
    }
  });
});
