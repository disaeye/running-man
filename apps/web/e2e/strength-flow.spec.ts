import { test, expect } from "@playwright/test";

/**
 * 力量训练入口收敛为 `/training` 头部「记录力量」进入 `/strength`（动作模板与虚拟化选动作），
 * 多周力量动力链与进阶分析迁至 `/analysis?tab=strength`。
 */
test.describe("Strength Flow", () => {
  test("unified training home links directly to the strength workbench", async ({ page }) => {
    await page.goto("/training");
    await page.getByTestId("training-more").click();
    const link = page.getByRole("link", { name: "记录力量" });
    await expect(link).toBeVisible({ timeout: 10000 });
    await expect(link).toHaveAttribute("href", "/strength");
  });

  test("the retired calendar strength view redirects to /strength", async ({ page }) => {
    await page.goto("/calendar?view=strength");
    await expect(page).toHaveURL(/\/strength$/);
    await expect(page.getByTestId("add-exercise-button")).toBeVisible({ timeout: 10000 });
  });

  test("strength route renders runner templates and virtualized exercise picker @smoke", async ({ page }) => {
    await page.goto("/strength");
    await expect(page.getByTestId("strength-template-grid")).toBeVisible({ timeout: 10000 });
    await page.getByTestId("add-exercise-button").click();
    await expect(page.getByTestId("exercise-picker-sheet")).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole("button", { name: /跑者精选/ })).toBeVisible();
  });

  test("default date hydrates in the athlete timezone and preserves manual input", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.clock.setFixedTime(new Date("2026-12-30T18:00:00Z"));
    await page.route("**/api/v1/athletes/me", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), timezone: "Asia/Shanghai" } });
    });
    await page.goto("/strength");
    const date = page.getByLabel("训练日期");
    await expect(date).toHaveValue("2026-12-31");
    await date.fill("2026-12-26");
    await expect(date).toHaveValue("2026-12-26");
    expect(errors).toEqual([]);
  });

  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    test(`template and draft share five distinct anatomical glyphs at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const paths = new Set<string>();
      for (const [templateName, regions] of [
        [/跑者防伤核心/, ["hip_glute", "core_anti_rot", "calf_ankle"]],
        [/最大力量与跑步经济性/, ["quad_knee", "posterior"]],
      ] as const) {
        await page.goto("/strength");
        const template = page.getByTestId("strength-template-grid").getByRole("button", { name: templateName });
        const entries = await Promise.all(regions.map(async (region) => {
          const selector = `[data-anatomy-glyph="${region}"]`;
          const glyph = template.locator(selector);
          await expect(glyph).toBeVisible();
          const path = await glyph.locator(`[data-target-muscle="${region}"]`).getAttribute("d");
          expect(path).toBeTruthy();
          paths.add(path!);
          return [selector, await glyph.innerHTML()] as const;
        }));
        await template.click();
        for (const [selector, shape] of entries) {
          const glyph = page.getByTestId("strength-draft-card").locator(selector).first();
          await expect(glyph).toBeVisible();
          expect(await glyph.innerHTML()).toBe(shape);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      }
      expect(paths.size).toBe(5);
    });
  }

  test("390px weighted sets keep 44px actions aligned with their inputs", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/strength");
    await page.getByTestId("strength-template-grid").getByRole("button", { name: /最大力量与跑步经济性/ }).click();
    const row = page.getByTestId("strength-set-row").filter({ has: page.getByLabel("第 1 组重量 kg", { exact: true }) }).first();
    const weight = row.getByLabel("第 1 组重量 kg", { exact: true });
    const complete = row.getByRole("checkbox", { name: "第 1 组已完成" });
    const remove = row.getByRole("button", { name: "删除第 1 组" });
    await expect(weight).toBeVisible();
    await expect(row.getByRole("button", { name: /2.5kg/ })).toHaveCount(0);
    const [input, tick, deletion] = await Promise.all([weight.boundingBox(), complete.boundingBox(), remove.boundingBox()]);
    expect(input && tick && deletion).toBeTruthy();
    expect(Math.abs(input!.y - tick!.y)).toBeLessThan(2);
    expect(Math.abs(tick!.y - deletion!.y)).toBeLessThan(2);
    expect(tick!.x).toBeGreaterThan(input!.x);
    expect(deletion!.x).toBeGreaterThanOrEqual(tick!.x + tick!.width);
    for (const action of [tick!, deletion!]) {
      expect(action.width).toBeGreaterThanOrEqual(44);
      expect(action.height).toBeGreaterThanOrEqual(44);
      expect(action.x + action.width).toBeLessThanOrEqual(390);
    }
    await weight.fill("62.5");
    await expect(weight).toHaveValue("62.5");
    const checked = await complete.isChecked();
    await complete.click();
    expect(await complete.isChecked()).toBe(!checked);
  });

  test("strength analytics lives under /analysis?tab=strength", async ({ page }) => {
    await page.goto("/analysis?tab=strength");
    await expect(page.getByTestId("analysis-strength")).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId("kinetic-chain-matrix")).toBeVisible({ timeout: 10000 });
  });

  test("legacy settings strength section redirects to /strength", async ({ page }) => {
    await page.goto("/settings?section=strength");
    await expect(page).toHaveURL(/\/strength$/);
  });
});
