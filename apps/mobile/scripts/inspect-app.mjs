import { execSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  MOCK_ACTIVITIES,
  MOCK_ANALYSIS,
  MOCK_HOME_SUMMARY,
  MOCK_LAPS,
} from "./mock-fixtures.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mobileDir = path.resolve(__dirname, "..");
const distDir = path.join(mobileDir, ".inspect-dist");
const outDir = path.join(mobileDir, ".inspect-out");

// Resolve playwright from apps/web/node_modules so we avoid duplicating browser binaries.
const require = createRequire(path.join(mobileDir, "../web/package.json"));
const { chromium } = require("playwright");

function startStaticServer(rootDir) {
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".json": "application/json",
    ".ttf": "font/ttf",
  };
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || "/").split("?")[0];
      let filePath = path.join(rootDir, reqPath === "/" ? "index.html" : reqPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(rootDir, "index.html");
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": mime[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function auditViewport(page, screenName) {
  await page.waitForTimeout(420);
  const metrics = await page.evaluate(() => {
    const overflowX = document.documentElement.scrollWidth - window.innerWidth;
    const textLen = (document.body.innerText || "").trim().length;
    return { overflowX, textLen, width: window.innerWidth, height: window.innerHeight };
  });
  const file = path.join(outDir, `${screenName}.png`);
  await page.screenshot({ path: file, fullPage: false });
  return { screenName, file, ...metrics };
}

async function goBack(page) {
  const backBtn = page
    .locator('img[src*="back-icon"], [aria-label="Go back"], [aria-label="Back"], [aria-label*="back" i]')
    .first();
  if ((await backBtn.count()) > 0) {
    try {
      await backBtn.click({ timeout: 2000 });
      await page.waitForTimeout(300);
      return;
    } catch {
      // Fall through to coordinate tap on top-left stack header back arrow.
    }
  }
  await page.mouse.click(28, 30);
  await page.waitForTimeout(300);
}

async function clickBottomTab(page, label) {
  const tab = page.getByRole("tab", { name: label }).first();
  if ((await tab.count()) > 0) {
    await tab.click();
    return;
  }
  await page.getByText(label, { exact: true }).last().click();
}

async function main() {
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  console.log("Exporting Expo web preview for Android viewport inspection...");
  execSync("npx expo export --platform web --output-dir .inspect-dist", {
    cwd: mobileDir,
    stdio: "inherit",
  });

  const { server, url } = await startStaticServer(distDir);
  const errors = [];
  const audits = [];

  const browser = await chromium.launch({ headless: true });
  try {
    // 1. Verify cold-launch Auth Gate (unauthenticated 401 -> clean Login screen, no empty tabs).
    const anonCtx = await browser.newContext({
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const anonPage = await anonCtx.newPage();
    await anonPage.route("**/api/v1/**", async (route) => {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Unauthorized" }),
      });
    });
    await anonPage.route("https://api.github.com/**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });
    await anonPage.goto(url, { waitUntil: "networkidle" });
    await anonPage.waitForTimeout(600);
    audits.push(await auditViewport(anonPage, "00-login-gate"));
    await anonCtx.close();

    // 2. Verify authenticated flows across all 4 tabs, bottom sheets, coach drawer & detail screens.
    const context = await browser.newContext({
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
    });

    await page.route("**/api/v1/**", async (route) => {
      const reqUrl = route.request().url();
      let payload = {};
      if (reqUrl.includes("/home/summary")) payload = MOCK_HOME_SUMMARY;
      else if (reqUrl.includes("/calendar")) payload = MOCK_HOME_SUMMARY.today_events;
      else if (reqUrl.includes("/pmc")) payload = MOCK_HOME_SUMMARY.pmc_14d;
      else if (reqUrl.includes("/analysis")) payload = MOCK_ANALYSIS;
      else if (reqUrl.includes("/laps")) payload = MOCK_LAPS;
      else if (reqUrl.includes("/rpe")) payload = { ok: true };
      else if (reqUrl.includes("/gear/shoes")) payload = { ok: true };
      else if (reqUrl.match(/\/activities\/[^/?]+$/)) payload = MOCK_ACTIVITIES[0];
      else if (reqUrl.includes("/activities")) payload = MOCK_ACTIVITIES;
      else if (reqUrl.includes("/agent/chat")) payload = { reply: "昨日恢复良好，建议按计划完成 3×10min 阈值跑。" };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(payload),
      });
    });

    await page.route("https://api.github.com/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          tag_name: "android-v1.0.3-b12",
          body: "全面重构移动端交互与丝滑微动画：弹簧底部抽屉、可搓动渐变图表与常驻 AI 教练抽屉",
          published_at: "2026-12-29T03:30:00Z",
          assets: [
            {
              name: "running-man-v1.0.3-b12.apk",
              browser_download_url: "https://github.com/disaeye/running-man/releases/latest",
              size: 36_800_000,
            },
          ],
        }),
      });
    });

    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForTimeout(850);
    audits.push(await auditViewport(page, "01-today"));

    // Open in-place "调整今天" spring BottomSheet.
    await page.getByText("调整今天", { exact: true }).click();
    audits.push(await auditViewport(page, "01b-today-adjust-sheet"));
    // Dismiss sheet by tapping dimmed backdrop at top.
    await page.mouse.click(200, 120);
    await page.waitForTimeout(350);

    // Open persistent AI Coach drawer from header.
    await page.getByText("问教练", { exact: true }).first().click();
    audits.push(await auditViewport(page, "01c-coach-drawer"));
    await page.mouse.click(200, 80);
    await page.waitForTimeout(350);

    // Tap primary CTA "查看完整处方" to open WorkoutDetail.
    await page.getByText("查看完整处方", { exact: true }).click();
    audits.push(await auditViewport(page, "02-workout-detail"));
    await goBack(page);

    await clickBottomTab(page, "训练");
    audits.push(await auditViewport(page, "03-training-calendar"));

    // Open "+ 加一节课" BottomSheet on Calendar tab.
    await page.getByText("加一节课").first().click();
    audits.push(await auditViewport(page, "03b-add-workout-sheet"));
    await page.mouse.click(200, 100);
    await page.waitForTimeout(350);

    await page.getByText("计划", { exact: true }).first().click();
    audits.push(await auditViewport(page, "04-training-plan"));

    await page.getByText("记录", { exact: true }).first().click();
    audits.push(await auditViewport(page, "05-training-log"));

    await page.getByText("6 × 1000m 间歇跑").click();
    await page.waitForTimeout(350);
    await page.getByText("8", { exact: true }).click();
    audits.push(await auditViewport(page, "06-activity-detail"));
    await goBack(page);

    await clickBottomTab(page, "分析");
    audits.push(await auditViewport(page, "07-analysis"));

    await clickBottomTab(page, "我的");
    audits.push(await auditViewport(page, "08-me"));

    await page.getByText("系统设置与版本更新").click();
    audits.push(await auditViewport(page, "09-settings"));

    const report = { errors, audits };
    fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
