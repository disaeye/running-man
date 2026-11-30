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
