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
  test("mobile first screen leads with scenario hero & primary CTA above the fold @smoke", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "networkidle" });

    const hero = page.getByTestId("home-readiness-hero");
    const cta = page.getByTestId("home-primary-cta");
    const intensity = page.getByTestId("home-intensity-card");
    const trend = page.getByTestId("home-trend-card");

    await expect(hero).toBeVisible();
    await expect(cta).toBeVisible();
    await expect(intensity).toBeVisible();
    await expect(trend).toBeVisible();

    const boxes = await page.evaluate(() => {
      const rect = (id: string) => {
        const r = document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom) };
      };
      return {
        hero: rect("home-readiness-hero"),
        intensity: rect("home-intensity-card"),
        cta: rect("home-primary-cta"),
      };
    });

    expect(boxes.hero.top, "hero precedes intensity card on mobile").toBeLessThan(boxes.intensity.top);
    expect(boxes.cta.bottom, "primary CTA stays above the fold on 390x844 mobile").toBeLessThanOrEqual(844);
  });

  test("VDOT equivalence and 5-zone pace ruler live on /analysis?tab=performance", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/analysis?tab=performance", { waitUntil: "networkidle" });

    const card = page.getByTestId("home-vdot-card");
    await expect(card).toBeVisible();
    const ruler = card.getByRole("figure", { name: "四距离等效与 PB 差距" });
    await expect(ruler.getByRole("listitem")).toHaveCount(4);
    await card.getByRole("button", { name: "五区标尺" }).click();
    await expect(card.getByRole("listitem")).toHaveCount(5);
    await expect(ruler).toHaveCount(0);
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
