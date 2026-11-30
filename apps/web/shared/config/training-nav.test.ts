import { describe, expect, it } from "vitest";
import {
  activityDetailUrl,
  activeTrainingTabFromPath,
  trainingReturnUrl,
  resolveStrengthTab,
  strengthLogUrl,
  strengthTabUrl,
  TRAINING_TABS,
} from "@shared/config/training-nav";

describe("activeTrainingTabFromPath", () => {
  it("三个工作区路径各归其类，详情页同样归记录", () => {
    expect(activeTrainingTabFromPath("/training")).toBe("calendar");
    expect(activeTrainingTabFromPath("/calendar")).toBe("calendar");
    expect(activeTrainingTabFromPath("/activities")).toBe("activities");
    expect(activeTrainingTabFromPath("/activities/act-1")).toBe("activities");
    expect(activeTrainingTabFromPath("/strength")).toBe("strength");
  });

  it("工作区以外的路径不高亮", () => {
    expect(activeTrainingTabFromPath("/")).toBeNull();
    expect(activeTrainingTabFromPath("/goals")).toBeNull();
    expect(activeTrainingTabFromPath("/calendarx")).toBeNull();
  });

  it("主训练入口指向训练工作台路径", () => {
    expect(TRAINING_TABS.map((tab) => tab.href)).toEqual(["/training", "/training?view=log", "/strength"]);
  });
});

describe("resolveStrengthTab", () => {
  it("区分力量日志与旧分析别名", () => {
    expect(resolveStrengthTab("analytics")).toBe("analytics");
    expect(resolveStrengthTab("log")).toBe("log");
    expect(resolveStrengthTab(null)).toBe("log");
  });
});

describe("trainingReturnUrl", () => {
  it("保留合法工作区与跨模块回跳链接", () => {
    for (const source of [
      "/training",
      "/training?view=month&date=2026-11-04",
      "/",
      "/?view=month&date=2026-11-04",
      "/activities?view=list&q=晨跑",
      "/calendar?view=month",
      "/strength",
      "/analysis",
      "/analysis?tab=performance&focus=endurance",
      "/goals",
      "/me",
      "/me?section=data",
    ]) {
      const detail = new URL(activityDetailUrl("a1", source), "https://example.com");
      expect(trainingReturnUrl(detail.searchParams.get("returnTo"))).toBe(source);
    }
  });

  it("拒绝非法外链或非工作区路径", () => {
    for (const source of ["//other.example", "https://other.example/calendar", "/activities/a1", "/login"]) {
      expect(trainingReturnUrl(source)).toBeNull();
    }
  });
});

describe("strengthLogUrl", () => {
  it("生成简洁力量记录入口及活动挂载与回跳参数", () => {
    expect(strengthLogUrl()).toBe("/strength");
    expect(strengthLogUrl("2026-11-04")).toBe("/strength?date=2026-11-04");
    expect(strengthLogUrl(null, "act-123")).toBe("/strength?activityId=act-123");
    expect(strengthLogUrl(null, null, "/analysis?tab=strength")).toBe(
      "/strength?returnTo=%2Fanalysis%3Ftab%3Dstrength",
    );
    expect(strengthLogUrl("2026-11-04", "act-123", "/training")).toBe(
      "/strength?date=2026-11-04&activityId=act-123",
    );
    expect(strengthLogUrl("2026-11-04", "act-123", "/")).toBe(
      "/strength?date=2026-11-04&activityId=act-123&returnTo=%2F",
    );
    expect(strengthTabUrl("analytics")).toBe("/analysis?tab=strength");
  });
});
