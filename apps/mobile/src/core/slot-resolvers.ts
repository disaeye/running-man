import type { ActivitySummary, CalendarEvent, HomeSummary } from "./types";
import { daysUntil, formatClockTime, formatDuration, formatPaceFromSpeed, formatPaceSeconds, formatSleepHours } from "./format";

export type SlotTone = "good" | "warn" | "bad" | "neutral" | "none";

export interface MetricSlot {
  readonly value: string;
  readonly unit?: string;
  readonly label: string;
  readonly tone: SlotTone;
}

export interface DayBarItem {
  readonly lbl: string;
  readonly actual: number;
  readonly plan: number;
  readonly isToday: boolean;
  readonly maxKm: number;
}

export interface BentoLeftModel {
  readonly title: string;
  readonly badge?: { readonly text: string; readonly tone: SlotTone } | null;
  readonly heroValue: string;
  readonly heroUnit: string;
  readonly bars: readonly DayBarItem[];
}

export interface BentoRightModel {
  readonly title: string;
  readonly badge?: { readonly text: string; readonly tone: SlotTone } | null;
  readonly heroValue: string;
  readonly heroTone: SlotTone;
  readonly rows: readonly [readonly [string, string], readonly [string, string]];
}

export interface SpotlightModel {
  readonly mode: "goal" | "pb" | "empty";
  readonly eyebrow: string;
  readonly rightLabel: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly stats?: readonly [readonly [string, string], readonly [string, string], readonly [string, string]];
}

export function isExplicitRestEvent(ev: CalendarEvent | null | undefined): boolean {
  if (!ev) return false;
  const t = `${ev.workout_type ?? ""} ${ev.title ?? ""}`.toLowerCase();
  return /\brest\b|休息|休跑/.test(t);
}

function weightedPaceSec(acts: readonly ActivitySummary[]): number | null {
  let distM = 0;
  let timeS = 0;
  for (const a of acts) {
    if ((a.distance_m ?? 0) > 200 && (a.moving_time_s ?? 0) > 30) {
      distM += a.distance_m ?? 0;
      timeS += a.moving_time_s ?? 0;
    }
  }
  return distM > 0 ? timeS / (distM / 1000) : null;
}

function fastestPaceSec(acts: readonly ActivitySummary[]): number | null {
  let best: number | null = null;
  for (const a of acts) {
    if ((a.distance_m ?? 0) >= 1000 && a.average_speed && a.average_speed > 0.5) {
      const pace = 1000 / a.average_speed;
      if (best == null || pace < best) best = pace;
    }
  }
  return best;
}

export function resolveTodayStripSlots(
  summary: HomeSummary | null,
  weekActs: readonly ActivitySummary[],
): readonly MetricSlot[] | null {
  const rec = summary?.coach_context?.recovery_signals;
  const latestW = summary?.wellness_90d?.[summary.wellness_90d.length - 1];
  const sleepHours = rec?.sleep_hours ?? (latestW?.sleep_secs != null ? latestW.sleep_secs / 3600 : null);
  const hrv = rec?.hrv ?? latestW?.hrv ?? null;
  const rhr = rec?.resting_hr ?? latestW?.resting_hr ?? null;

  // Tier A: Wearable physiological recovery trio (dots only light up when metric exists)
  if (sleepHours != null || hrv != null || rhr != null) {
    return [
      {
        value: sleepHours != null ? formatSleepHours(sleepHours) : "--",
        label: "睡眠",
        tone: sleepHours == null ? "neutral" : sleepHours >= 7 ? "good" : "warn",
      },
      {
        value: hrv != null ? `${Math.round(hrv)}` : "--",
        unit: hrv != null ? "毫秒" : undefined,
        label: "心率变异",
        tone: hrv == null ? "neutral" : "good",
      },
      {
        value: rhr != null ? `${Math.round(rhr)}` : "--",
        unit: rhr != null ? "次/分" : undefined,
        label: "静息心率",
        tone: rhr == null ? "neutral" : "good",
      },
    ];
  }

  // Tier B1: No wearable data, but PMC model has >= 3 days
  const pmc = summary?.pmc_14d ?? [];
  const latestPmc = pmc[pmc.length - 1];
  const weekKm = weekActs.reduce((acc, a) => acc + (a.distance_m ?? 0) / 1000, 0);
  if (pmc.length >= 3 && latestPmc && (latestPmc.tsb != null || latestPmc.ctl != null)) {
    const lastTss = latestPmc.tss ?? weekActs[0]?.tss ?? null;
    const tsb = latestPmc.tsb;
    return [
      { value: weekKm.toFixed(1), unit: "公里", label: "近7天跑量", tone: "neutral" },
      { value: lastTss != null ? `${Math.round(lastTss)}` : "--", label: "近期负荷", tone: "neutral" },
      {
        value: tsb != null ? `${tsb > 0 ? "+" : ""}${tsb.toFixed(1)}` : "--",
        label: "当前状态",
        tone: tsb == null ? "neutral" : tsb >= 0 ? "good" : tsb >= -15 ? "warn" : "bad",
      },
    ];
  }

  // Tier B2: Cold-start (1-2 runs, no PMC yet)
  if (weekActs.length > 0) {
    const avgPace = weightedPaceSec(weekActs);
    return [
      { value: weekKm.toFixed(1), unit: "公里", label: "已记录跑量", tone: "neutral" },
      { value: `${weekActs.length}`, unit: "次", label: "近7天训练", tone: "neutral" },
      { value: avgPace != null ? formatPaceSeconds(avgPace) : "--", label: "平均配速", tone: "neutral" },
    ];
  }

  // Tier C: Brand new 0-data account -> collapse strip cleanly
  return null;
}

export function resolveTodayBentoLeft(
  summary: HomeSummary | null,
  weekActs: readonly ActivitySummary[],
  todayIso: string,
): BentoLeftModel {
  const weekTargetKm = summary?.coach_context?.recent_load?.weekly_target_km ?? summary?.active_plan?.target_distance_km ?? null;
  const weekDoneKm = summary?.coach_context?.recent_load?.weekly_distance_km ?? summary?.active_plan?.week_actual_distance_km ?? null;

  // Tier A: Weekly goal is configured -> Mon..Sun actual vs planned
  if (weekTargetKm != null && weekTargetKm > 0) {
    const base = new Date(`${todayIso}T00:00:00`);
    const dow = (base.getDay() + 6) % 7;
    const mon = new Date(base);
    mon.setDate(base.getDate() - dow);
    const lbls = ["一", "二", "三", "四", "五", "六", "日"];
    const actualByDay = new Map<string, number>();
    for (const a of weekActs) {
      const d = (a.start_time ?? "").slice(0, 10);
      actualByDay.set(d, (actualByDay.get(d) ?? 0) + (a.distance_m ?? 0) / 1000);
    }
    const planByDay = new Map<string, number>();
    for (const ev of (summary?.today_events ?? [])) {
      if (ev.scheduled_date && (ev.target_distance_m ?? 0) > 0) {
        planByDay.set(ev.scheduled_date, (planByDay.get(ev.scheduled_date) ?? 0) + (ev.target_distance_m ?? 0) / 1000);
      }
    }
    const raw = lbls.map((lbl, idx) => {
      const d = new Date(mon);
      d.setDate(mon.getDate() + idx);
      const iso = d.toISOString().slice(0, 10);
      return { lbl, actual: actualByDay.get(iso) ?? 0, plan: planByDay.get(iso) ?? 0, isToday: iso === todayIso };
    });
    const maxKm = Math.max(10, ...raw.map((x) => Math.max(x.actual, x.plan)));
    const actualSum = weekDoneKm ?? raw.reduce((s, r) => s + r.actual, 0);
    return {
      title: "本周跑量",
      heroValue: actualSum.toFixed(1),
      heroUnit: `/ ${Math.round(weekTargetKm)} 公里`,
      bars: raw.map((r) => ({ ...r, maxKm })),
    };
  }

  // Tier B: No weekly goal -> rolling 7 days actual bars ending today
  const base = new Date(`${todayIso}T00:00:00`);
  const dayNames = ["日", "一", "二", "三", "四", "五", "六"];
  const actualByDay = new Map<string, number>();
  for (const a of weekActs) {
    const d = (a.start_time ?? "").slice(0, 10);
    actualByDay.set(d, (actualByDay.get(d) ?? 0) + (a.distance_m ?? 0) / 1000);
  }
  const raw = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(base);
    d.setDate(base.getDate() - (6 - i));
    const iso = d.toISOString().slice(0, 10);
    return { lbl: i === 6 ? "今" : dayNames[d.getDay()]!, actual: actualByDay.get(iso) ?? 0, plan: 0, isToday: i === 6 };
  });
  const maxKm = Math.max(8, ...raw.map((x) => x.actual));
  const total7d = raw.reduce((s, r) => s + r.actual, 0);
  return {
    title: "近7天跑量",
    badge: weekActs.length > 0 ? { text: `${weekActs.length} 次`, tone: "neutral" } : null,
    heroValue: total7d.toFixed(1),
    heroUnit: "公里",
    bars: raw.map((r) => ({ ...r, maxKm })),
  };
}

export function resolveTodayBentoRight(
  summary: HomeSummary | null,
  weekActs: readonly ActivitySummary[],
): BentoRightModel {
  const pmc = summary?.pmc_14d ?? [];
  const latestPmc = pmc[pmc.length - 1];
  const ctlVal = summary?.coach_context?.recent_load?.ctl ?? latestPmc?.ctl ?? null;
  const atlVal = summary?.coach_context?.recent_load?.atl ?? latestPmc?.atl ?? null;
  const tsbVal = summary?.coach_context?.recent_load?.tsb ?? latestPmc?.tsb ?? null;
  const acwrVal = summary?.coach_context?.recent_load?.acwr ?? latestPmc?.acwr ?? (ctlVal && ctlVal > 0 && atlVal != null ? atlVal / ctlVal : null);

  // Tier A: PMC model available
  if (ctlVal != null && atlVal != null && tsbVal != null) {
    const ratioTone: SlotTone = acwrVal == null ? "neutral" : acwrVal > 1.3 ? "bad" : acwrVal > 1.15 ? "warn" : "good";
    const tsbTone: SlotTone = tsbVal >= 0 ? "good" : tsbVal >= -15 ? "warn" : "bad";
    return {
      title: "当前状态",
      badge: { text: `负荷比 ${acwrVal != null ? acwrVal.toFixed(2) : "--"}`, tone: ratioTone },
      heroValue: `${tsbVal > 0 ? "+" : ""}${tsbVal.toFixed(1)}`,
      heroTone: tsbTone,
      rows: [
        ["体能", ctlVal.toFixed(1)],
        ["疲劳", atlVal.toFixed(1)],
      ],
    };
  }

  // Tier B: Cold-start (no PMC yet, but has recent runs)
  if (weekActs.length > 0) {
    const totalSec = weekActs.reduce((s, a) => s + (a.moving_time_s ?? 0), 0);
    const avgPace = weightedPaceSec(weekActs);
    return {
      title: "近期概览",
      badge: { text: "建模中", tone: "neutral" },
      heroValue: `${weekActs.length} 次`,
      heroTone: "neutral",
      rows: [
        ["累计时长", totalSec > 0 ? formatDuration(totalSec) : "--"],
        ["平均配速", avgPace != null ? formatPaceSeconds(avgPace) : "--"],
      ],
    };
  }

  // Tier C: 0 records
  return {
    title: "当前状态",
    badge: { text: "待同步", tone: "neutral" },
    heroValue: "--",
    heroTone: "neutral",
    rows: [
      ["体能", "待积累"],
      ["疲劳", "待积累"],
    ],
  };
}

export function resolveAbilityAnchorSlots(
  summary: HomeSummary | null,
  recentActs: readonly ActivitySummary[],
): readonly MetricSlot[] | null {
  const ab = summary?.ability;
  if (ab?.vdot != null || ab?.threshold_pace_sec != null || ab?.vo2max != null) {
    return [
      {
        value: ab.vdot != null ? ab.vdot.toFixed(1) : "--",
        label: `跑力${summary?.grade?.grade ? ` · ${summary.grade.grade}` : ""}`,
        tone: "none",
      },
      { value: formatPaceSeconds(ab.threshold_pace_sec), label: "乳酸阈值配速", tone: "none" },
      { value: ab.vo2max != null ? ab.vo2max.toFixed(1) : "--", label: "最大摄氧量", tone: "none" },
    ];
  }

  if (recentActs.length > 0) {
    const avgP = weightedPaceSec(recentActs);
    const fastP = fastestPaceSec(recentActs);
    return [
      { value: avgP != null ? formatPaceSeconds(avgP) : "--", label: "近期均速", tone: "none" },
      { value: fastP != null ? formatPaceSeconds(fastP) : "--", label: "最快单次配速", tone: "none" },
      { value: `${recentActs.length}`, unit: "次", label: "有效跑步", tone: "none" },
    ];
  }

  return null;
}

export function resolveMeSpotlight(summary: HomeSummary | null): SpotlightModel {
  const primaryGoal = summary?.goals?.find((g) => g.status !== "completed" && g.target_date) ?? null;
  if (primaryGoal && primaryGoal.target_date) {
    const cd = daysUntil(primaryGoal.target_date, summary?.today);
    const goalPred = summary?.prediction?.predictions?.find(
      (p) => p.distance_m != null && primaryGoal.distance_m != null && Math.abs(p.distance_m - primaryGoal.distance_m) < 1500,
    );
    return {
      mode: "goal",
      eyebrow: "主目标赛事",
      rightLabel: cd != null ? `剩 ${Math.max(0, cd)} 天` : primaryGoal.target_date,
      title: primaryGoal.name,
      stats: [
        ["目标成绩", primaryGoal.target_time_s ? formatClockTime(primaryGoal.target_time_s) : "--"],
        ["当前预测", goalPred?.predicted_time_s ? formatClockTime(goalPred.predicted_time_s) : "积累中"],
        ["比赛日期", primaryGoal.target_date],
      ],
    };
  }

  const bestRec = (summary?.records ?? []).find((r) => (r.best_time_s ?? 0) > 0 || r.value_formatted);
  if (bestRec) {
    const distKm = (bestRec.distance_m ?? 0) / 1000;
    const paceStr =
      distKm > 0 && bestRec.best_time_s && bestRec.best_time_s > 0
        ? formatPaceFromSpeed((bestRec.distance_m ?? 0) / bestRec.best_time_s)
        : "--";
    return {
      mode: "pb",
      eyebrow: "个人最佳里程碑",
      rightLabel: "+ 设新目标",
      title: `${bestRec.distance_label ?? "个人最佳"} 个人纪录`,
      stats: [
        ["最佳成绩", bestRec.value_formatted || formatClockTime(bestRec.best_time_s)],
        ["平均配速", paceStr],
        ["达成日期", bestRec.achieved_at ? bestRec.achieved_at.slice(0, 10) : "--"],
      ],
    };
  }

  return {
    mode: "empty",
    eyebrow: "赛事目标",
    rightLabel: "+ 设定目标",
    title: "设定下一场目标赛事",
    subtitle: "设定后自动解锁赛前倒计时、成绩预测差距与赛前减量期监控。",
  };
}
