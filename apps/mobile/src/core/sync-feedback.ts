import {
  formatSyncSummaryLine,
  getSyncStatusMeta,
  type SyncJob,
} from "./sync-progress";

export type SyncToastTone = "success" | "info" | "error";

export interface SyncToastPayload {
  readonly message: string;
  readonly tone: SyncToastTone;
}

export interface FullSyncFeedbackInput {
  readonly hcSyncedDays: number;
  readonly hcSleepDays: number;
  readonly icuJobQueued: boolean;
  readonly icuError?: string | null;
  readonly refreshOk: boolean;
  readonly refreshError?: string | null;
}

export interface HealthConnectFeedbackInput {
  readonly synced_days: number;
  readonly sleep_days: number;
  readonly sleep_timeline_days: number;
}

/**
 * Unified immediate feedback after triggering a full multi-source sync
 * (pull-to-refresh or manual sync button across Today / Training / Analysis / Me / DataManagement).
 */
export function formatFullSyncFeedback(input: FullSyncFeedbackInput): SyncToastPayload {
  const { hcSyncedDays, hcSleepDays, icuJobQueued, icuError, refreshOk, refreshError } = input;

  if (!refreshOk && !icuJobQueued && hcSyncedDays === 0) {
    return {
      message: refreshError || icuError || "同步失败，请检查网络连接后重试",
      tone: "error",
    };
  }

  const sleepSuffix = hcSleepDays > 0 ? `（含 ${hcSleepDays} 晚睡眠）` : "";

  if (icuJobQueued && hcSyncedDays > 0) {
    return {
      message: `健康连接已同步 ${hcSyncedDays} 天${sleepSuffix}，云端同步进行中…`,
      tone: "success",
    };
  }

  if (icuJobQueued) {
    return {
      message: "云端同步进行中，完成后将自动刷新",
      tone: "info",
    };
  }

  if (hcSyncedDays > 0 && icuError) {
    return {
      message: `健康连接已同步 ${hcSyncedDays} 天${sleepSuffix}；云端暂不可用`,
      tone: "info",
    };
  }

  if (hcSyncedDays > 0) {
    return {
      message: `已同步健康连接 ${hcSyncedDays} 天${sleepSuffix}并刷新数据`,
      tone: "success",
    };
  }

  if (icuError) {
    return {
      message: `已刷新本地视图，云端同步失败：${icuError}`,
      tone: "error",
    };
  }

  return {
    message: "已是最新数据",
    tone: "success",
  };
}

/**
 * Unified completion feedback when a tracked Intervals.icu SyncJob reaches a terminal state.
 * Used identically regardless of which screen initiated the sync.
 */
export function formatSyncJobCompletionFeedback(job: SyncJob): SyncToastPayload {
  const meta = getSyncStatusMeta(job.status);
  if (meta.tone === "success" || meta.tone === "warning") {
    const summary = formatSyncSummaryLine(job);
    const detail = summary === "等待返回拉取计数…" ? "暂无新增记录" : summary;
    return {
      message: `云端同步${meta.label}：${detail}`,
      tone: "success",
    };
  }
  if (meta.tone === "danger") {
    const rawErr = (job.error || "").trim();
    const shortErr = rawErr.length > 72 ? `${rawErr.slice(0, 72)}…` : rawErr;
    return {
      message: shortErr ? `云端同步失败：${shortErr}` : "云端同步失败，请在「数据源与同步」查看详情",
      tone: "error",
    };
  }
  return {
    message: "云端同步任务已取消",
    tone: "info",
  };
}

/**
 * Unified feedback for an explicit Health Connect sync (14d / 90d backfill).
 */
export function formatHealthConnectFeedback(
  res: HealthConnectFeedbackInput,
  days: number,
): SyncToastPayload {
  if (res.synced_days === 0) {
    return {
      message: `健康连接近 ${days} 天暂无可读数据，请先确认系统权限或数据源已写入`,
      tone: "info",
    };
  }
  const parts: string[] = [];
  if (res.sleep_days > 0) parts.push(`睡眠 ${res.sleep_days} 晚`);
  if (res.sleep_timeline_days > 0) parts.push(`时间轴 ${res.sleep_timeline_days} 晚`);
  const detail = parts.length > 0 ? `（${parts.join(" · ")}）` : "";
  return {
    message: `健康连接已同步 ${res.synced_days} 天${detail}`,
    tone: "success",
  };
}
