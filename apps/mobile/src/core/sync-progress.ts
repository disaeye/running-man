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
  { key: "streams", label: "明细" },
  { key: "wellness", label: "体征" },
  { key: "done", label: "完成" },
] as const;

export function isSyncJobActive(status?: string | null): boolean {
  const s = (status || "").toLowerCase();
  return s === "queued" || s === "pending" || s === "running";
}

/** Only keep the inline progress/error panel visible while running or when an error needs attention. */
export function shouldShowSyncJobPanel(job?: SyncJob | null): boolean {
  if (!job) return false;
  if (isSyncJobActive(job.status)) return true;
  const s = (job.status || "").toLowerCase();
  return s === "failed" || s === "error" || s === "partial";
}

export function getSourceDisplayName(source?: string | null): string {
  const s = (source || "").toLowerCase();
  if (s === "intervals_icu") return "间隔平台";
  if (s === "health_connect") return "健康连接";
  if (s === "auto") return "自动优选";
  return source || "未知来源";
}

export function getSyncStatusMeta(status?: string | null): {
  readonly label: string;
  readonly tone: "accent" | "success" | "warning" | "danger" | "muted";
} {
  const s = (status || "").toLowerCase();
  if (s === "queued" || s === "pending") return { label: "排队中", tone: "accent" };
  if (s === "running") return { label: "同步中", tone: "accent" };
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
  if (s === "failed" || s === "error") {
    return { label: "同步中断", stageIndex: 0 };
  }
  if (s === "cancelled" || s === "canceled") {
    return { label: "同步已取消", stageIndex: 0 };
  }
  const p = (phase || "").toLowerCase();
  if (p === "activities") return { label: "正在拉取训练活动", stageIndex: 0 };
  if (p === "streams") return { label: "正在补全分段与心率明细", stageIndex: 1 };
  if (p === "wellness") return { label: "正在更新睡眠与恢复指标", stageIndex: 2 };
  if (p === "weather") return { label: "正在补全活动天气", stageIndex: 3 };
  if (p === "recompute" || p === "analytics" || p === "done") return { label: "正在更新负荷与趋势", stageIndex: 3 };
  if (s === "queued" || s === "pending") return { label: "正在准备同步任务", stageIndex: 0 };
  return { label: "正在连接数据源", stageIndex: 0 };
}

export function computeSyncProgressPct(job: SyncJob): number {
  const s = (job.status || "").toLowerCase();
  if (s === "succeeded" || s === "success" || s === "completed" || s === "partial") return 100;
  if (s === "failed" || s === "error" || s === "cancelled" || s === "canceled") return 0;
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

/** Convert an ISO timestamp (UTC or offset) into concise device-local time (e.g. "今天 13:10", "1月2日 08:30"). */
export function formatLocalSyncTime(iso?: string | null, now = new Date()): string {
  if (!iso) return "尚未同步";
  const normalized = /([zZ]|[+-]\d{2}:\d{2})$/.test(iso) ? iso : `${iso}Z`;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) {
    return iso.slice(0, 16).replace("T", " ");
  }
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  const dayDiff = Math.round((todayStart - targetStart) / 86_400_000);
  if (dayDiff === 0) return `今天 ${hh}:${mm}`;
  if (dayDiff === 1) return `昨天 ${hh}:${mm}`;
  if (dt.getFullYear() === now.getFullYear()) {
    return `${dt.getMonth() + 1}月${dt.getDate()}日 ${hh}:${mm}`;
  }
  return `${dt.getFullYear()}/${dt.getMonth() + 1}/${dt.getDate()} ${hh}:${mm}`;
}

/** Plain-language summary for sync runs/jobs without misleading "发现 12 / 入库 0" counters. */
export function formatHumanSyncResult(input: {
  readonly status?: string | null;
  readonly activities_upserted?: number | null;
  readonly wellness_days?: number | null;
  readonly wellness_seen?: number | null;
  readonly errors_count?: number | null;
  readonly error?: string | null;
  readonly error_summary?: string | null;
}): string {
  const s = (input.status || "").toLowerCase();
  if (s === "failed" || s === "error") {
    return input.error || input.error_summary || "同步失败，请稍后重试";
  }
  if (s === "cancelled" || s === "canceled") {
    return "已手动取消";
  }
  const added = input.activities_upserted ?? 0;
  const wellness = input.wellness_days ?? input.wellness_seen ?? 0;
  const parts: string[] = [];
  if (added > 0) parts.push(`更新 ${added} 条活动`);
  if (wellness > 0) parts.push(`更新 ${wellness} 天体征`);
  if (parts.length === 0) {
    return s === "partial" ? "部分完成，无新增记录" : "数据已是最新";
  }
  if ((input.errors_count ?? 0) > 0) {
    parts.push(`${input.errors_count} 项异常`);
  }
  return parts.join(" · ");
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
