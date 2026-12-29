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

const require = createRequire(path.join(mobileDir, "../web/package.json"));
const { chromium } = require("playwright");

const MOCK_ZONES = {
  hr_scheme_label: "LTHR 乳酸阈值 5 区",
  hr_zones: [
    { zone: 1, name: "恢复", min_value: 100, max_value: 138 },
    { zone: 2, name: "有氧", min_value: 139, max_value: 154 },
    { zone: 3, name: "节奏", min_value: 155, max_value: 165 },
    { zone: 4, name: "阈值", min_value: 166, max_value: 175 },
    { zone: 5, name: "最大摄氧", min_value: 176, max_value: 192 },
  ],
  pace_zones: [
    { zone: 1, name: "E 轻松", min_value: 310, max_value: 330 },
    { zone: 2, name: "M 马拉松", min_value: 256, max_value: 262 },
    { zone: 3, name: "T 阈值", min_value: 242, max_value: 248 },
    { zone: 4, name: "I 间歇", min_value: 222, max_value: 228 },
  ],
};

const MOCK_WEEKLY = [
  { week: "2026-W49", actual_distance_m: 54200, planned_distance_m: 55000, avg_pace_s_per_km: 298 },
  { week: "2026-W50", actual_distance_m: 61800, planned_distance_m: 60000, avg_pace_s_per_km: 292 },
  { week: "2026-W51", actual_distance_m: 64500, planned_distance_m: 65000, avg_pace_s_per_km: 288 },
  { week: "2026-W52", actual_distance_m: 38400, planned_distance_m: 65000, avg_pace_s_per_km: 285 },
];

const MOCK_KC = {
  total_hard_sets: 28,
  total_volume_kg: 12450,
  chains: [
    { chain: "posterior", label: "后链（臀腿/腘绳肌）", hard_sets: 12, share_pct: 43 },
    { chain: "anterior", label: "前链（股四头/髋屈）", hard_sets: 9, share_pct: 32 },
    { chain: "core", label: "核心抗旋稳定", hard_sets: 7, share_pct: 25 },
  ],
};

const MOCK_MUSCLES = [
  { muscle_group: "股四头肌", volume_kg: 4200 },
  { muscle_group: "臀大肌", volume_kg: 3850 },
  { muscle_group: "腘绳肌", volume_kg: 2600 },
  { muscle_group: "小腿比目鱼肌", volume_kg: 1800 },
];

const MOCK_E1RM = [
  { date: "2026-12-05", exercise_id: "squat", name_cn: "杠铃后蹲", max_estimated_1rm_kg: 92.5 },
  { date: "2026-12-27", exercise_id: "squat", name_cn: "杠铃后蹲", max_estimated_1rm_kg: 97.5 },
  { date: "2026-12-27", exercise_id: "rdl", name_cn: "罗马尼亚硬拉", max_estimated_1rm_kg: 85.0 },
];

const MOCK_SLEEP = {
  aggregates: { avg_total_sleep_7d: 26820, consistency_score: 86, sleep_debt_7d: 3600 },
  nights: [
    { date: "2026-12-25", total_sleep_s: 26400, deep_sleep_s: 5400, rem_sleep_s: 6000, light_sleep_s: 15000, sleep_score: 82 },
    { date: "2026-12-26", total_sleep_s: 27600, deep_sleep_s: 6100, rem_sleep_s: 6200, light_sleep_s: 15300, sleep_score: 86 },
    { date: "2026-12-27", total_sleep_s: 25800, deep_sleep_s: 4800, rem_sleep_s: 5400, light_sleep_s: 15600, sleep_score: 79 },
    { date: "2026-12-28", total_sleep_s: 27120, deep_sleep_s: 6000, rem_sleep_s: 6300, light_sleep_s: 14820, sleep_score: 88 },
  ],
};

const MOCK_CLASSIFICATION = {
  session_classification: {
    display_name: "VO₂max 间歇跑",
    display_line: "6 × 1000m 间歇跑，配速控制稳定，有氧峰值刺激充分。",
    primary_stimulus: "最大摄氧量",
    pacing_pattern: "均匀配速",
  },
  quality: { grade: "A-", summary: "前四组配速稳定在 3'58\"，恢复段心率回落正常。" },
};

const MOCK_STREAMS = Array.from({ length: 20 }, (_, i) => [
  { sample_time: `2026-12-28T06:${String(45 + i).padStart(2, "0")}:00Z`, metric_type: "heartrate", value: 142 + Math.round(Math.sin(i * 0.5) * 18) + i },
  { sample_time: `2026-12-28T06:${String(45 + i).padStart(2, "0")}:00Z`, metric_type: "altitude", value: 32 + Math.round(Math.sin(i * 0.4) * 14) },
  { sample_time: `2026-12-28T06:${String(45 + i).padStart(2, "0")}:00Z`, metric_type: "velocity_smooth", value: 3.4 + Math.sin(i * 0.6) * 0.45 },
]).flat();

const MOCK_THRESHOLDS = [
  { effective_from: "2026-12-15", lthr: 171, hr_max: 192, resting_hr: 48, threshold_pace: 245, source: "auto" },
  { effective_from: "2026-11-01", lthr: 169, hr_max: 192, resting_hr: 50, threshold_pace: 251, source: "manual" },
];

const MOCK_MILESTONES = [
  { milestone_id: "m1", goal_id: "g1", title: "半马模拟跑破 1:26", target_date: "2027-01-12", target_value: 86, unit: "min", achieved: true },
  { milestone_id: "m2", goal_id: "g1", title: "30km 马拉松配速长距离", target_date: "2027-01-24", target_value: 30, unit: "km", achieved: false },
];

const MOCK_DATA_HEALTH = {
  activities: { total: 142, with_gps: 136, with_hr: 140, with_streams: 128, with_power: 95 },
  wellness: { total_days: 90, latest_day: "2026-12-29" },
  gaps: [],
};

const MOCK_DATA_QUALITY = {
  summary: { status: "ok", issue_count: 1, last_checked_at: "2026-12-29T01:00:00Z" },
  issues: [{ key: "missing_rpe", label: "近 14 天有 2 次跑步未填主观 RPE", severity: "warning", count: 2 }],
};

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
  const metrics = await page.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    textLen: (document.body.innerText || "").trim().length,
    width: window.innerWidth,
    height: window.innerHeight,
  }));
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
      // Fallback to top-left tap.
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

  execSync("npx expo export --platform web --output-dir .inspect-dist", {
    cwd: mobileDir,
    stdio: "inherit",
  });

  const { server, url } = await startStaticServer(distDir);
  const errors = [];
  const audits = [];
  const browser = await chromium.launch({ headless: true });

  try {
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
      else if (reqUrl.includes("/insights/zones")) payload = MOCK_ZONES;
      else if (reqUrl.includes("/insights/weekly-progress")) payload = MOCK_WEEKLY;
      else if (reqUrl.includes("/strength/analytics/kinetic-chains")) payload = MOCK_KC;
      else if (reqUrl.includes("/strength/analytics/muscle-volume")) payload = MOCK_MUSCLES;
      else if (reqUrl.includes("/strength/analytics/e1rm")) payload = MOCK_E1RM;
      else if (reqUrl.includes("/wellness/sleep")) payload = MOCK_SLEEP;
      else if (reqUrl.includes("/classification")) payload = MOCK_CLASSIFICATION;
      else if (reqUrl.includes("/streams")) payload = MOCK_STREAMS;
      else if (reqUrl.includes("/athletes/me/thresholds")) payload = MOCK_THRESHOLDS;
      else if (reqUrl.includes("/milestones")) payload = MOCK_MILESTONES;
      else if (reqUrl.includes("/data/health")) payload = MOCK_DATA_HEALTH;
      else if (reqUrl.includes("/data/quality")) payload = MOCK_DATA_QUALITY;
      else if (reqUrl.includes("/calendar")) payload = MOCK_HOME_SUMMARY.today_events;
      else if (reqUrl.includes("/pmc")) payload = MOCK_HOME_SUMMARY.pmc_14d;
      else if (reqUrl.includes("/analysis")) payload = MOCK_ANALYSIS;
      else if (reqUrl.includes("/laps")) payload = MOCK_LAPS;
      else if (reqUrl.includes("/rpe") || reqUrl.includes("/gear/shoes")) payload = { ok: true };
      else if (reqUrl.match(/\/activities\/[^/?]+$/)) payload = MOCK_ACTIVITIES[0];
      else if (reqUrl.includes("/activities")) payload = MOCK_ACTIVITIES;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
    });

    await page.route("https://api.github.com/**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });

    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForTimeout(700);
    audits.push(await auditViewport(page, "01-today"));

    await clickBottomTab(page, "训练");
    await page.getByText("月历", { exact: true }).first().click();
    await page.waitForTimeout(400);
    audits.push(await auditViewport(page, "05-training-month"));
    await page.getByText("记录", { exact: true }).first().click();
    await page.getByText("6 × 1000m 间歇跑", { exact: true }).click();
    await page.waitForTimeout(500);
    audits.push(await auditViewport(page, "06-activity-detail"));
    await goBack(page);

    await clickBottomTab(page, "分析");
    audits.push(await auditViewport(page, "07a-analysis-performance"));
    await page.getByText("负荷恢复", { exact: true }).first().click();
    audits.push(await auditViewport(page, "07b-analysis-load"));
    await page.getByText("力量平衡", { exact: true }).first().click();
    audits.push(await auditViewport(page, "07c-analysis-strength"));
    await page.getByText("身体基线", { exact: true }).first().click();
    audits.push(await auditViewport(page, "07d-analysis-body"));

    await clickBottomTab(page, "我的");
    audits.push(await auditViewport(page, "08-me"));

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
