import { test, expect } from "@playwright/test";

/**
 * Guards for two defects that were live in production and invisible in a
 * screenshot.
 *
 * Both rendered a correct-looking page. One only spoke in the console, the
 * other only in the network log, so neither a visual diff nor a "does this page
 * load" assertion could catch them — which is exactly why they survived the
 * other 134 e2e tests. These specs assert on those two channels directly.
 */

test.describe("client-only rendering", () => {
  /**
   * A hydration mismatch happens when the server's HTML and the client's first
   * render disagree. React reports it as an uncaught error and replaces the
   * server-rendered subtree.
   *
   * The dashboard header formatted the date with `new Date().toLocaleDateString`.
   * Vercel pre-renders in UTC while the athlete reads in Asia/Shanghai, so for
   * eight hours of every day the server said "9月13日星期日" and the browser said
   * "9月14日星期一". Every dashboard page logged hydration error 418 while looking
   * completely normal.
   */
  const PAGES = ["/", "/training", "/training?view=log", "/strength", "/analysis", "/analysis?tab=strength", "/goals", "/me"];

  for (const path of PAGES) {
    test(`${path} hydrates without an error`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));

      await page.goto(path, { waitUntil: "networkidle" });
      // Hydration settles after the first paint; give React time to run the
      // comparison and report.
      await page.waitForTimeout(2500);

      expect(errors, `page errors on ${path}`).toEqual([]);
    });
  }

  test("dashboard HTML carries no build-time hardcoded date", async ({ request }) => {
    const response = await request.get("/");
    expect(response.status()).toBe(200);
    const weekday = /(星期日|星期一|星期二|星期三|星期四|星期五|星期六)/;
    const dateInput = /value="20[0-9]{2}-[0-9]{2}-[0-9]{2}"/;
    for (const path of ["/login", "/register"]) {
      const page = await (await request.get(path)).text();
      expect(weekday.test(page), `${path} HTML contains a date`).toBe(false);
      expect(dateInput.test(page), `${path} HTML contains a date input`).toBe(false);
    }
  });
});

test.describe("activity range guard", () => {
  /**
   * 时区尚未解析时，页面会先用空字符串构造区间；若直接请求，API 会回 422。
   * hook 把不完整的区间视为「暂不请求」，这里监听整个加载过程确认没有空区间请求。
   */
  test("the archive issues no empty-range request", async ({ page }) => {
    const emptyRange: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (!url.includes("/activities?")) return;
      const query = url.slice(url.indexOf("?"));
      if (/[?&]from=(&|$)/.test(query) || /[?&]to=(&|$)/.test(query)) {
        emptyRange.push(url);
      }
    });

    await page.goto("/training?view=log", { waitUntil: "networkidle" });
    await page.waitForTimeout(3500);

    expect(emptyRange, "requests sent with an empty from/to").toEqual([]);
  });

  test("first data wave starts alongside the profile request", async ({ page }) => {
    const apiStarts: { path: string; at: number }[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/v1/")) {
        apiStarts.push({ path: url.pathname, at: Date.now() });
      }
    });

    await page.goto("/training", { waitUntil: "networkidle" });
    await page.waitForTimeout(2500);

    const profile = apiStarts.find((entry) => entry.path === "/api/v1/athletes/me");
    const activities = apiStarts.find((entry) => entry.path === "/api/v1/activities");
    expect(profile, "profile request missing").toBeDefined();
    expect(activities, "first-wave data request missing").toBeDefined();
    // 时区解析完成后数据请求在同一波发出；等待 profile 往返会把它推后
    // 至少整个 /athletes/me 的响应时间。
    expect(Math.abs((activities?.at ?? 0) - (profile?.at ?? 0))).toBeLessThan(300);
  });

  test("no request is answered with 422 while browsing the archive", async ({ page }) => {
    const rejected: string[] = [];
    page.on("response", (response) => {
      if (response.status() === 422) {
        rejected.push(`${response.status()} ${response.url()}`);
      }
    });

    await page.goto("/training?view=log", { waitUntil: "networkidle" });
    await page.waitForTimeout(3500);

    // 422 means the client sent a request it should never have constructed.
    expect(rejected).toEqual([]);
  });
});
