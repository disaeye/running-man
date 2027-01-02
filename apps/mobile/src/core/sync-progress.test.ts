import { describe, expect, it } from "vitest";
import {
  computeSyncProgressPct,
  formatHumanSyncResult,
  formatLocalSyncTime,
  getSourceDisplayName,
  shouldShowSyncJobPanel,
  type SyncJob,
} from "./sync-progress";

function makeJob(overrides: Partial<SyncJob> = {}): SyncJob {
  return {
    id: "job-1",
    source: "intervals_icu",
    kind: "incremental",
    trigger: "manual",
    phase: "activities",
    status: "running",
    created_at: "2027-01-02T05:10:00Z",
    ...overrides,
  };
}

describe("sync-progress display helpers", () => {
  it("hides completed sync panel automatically and shows active or failed jobs", () => {
    expect(shouldShowSyncJobPanel(makeJob({ status: "running" }))).toBe(true);
    expect(shouldShowSyncJobPanel(makeJob({ status: "queued" }))).toBe(true);
    expect(shouldShowSyncJobPanel(makeJob({ status: "failed" }))).toBe(true);
    expect(shouldShowSyncJobPanel(makeJob({ status: "partial" }))).toBe(true);
    expect(shouldShowSyncJobPanel(makeJob({ status: "succeeded" }))).toBe(false);
    expect(shouldShowSyncJobPanel(makeJob({ status: "cancelled" }))).toBe(false);
    expect(shouldShowSyncJobPanel(null)).toBe(false);
  });

  it("returns 0% progress on failed or cancelled jobs instead of fake stage percentages", () => {
    expect(computeSyncProgressPct(makeJob({ status: "failed", phase: "streams" }))).toBe(0);
    expect(computeSyncProgressPct(makeJob({ status: "cancelled", phase: "wellness" }))).toBe(0);
  });

  it("formats human-readable sync results without misleading seen/upserted jargon", () => {
    expect(formatHumanSyncResult({ status: "succeeded", activities_upserted: 0, wellness_seen: 0 })).toBe(
      "数据已是最新",
    );
    expect(formatHumanSyncResult({ status: "succeeded", activities_upserted: 2, wellness_seen: 7 })).toBe(
      "更新 2 条活动 · 更新 7 天体征",
    );
    expect(formatHumanSyncResult({ status: "failed", error_summary: "令牌已过期" })).toBe("令牌已过期");
    expect(formatHumanSyncResult({ status: "cancelled" })).toBe("已手动取消");
  });

  it("maps source identifiers to pure Chinese display names", () => {
    expect(getSourceDisplayName("intervals_icu")).toBe("间隔平台");
    expect(getSourceDisplayName("health_connect")).toBe("健康连接");
    expect(getSourceDisplayName("auto")).toBe("自动优选");
  });

  it("converts UTC ISO timestamps into device-local relative time", () => {
    const now = new Date("2027-01-02T05:30:00Z");
    const sameDay = formatLocalSyncTime("2027-01-02T05:10:00Z", now);
    expect(sameDay.startsWith("今天 ")).toBe(true);
    expect(formatLocalSyncTime(null, now)).toBe("尚未同步");
  });
});
