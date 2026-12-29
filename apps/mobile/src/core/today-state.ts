import type { HomeSummary } from "./types";
import { daysUntil } from "./format";

export type TodayMode =
  | "unsynced"
  | "race_day"
  | "post_workout"
  | "pre_workout"
  | "morning"
  | "evening"
  | "rest_day";

export interface DynamicTodayContext {
  readonly mode: TodayMode;
  readonly greeting: string;
  readonly badgeLabel: string;
  readonly primaryHint: string;
  readonly promptSuggestions: readonly string[];
}

export function resolveTodayState(summary: HomeSummary | null, now: Date = new Date()): DynamicTodayContext {
  const hour = now.getHours();
  const greeting =
    hour < 11 ? "早上好" : hour < 14 ? "中午好" : hour < 18 ? "下午好" : "晚上好";

  if (!summary) {
    return {
      mode: "unsynced",
      greeting,
      badgeLabel: "尚未同步",
      primaryHint: "下拉刷新或前往数据管理同步 Intervals.icu 训练数据。",
      promptSuggestions: ["今天适合做什么训练？", "帮我检查最近的数据同步状态"],
    };
  }

  const primaryGoal = summary.goals?.find((g) => g.status !== "completed" && g.target_date);
  const raceDays = primaryGoal ? daysUntil(primaryGoal.target_date, summary.today) : null;
  if (raceDays === 0) {
    return {
      mode: "race_day",
      greeting,
      badgeLabel: "比赛日",
      primaryHint: `今天是 ${primaryGoal?.name ?? "目标比赛"}，保持节奏与补给策略。`,
      promptSuggestions: ["帮我确认今天的分段配速策略", "赛前热身和补给需要注意什么？"],
    };
  }

  const hasTodayActivity = (summary.today_activities?.length ?? 0) > 0;
  if (hasTodayActivity) {
    const latest = summary.today_activities![0]!;
    const needsRpe = latest.rpe === null || latest.rpe === undefined;
    return {
      mode: "post_workout",
      greeting,
      badgeLabel: needsRpe ? "训练完成 · 待填 RPE" : "今日已完成",
      primaryHint: needsRpe
        ? "已完成今日训练，建议记录主观感受 RPE 以便优化明日负荷。"
        : "今日训练已达标，注意补水、营养与晚间恢复。",
      promptSuggestions: ["分析我今天的训练完成质量", "根据今天表现，明天需要调整吗？"],
    };
  }

  const hasPlannedWorkout = (summary.today_events?.length ?? 0) > 0;
  if (!hasPlannedWorkout) {
    return {
      mode: "rest_day",
      greeting,
      badgeLabel: "主动恢复日",
      primaryHint: "今日无计划课表，关注睡眠与 HRV，让体能完成超量恢复。",
      promptSuggestions: ["今天休息日适合做哪些拉伸或力量？", "最近一周恢复趋势怎么样？"],
    };
  }

  if (hour >= 20) {
    return {
      mode: "evening",
      greeting,
      badgeLabel: "晚间复盘",
      primaryHint: "今日计划尚未执行，可决定改为休息日或顺延至明日。",
      promptSuggestions: ["今天没来得及跑，帮我重新安排本周计划", "总结一下我本周的训练负荷"],
    };
  }

  if (hour >= 11) {
    return {
      mode: "pre_workout",
      greeting,
      badgeLabel: "待执行训练",
      primaryHint: "开跑前确认热身、主课配速区间与执行要点。",
      promptSuggestions: ["今天这节训练课的关键配速与心率怎么控制？", "如果今天感觉偏累，怎么微调？"],
    };
  }

  return {
    mode: "morning",
    greeting,
    badgeLabel: "晨间决策",
    primaryHint: "结合今晨准备度与恢复信号，决定是否按原计划执行。",
    promptSuggestions: ["为什么今天建议这样训练？", "我现在的恢复状态适合上强度吗？"],
  };
}
