export interface SyncJobErrorItem {
  readonly stage?: string | null;
  readonly message?: string | null;
  readonly external_id?: string | null;
}

export interface SyncJob {
  readonly id: string;
  readonly source: string;
  readonly kind: string;
  readonly trigger: string;
  readonly phase: string;
  readonly status: string;
  readonly created_at: string;
  readonly started_at?: string | null;
  readonly finished_at?: string | null;
  readonly heartbeat_at?: string | null;
  readonly window_start?: string | null;
  readonly window_end?: string | null;
  readonly windows_done?: number;
  readonly windows_total?: number;
  readonly activities_seen?: number;
  readonly activities_upserted?: number;
  readonly activities_deduplicated?: number;
  readonly streams_inserted?: number;
  readonly wellness_days?: number;
  readonly ghosts_deleted?: number;
  readonly errors_count?: number;
  readonly error?: string | null;
  readonly errors?: readonly SyncJobErrorItem[];
  readonly cancel_requested?: boolean;
}

export interface SourceCoverage {
  readonly source: string;
  readonly activity_count?: number;
  readonly first_activity_date?: string | null;
  readonly last_activity_date?: string | null;
}

export interface SyncRun {
  readonly id: string;
  readonly source: string;
  readonly trigger: string;
  readonly status: string;
  readonly started_at: string;
  readonly finished_at?: string | null;
  readonly window_start?: string | null;
  readonly window_end?: string | null;
  readonly activities_seen?: number;
  readonly activities_upserted?: number;
  readonly streams_inserted?: number;
  readonly wellness_seen?: number;
  readonly errors_count?: number;
  readonly error_summary?: string | null;
}

export interface IntegrationDetail {
  readonly source: string;
  readonly connected: boolean;
  readonly staleness_bucket?: string;
  readonly last_sync_at?: string | null;
  readonly last_sync_status?: string | null;
  readonly last_sync_error?: string | null;
}

export const SYNC_STAGES = [
  { key: "activities", label: "活动" },
  { key: "streams", label: "明细流" },
  { key: "wellness", label: "恢复" },
  { key: "done", label: "完成" },
] as const;

export function isSyncJobActive(status?: string | null): boolean {
  const s = (status || "").toLowerCase();
  return s === "queued" || s === "pending" || s === "running";
}

export function getSyncStatusMeta(status?: string | null): {
  readonly label: string;
  readonly tone: "accent" | "success" | "warning" | "danger" | "muted";
} {
  const s = (status || "").toLowerCase();
  if (s === "queued" || s === "pending") return { label: "排队中", tone: "accent" };
  if (s === "running") return { label: "拉取中", tone: "accent" };
  if (s === "succeeded" || s === "success" || s === "completed") return { label: "已完成", tone: "success" };
  if (s === "partial") return { label: "部分成功", tone: "warning" };
  if (s === "cancelled" || s === "canceled") return { label: "已取消", tone: "muted" };
  if (s === "failed" || s === "error") return { label: "失败", tone: "danger" };
  return { label: status || "未知", tone: "muted" };
}

export function getSyncPhaseInfo(phase?: string | null, status?: string | null): {
  readonly label: string;
  readonly stageIndex: number;
} {
  const s = (status || "").toLowerCase();
  if (s === "succeeded" || s === "success" || s === "completed" || s === "partial") {
    return { label: "同步已完成", stageIndex: 3 };
  }
  const p = (phase || "").toLowerCase();
  if (p === "activities") return { label: "拉取训练活动", stageIndex: 0 };
  if (p === "streams") return { label: "拉取分圈与明细流", stageIndex: 1 };
  if (p === "wellness") return { label: "拉取睡眠与恢复数据", stageIndex: 2 };
  if (p === "weather") return { label: "补全活动天气", stageIndex: 2 };
  if (p === "recompute" || p === "analytics" || p === "done") return { label: "更新负荷与指标", stageIndex: 3 };
  if (s === "queued" || s === "pending") return { label: "任务排队中", stageIndex: 0 };
  return { label: "正在连接数据源", stageIndex: 0 };
}

export function computeSyncProgressPct(job: SyncJob): number {
  const s = (job.status || "").toLowerCase();
  if (s === "succeeded" || s === "success" || s === "completed" || s === "partial") return 100;
  if (s === "queued" || s === "pending") return 6;

  const p = (job.phase || "").toLowerCase();
  if (p === "activities") {
    const total = job.windows_total ?? 0;
    const done = job.windows_done ?? 0;
    if (total > 0) {
      return Math.min(48, Math.round(12 + (Math.min(done, total) / total) * 36));
    }
    return 24;
  }
  if (p === "streams") return 66;
  if (p === "wellness") return 84;
  if (p === "weather") return 92;
  if (p === "recompute" || p === "analytics" || p === "done") return 96;
  return 15;
}

export function formatSyncSummaryLine(job: SyncJob): string {
  const parts: string[] = [];
  if ((job.activities_seen ?? 0) > 0 || (job.activities_upserted ?? 0) > 0) {
    parts.push(`活动 发现 ${job.activities_seen ?? 0} / 入库 ${job.activities_upserted ?? 0}`);
  }
  if ((job.streams_inserted ?? 0) > 0) {
    parts.push(`明细流 ${job.streams_inserted}`);
  }
  if ((job.wellness_days ?? 0) > 0) {
    parts.push(`恢复 ${job.wellness_days} 天`);
  }
  if ((job.errors_count ?? 0) > 0) {
    parts.push(`异常 ${job.errors_count}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "等待返回拉取计数…";
}
