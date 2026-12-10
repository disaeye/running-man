import { NO_VALUE } from "@shared/lib/use-data-state";
import type { BadgeVariant } from "@shared/ui/Badge";
import type {
  ConsoleInboundEvent,
  ConsoleQueueRunItem,
  ConsoleRunStatus,
  EvalReviewStatus,
  ModelCapability,
  ProviderProtocol,
} from "@features/agent-console/types";

export interface StatusMeta {
  readonly label: string;
  readonly variant: BadgeVariant;
}

export const RUN_STATUS_META: Record<ConsoleRunStatus, StatusMeta> = {
  queued: { label: "排队中", variant: "neutral" },
  accepted: { label: "已受理", variant: "info" },
  running: { label: "执行中", variant: "info" },
  awaiting_input: { label: "等待输入", variant: "info" },
  produced: { label: "已生成", variant: "success" },
  completed: { label: "已完成", variant: "success" },
  blocked: { label: "预算拦截", variant: "warning" },
  short_circuited: { label: "红线拦截", variant: "warning" },
  aborted: { label: "已中止", variant: "warning" },
  cancelled: { label: "已取消", variant: "warning" },
  failed: { label: "失败", variant: "error" },
};

export const QUEUE_STATUS_META: Record<ConsoleQueueRunItem["status"], StatusMeta> = {
  queued: { label: "排队中", variant: "neutral" },
  running: { label: "执行中", variant: "info" },
  completed: { label: "已完成", variant: "success" },
  failed: { label: "失败", variant: "error" },
  cancelled: { label: "已取消", variant: "warning" },
};

export const EVENT_STATUS_META: Record<ConsoleInboundEvent["status"], StatusMeta> = {
  received: { label: "待处理", variant: "info" },
  processed: { label: "已处理", variant: "success" },
  ignored: { label: "已忽略", variant: "neutral" },
  failed: { label: "处理失败", variant: "error" },
};

export const EVAL_STATUS_META: Record<EvalReviewStatus, StatusMeta> = {
  pending: { label: "待审校", variant: "info" },
  golden_candidate: { label: "黄金候选", variant: "warning" },
  reviewed: { label: "已复核", variant: "success" },
  archived: { label: "已归档", variant: "neutral" },
};

export const ROUTE_KIND_LABEL: Record<string, string> = {
  chat_primary: "主对话",
  chat_fast: "快速",
  decision: "决策",
  guardrail: "安全护栏",
};

export const JOB_MODE_LABEL: Record<string, string> = {
  scheduled: "定时巡检",
  event_driven: "事件驱动",
  synchronous_tx: "同步事务",
  pg_notify: "热重载监听",
  on_demand: "按需触发",
  manual: "手动触发",
};

export const EVENT_TYPE_LABEL: Record<string, string> = {
  workout_synced: "训练同步",
  plan_committed: "计划提交",
  plan_draft_rejected: "草案拒绝",
  notification_raised: "主动提醒",
  horizon_window_due: "时间窗口到期",
  account_deleted: "账户注销",
};

export const PROTOCOL_LABEL: Record<ProviderProtocol, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Gemini",
};

export const CAPABILITY_LABEL: Record<ModelCapability, string> = {
  chat: "对话",
  decision: "决策",
  embedding: "嵌入",
};

export const SPORT_OPTIONS = [
  { value: "running", label: "跑步" },
  { value: "cycling", label: "骑行" },
  { value: "swimming", label: "游泳" },
  { value: "strength", label: "力量" },
  { value: "general", label: "通用" },
] as const;

export const TOPIC_OPTIONS = [
  { value: "general", label: "综合主题" },
  { value: "endurance_physiology", label: "耐力生理" },
  { value: "training_structure", label: "训练结构" },
  { value: "recovery_sleep", label: "恢复与睡眠" },
  { value: "nutrition", label: "运动营养与补给" },
  { value: "injury_prevention", label: "伤病预防" },
  { value: "rehabilitation", label: "伤后康复" },
  { value: "pacing_race", label: "配速与比赛" },
] as const;

export const INJURY_OPTIONS = [
  { value: "none", label: "无特定伤病" },
  { value: "knee", label: "膝关节" },
  { value: "it_band", label: "髂胫束" },
  { value: "achilles", label: "跟腱" },
  { value: "shin", label: "胫骨" },
  { value: "hamstring", label: "腘绳肌" },
  { value: "hip", label: "髋部" },
  { value: "ankle", label: "踝关节" },
  { value: "back", label: "腰背" },
  { value: "shoulder", label: "肩部" },
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatShortId(id: string): string {
  const clean = id.trim();
  return clean.length > 8 ? clean.slice(0, 8) : clean;
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return NO_VALUE;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return NO_VALUE;
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatFullTime(iso: string | null | undefined): string {
  if (!iso) return NO_VALUE;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return NO_VALUE;
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function formatCostUsd(usd: number | null | undefined): string {
  const val = typeof usd === "number" && Number.isFinite(usd) ? usd : 0;
  if (val === 0) return "$0.00";
  if (val < 0.01) return `$${val.toFixed(4)}`;
  return `$${val.toFixed(2)}`;
}

export function buildConsoleConclusion(params: {
  readonly configReady: boolean;
  readonly enabled: boolean;
  readonly costPct: number;
  readonly boundCount: number;
}): string {
  if (!params.configReady) return "正在同步服务端运行状态与日费用配额。";
  if (!params.enabled) return "智能体对话入口已暂停，仅保留后台只读台账与配置修改。";
  if (params.costPct >= 80) {
    return `今日费用已达日限额 ${params.costPct}%，建议关注模型调用频次与策略上限。`;
  }
  if (params.boundCount < 2) {
    return "服务运行中，建议在「模型与策略」完善对话与快速模型绑定。";
  }
  return "智能体服务运行正常，护栏与日费用配额均在安全区间内。";
}
