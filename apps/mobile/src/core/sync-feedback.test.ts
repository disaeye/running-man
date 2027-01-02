import { describe, expect, it } from "vitest";
import {
  formatFullSyncFeedback,
  formatHealthConnectFeedback,
  formatSyncJobCompletionFeedback,
} from "./sync-feedback";
import type { SyncJob } from "./sync-progress";

const BASE_JOB: SyncJob = {
  id: "job-1",
  source: "intervals_icu",
  kind: "sync",
  trigger: "manual",
  phase: "done",
  status: "succeeded",
  created_at: "2027-01-02T01:00:00Z",
  activities_seen: 10,
  activities_upserted: 3,
  streams_inserted: 3,
  wellness_days: 7,
};

describe("unified sync feedback formatters", () => {
  it("formats full sync feedback consistently across all combinations", () => {
    const both = formatFullSyncFeedback({
      hcSyncedDays: 14,
      hcSleepDays: 10,
      icuJobQueued: true,
      refreshOk: true,
    });
    expect(both.tone).toBe("success");
    expect(both.message).toContain("14 天");
    expect(both.message).toContain("10 晚睡眠");
    expect(both.message).toContain("云端同步进行中");

    const icuOnly = formatFullSyncFeedback({
      hcSyncedDays: 0,
      hcSleepDays: 0,
      icuJobQueued: true,
      refreshOk: true,
    });
    expect(icuOnly.tone).toBe("info");
    expect(icuOnly.message).toContain("完成后将自动刷新");

    const allFail = formatFullSyncFeedback({
      hcSyncedDays: 0,
      hcSleepDays: 0,
      icuJobQueued: false,
      refreshOk: false,
      refreshError: "网络超时",
    });
    expect(allFail.tone).toBe("error");
    expect(allFail.message).toContain("网络超时");

    const freshNoop = formatFullSyncFeedback({
      hcSyncedDays: 0,
      hcSleepDays: 0,
      icuJobQueued: false,
      refreshOk: true,
    });
    expect(freshNoop.tone).toBe("success");
    expect(freshNoop.message).toBe("已是最新数据");
  });

  it("formats tracked SyncJob completion feedback for success, failure, and cancellation", () => {
    const ok = formatSyncJobCompletionFeedback(BASE_JOB);
    expect(ok.tone).toBe("success");
    expect(ok.message).toContain("云端同步已完成");
    expect(ok.message).toContain("发现 10 / 入库 3");

    const fail = formatSyncJobCompletionFeedback({
      ...BASE_JOB,
      status: "failed",
      error: "Intervals.icu API 503",
    });
    expect(fail.tone).toBe("error");
    expect(fail.message).toContain("Intervals.icu API 503");

    const cancel = formatSyncJobCompletionFeedback({
      ...BASE_JOB,
      status: "cancelled",
    });
    expect(cancel.tone).toBe("info");
    expect(cancel.message).toContain("已取消");
  });

  it("formats Health Connect feedback for empty and populated batches", () => {
    const empty = formatHealthConnectFeedback(
      { synced_days: 0, sleep_days: 0, sleep_timeline_days: 0 },
      14,
    );
    expect(empty.tone).toBe("info");
    expect(empty.message).toContain("14 天");

    const synced = formatHealthConnectFeedback(
      { synced_days: 14, sleep_days: 12, sleep_timeline_days: 9 },
      14,
    );
    expect(synced.tone).toBe("success");
    expect(synced.message).toContain("14 天");
    expect(synced.message).toContain("睡眠 12 晚");
    expect(synced.message).toContain("时间轴 9 晚");
  });
});
