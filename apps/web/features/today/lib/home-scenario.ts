import type { BadgeVariant } from "@shared/ui/Badge";
import { zoneFor } from "@shared/lib/metric-zone";
import type { ActivitySummary } from "@shared/types/activity";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import type { ActivePlan } from "@features/goals/hooks/useActivePlan";
import type { PlanAdjustment } from "@features/goals/hooks/usePlanAdjustments";
import type { CoachContext, CoachReadiness, CoachRecommendation } from "../hooks/useCoachContext";
import type { BaselineCorridorItem } from "./athlete-corridors";
import { readinessFactorLabel } from "./readiness-presentation";

export type HomeScenario =
  | "empty"
  | "stale"
  | "activity_only"
  | "readiness_only"
  | "training_plan";

export type DayPhase = "pre_workout" | "post_workout" | "rest_day";

export interface HomeVerdict {
  readonly tone: BadgeVariant;
  readonly badge: string;
  readonly headline: string;
  readonly detail: string;
}

export interface HomeScenarioState {
  readonly scenario: HomeScenario;
  readonly dayPhase: DayPhase;
  readonly staleDays: number | null;
  readonly verdict: HomeVerdict;
}

export interface ResolveHomeScenarioInput {
  readonly today: string;
  readonly hasData: boolean;
  readonly lastActivityDay: string | null;
  readonly lastWellnessDay: string | null;
  readonly assessedScore: number | null;
  readonly readiness: CoachReadiness | null;
  readonly decision: CoachRecommendation | null;
  readonly corridors: readonly BaselineCorridorItem[];
  readonly latestPmc: { readonly tsb: number; readonly acwr: number | null } | null;
  readonly recentLoad: CoachContext["recent_load"] | null;
  readonly todayEvent: CalendarEventDTO | null;
  readonly completedToday: ActivitySummary | null;
  readonly activePlan: ActivePlan | null;
  readonly pendingAdjustments: readonly PlanAdjustment[];
}

function diffDays(fromIso: string | null, toIso: string): number | null {
  if (!fromIso) return null;
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

function normalizeZh(text: string): string {
  return text.replace(/,\s*/g, "，").replace(/\b(\d+)\s*min\b/g, "$1 分钟");
}

function buildReadinessVerdict(input: ResolveHomeScenarioInput): HomeVerdict {
  const { readiness, assessedScore, corridors, decision } = input;
  const level = readiness?.level ?? "moderate";
  const neg = (readiness?.factors ?? [])
    .filter((f) => f.impact === "negative")
    .map((f) => f.detail?.trim() || readinessFactorLabel(f.name))
    .slice(0, 1)[0];

  if (level === "rest") {
    return {
      tone: "error",
      badge: "优先恢复",
      headline: "身体疲劳信号明显，今天建议休跑恢复",
      detail: neg ? normalizeZh(neg) : "多项恢复指标偏离个人基线，先保证睡眠与低负荷。",
    };
  }
  if (level === "recovery") {
    return {
      tone: "warning",
      badge: "控制强度",
      headline: "状态略偏疲劳，今天上限控制在轻松有氧",
      detail: neg ? normalizeZh(neg) : "建议缩短时长或降档为轻松跑，避免硬顶强度课。",
    };
  }
  if (level === "high" || (assessedScore != null && assessedScore >= 75)) {
    return {
      tone: "success",
      badge: "状态在线",
      headline: "恢复良好，今天可以正常安排质量课",
      detail:
        corridors.length > 0 && corridors.every((c) => c.status === "ok")
          ? "HRV、心率与近期负荷均在个人基线内，执行空间充足。"
          : normalizeZh(decision?.reason ?? "恢复指标稳定，按原定节奏推进即可。"),
    };
  }
  return {
    tone: "info",
    badge: "状态平稳",
    headline: "状态处于常态区间，按常规节奏训练即可",
    detail: neg ? `${normalizeZh(neg)} · 留意体感即可` : "各项指标平稳，可完成常规有氧或节奏训练。",
  };
}

function buildActivityLoadVerdict(input: ResolveHomeScenarioInput): HomeVerdict {
  const tsb = input.latestPmc?.tsb ?? null;
  const acwr = input.latestPmc?.acwr ?? null;
  const acwrZone = zoneFor("acwr", acwr);
  const tsbZone = zoneFor("tsb", tsb);

  const highLoad =
    acwrZone?.tone === "danger" ||
    acwrZone?.tone === "caution" ||
    tsbZone?.tone === "danger";

  if (highLoad) {
    return {
      tone: "warning",
      badge: acwrZone?.label ?? tsbZone?.label ?? "负荷偏高",
      headline: "近期训练负荷偏高，今天建议轻松跑或休跑",
      detail: `当前负荷比 ${acwr != null ? acwr.toFixed(2) : "偏高"}，先给身体 1–2 天吸收期更能稳住状态。`,
    };
  }
  if (tsbZone?.tone === "safe" && tsb != null && tsb > 0) {
    return {
      tone: "success",
      badge: tsbZone.label,
      headline: "近期恢复充分，今天适合安排节奏跑或间歇",
      detail: `当前新鲜度 TSB +${Math.round(tsb)}，体能储备充足，可承接较高质量刺激。`,
    };
  }
  return {
    tone: "info",
    badge: acwrZone?.label ?? tsbZone?.label ?? "常态训练",
    headline: "近期跑量与负荷平稳，适合按自己节奏正常训练",
    detail:
      tsb != null
        ? `当前状态平衡值 TSB ${tsb >= 0 ? "+" : ""}${Math.round(tsb)}，维持稳定有氧积累即可。`
        : "保持规律有氧节奏，跑后留意体感反馈即可。",
  };
}

export function resolveHomeScenario(input: ResolveHomeScenarioInput): HomeScenarioState {
  if (!input.hasData) {
    return {
      scenario: "empty",
      dayPhase: "rest_day",
      staleDays: null,
      verdict: {
        tone: "info",
        badge: "开始使用",
        headline: "连接数据源或上传首条跑步记录",
        detail: "接入后即可自动评估负荷趋势与恢复状态。",
      },
    };
  }

  const actDays = diffDays(input.lastActivityDay, input.today);
  const wellDays = diffDays(input.lastWellnessDay, input.today);
  const freshestDays =
    actDays != null && wellDays != null
      ? Math.min(actDays, wellDays)
      : (actDays ?? wellDays);

  const dayPhase: DayPhase = input.completedToday
    ? "post_workout"
    : input.todayEvent
      ? "pre_workout"
      : "rest_day";

  const hasPlan = Boolean(
    input.todayEvent ||
      input.pendingAdjustments.length > 0 ||
      (input.activePlan?.week_sessions?.length ?? 0) > 0,
  );

  if (freshestDays != null && freshestDays >= 7 && !input.completedToday && !hasPlan) {
    return {
      scenario: "stale",
      dayPhase,
      staleDays: freshestDays,
      verdict: {
        tone: "warning",
        badge: "数据待更新",
        headline: `距上次记录已过去 ${freshestDays} 天，同步后恢复最新判断`,
        detail: "为避免拿过期数据误判今日状态，先同步最近一次跑步或健康记录。",
      },
    };
  }

  if (hasPlan) {
    return {
      scenario: "training_plan",
      dayPhase,
      staleDays: freshestDays,
      verdict:
        input.assessedScore != null
          ? buildReadinessVerdict(input)
          : buildActivityLoadVerdict(input),
    };
  }

  if (input.assessedScore != null && (wellDays == null || wellDays <= 3)) {
    return {
      scenario: "readiness_only",
      dayPhase,
      staleDays: freshestDays,
      verdict: buildReadinessVerdict(input),
    };
  }

  return {
    scenario: "activity_only",
    dayPhase,
    staleDays: freshestDays,
    verdict: buildActivityLoadVerdict(input),
  };
}
