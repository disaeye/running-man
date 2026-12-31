import { addDaysIso } from "./format";
import { computeHrvCorridor, deriveFallbackDiagnosis, parseReadinessFactors } from "./readiness-attribution";
import type { HomeSummary, HrvTrendSummary, PlanAdjustment, PlanPaceTarget, ReadinessDiagnosis, WellnessEntry } from "./types";

export type RawObj = Record<string, unknown>;

export function asObj(v: unknown): RawObj {
  return v && typeof v === "object" ? (v as RawObj) : {};
}

export function asStr(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

export function asNum(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function asStrArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
}

interface ParsedReading {
  readonly value: number | null;
  readonly observedOn: string | null;
}

function extractReading(raw: unknown): ParsedReading {
  const direct = asNum(raw);
  if (direct !== null) return { value: direct, observedOn: null };
  if (raw && typeof raw === "object") {
    const obj = asObj(raw);
    return {
      value: asNum(obj.value),
      observedOn: asStr(obj.observed_on),
    };
  }
  return { value: null, observedOn: null };
}

function latestWellnessMetric(
  wellness90d: readonly WellnessEntry[],
  todayIso: string | null,
  pick: (w: WellnessEntry) => number | null,
  maxAgeDays = 2,
): ParsedReading {
  const cutoff = todayIso ? addDaysIso(todayIso, -maxAgeDays) : null;
  for (let i = wellness90d.length - 1; i >= 0; i -= 1) {
    const w = wellness90d[i];
    if (!w) continue;
    if (todayIso && w.day && w.day > todayIso) continue;
    if (cutoff && w.day && w.day < cutoff) break;
    const val = pick(w);
    if (val !== null && val > 0) {
      return { value: val, observedOn: w.day || null };
    }
  }
  return { value: null, observedOn: null };
}

const READINESS_LEVEL_MAP: Record<string, { label: string; band: string }> = {
  high: { label: "状态饱满", band: "green" },
  moderate: { label: "状态良好", band: "green" },
  recovery: { label: "偏疲惫 · 轻度恢复", band: "amber" },
  rest: { label: "急需休整", band: "red" },
};

const ACTION_LABEL_MAP: Record<string, string> = {
  proceed: "按计划执行",
  follow_plan: "按计划执行",
  train: "自由训练",
  modify: "建议微调强度",
  easy_only: "建议降级为轻松有氧",
  recover: "建议轻度恢复跑",
  recovery: "建议轻度恢复跑",
  rest: "建议主动休息",
};

const WORKOUT_TYPE_LABEL_MAP: Record<string, string> = {
  endurance: "有氧耐力跑",
  easy: "轻松有氧跑",
  recovery: "恢复跑",
  quality: "强度质量课",
  threshold: "乳酸阈值跑",
  tempo: "节奏跑",
  interval: "间歇跑",
  repetition: "速度间歇",
  long: "长距离有氧",
  marathon: "马拉松配速跑",
  rest: "主动休息",
  strength: "力量训练",
  workout: "计划训练",
  run: "跑步训练",
};

const DISTANCE_LABEL_MAP: Record<string, string> = {
  "5K": "5公里",
  "5k": "5公里",
  "10K": "10公里",
  "10k": "10公里",
  half_marathon: "半程马拉松",
  "Half Marathon": "半程马拉松",
  marathon: "全程马拉松",
  Marathon: "全程马拉松",
};

export function mapDistanceLabel(raw: string | null): string {
  if (!raw) return "比赛";
  return DISTANCE_LABEL_MAP[raw] ?? raw;
}

function weeksBetween(start: string | null, end: string | null): number | undefined {
  if (!start || !end) return undefined;
  const s = new Date(`${start.slice(0, 10)}T00:00:00Z`).getTime();
  const e = new Date(`${end.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return undefined;
  return Math.max(1, Math.round((e - s) / (7 * 86_400_000)));
}

export function normalizeWellnessEntry(raw: unknown): WellnessEntry {
  const o = asObj(raw);
  return {
    day: asStr(o.day) ?? "",
    sleep_secs: asNum(o.sleep_secs),
    hrv: asNum(o.hrv),
    hrv_sdnn: asNum(o.hrv_sdnn),
    resting_hr: asNum(o.resting_hr),
    avg_sleeping_hr: asNum(o.avg_sleeping_hr),
    weight_kg: asNum(o.weight_kg) ?? asNum(o.weight),
    readiness_score: asNum(o.readiness_score) ?? asNum(o.source_readiness),
    sleep_score: asNum(o.sleep_score),
    sleep_quality: asNum(o.sleep_quality),
    deep_sleep_s: asNum(o.deep_sleep_s),
    rem_sleep_s: asNum(o.rem_sleep_s),
    light_sleep_s: asNum(o.light_sleep_s),
    awake_sleep_s: asNum(o.awake_sleep_s),
    sleep_start: asStr(o.sleep_start),
    sleep_end: asStr(o.sleep_end),
    sleep_stages: Array.isArray(o.sleep_stages) ? (o.sleep_stages as WellnessEntry["sleep_stages"]) : null,
    sleep_source: asStr(o.sleep_source),
    spo2: asNum(o.spo2),
    respiration_rate: asNum(o.respiration_rate),
    skin_temp_deviation: asNum(o.skin_temp_deviation),
    steps: asNum(o.steps),
    vo2max: asNum(o.vo2max),
  };
}

export function normalizeAdjustment(raw: unknown): PlanAdjustment {
  const o = asObj(raw);
  const summary = asStr(o.summary) ?? asStr(o.trigger_summary) ?? asStr(o.reason);
  const eventTitle = asStr(o.event_title);
  const eventDate = asStr(o.event_date);
  const rawChanges = Array.isArray(o.changes) ? (o.changes as PlanAdjustment["changes"]) : undefined;
  const derivedChanges =
    rawChanges && rawChanges.length > 0
      ? rawChanges
      : eventTitle || eventDate
        ? [{ date: eventDate ?? undefined, original_title: eventTitle, proposed_title: summary }]
        : undefined;
  return {
    id: asStr(o.id) ?? asStr(o.adjustment_id) ?? "",
    status: asStr(o.status),
    reason: asStr(o.reason) ?? asStr(o.trigger_type),
    summary,
    load_delta_pct: asNum(o.load_delta_pct) ?? asNum(o.adjustment_pct),
    changes: derivedChanges,
  };
}

export function normalizeActivePlan(raw: unknown): HomeSummary["active_plan"] {
  if (!raw || typeof raw !== "object") return null;
  const ap = asObj(raw);
  const weekPlannedDistM = asNum(ap.week_planned_distance_m);
  const weekActualDistM = asNum(ap.week_actual_distance_m);
  const targetDistanceKm =
    asNum(ap.target_distance_km) ??
    (weekPlannedDistM !== null ? Math.round((weekPlannedDistM / 1000) * 10) / 10 : null);
  const weekActualDistanceKm =
    asNum(ap.week_actual_distance_km) ??
    (weekActualDistM !== null ? Math.round((weekActualDistM / 1000) * 10) / 10 : null);

  const sessions = Array.isArray(ap.week_sessions) ? ap.week_sessions.map(asObj) : [];
  let countedRuns = 0;
  let countedStrength = 0;
  for (const s of sessions) {
    const t = `${asStr(s.training_type) ?? ""} ${asStr(s.title) ?? ""}`.toLowerCase();
    if (t.includes("strength") || t.includes("力量") || t.includes("weight")) countedStrength += 1;
    else if (t && !t.includes("rest") && !t.includes("休息")) countedRuns += 1;
  }

  const phases = Array.isArray(ap.phases)
    ? ap.phases.map((item) => {
        const ph = asObj(item);
        const weeks = asNum(ph.weeks) ?? weeksBetween(asStr(ph.start_date), asStr(ph.end_date));
        const targetM = asNum(ph.target_weekly_distance_m);
        return {
          name: asStr(ph.label) ?? asStr(ph.name) ?? "阶段",
          status: asStr(ph.status) ?? (ph.is_current ? "进行中" : undefined),
          weeks,
          is_current: Boolean(ph.is_current),
          target_weekly_distance_km: targetM !== null ? Math.round(targetM / 1000) : null,
        };
      })
    : undefined;

  const trainingPaces: PlanPaceTarget[] | undefined = Array.isArray(ap.training_paces)
    ? ap.training_paces.map((item) => {
        const tp = asObj(item);
        return {
          key: asStr(tp.key) ?? "",
          label: asStr(tp.label) ?? asStr(tp.key) ?? "",
          min_s_per_km: asNum(tp.min_s_per_km),
          max_s_per_km: asNum(tp.max_s_per_km),
        };
      })
    : undefined;

  const goalName = asStr(ap.goal_name) ?? asStr(ap.goal_title);
  const currentPhase = asStr(ap.current_phase);
  const hasGoalId = asStr(ap.goal_id) !== null || asNum(ap.goal_id) !== null;
  const hasPhases = Boolean(phases && phases.length > 0);
  const plannedTss = asNum(ap.week_planned_tss);
  if (!hasGoalId && !goalName && !currentPhase && !hasPhases && targetDistanceKm === null && (plannedTss === null || plannedTss <= 0) && sessions.length === 0) {
    return null;
  }

  return {
    goal_name: goalName,
    current_phase: currentPhase,
    week_index: asNum(ap.week_index) ?? asNum(ap.phase_week_number),
    total_weeks: asNum(ap.total_weeks) ?? asNum(ap.phase_total_weeks),
    target_distance_km: targetDistanceKm,
    week_actual_distance_km: weekActualDistanceKm,
    week_actual_tss: asNum(ap.week_actual_tss),
    week_planned_tss: asNum(ap.week_planned_tss),
    plan_progress_pct: asNum(ap.plan_progress_pct),
    target_runs: asNum(ap.target_runs) ?? (sessions.length > 0 ? countedRuns : null),
    target_strength: asNum(ap.target_strength) ?? (sessions.length > 0 ? countedStrength : null),
    training_paces: trainingPaces,
    phases,
  };
}

export function normalizeCoachContext(
  raw: unknown,
  activePlan: HomeSummary["active_plan"],
  wellness90d: readonly WellnessEntry[] = [],
  todayIso: string | null = null,
): HomeSummary["coach_context"] {
  if (!raw || typeof raw !== "object") return undefined;
  const cc = asObj(raw);
  const rd = asObj(cc.readiness);
  const readings = asObj(rd.readings);
  const rec = asObj(cc.recommendation);
  const rl = asObj(cc.recent_load);
  const rs = asObj(cc.recovery_signals);
  const pa = asObj(cc.plan_adherence);

  const level = asStr(rd.level);
  const levelInfo = level ? READINESS_LEVEL_MAP[level.toLowerCase()] : undefined;

  const action = asStr(rec.action);
  const actionKey = action?.toLowerCase() ?? "";
  const workoutType = asStr(rec.workout_type);
  const workoutTypeLabel = workoutType
    ? WORKOUT_TYPE_LABEL_MAP[workoutType.toLowerCase()] ?? workoutType
    : null;
  const rawDurationMin = asNum(rec.duration_min);
  const durationMin =
    rawDurationMin !== null && rawDurationMin > 0 && actionKey !== "rest" && actionKey !== "follow_plan"
      ? Math.max(actionKey === "recover" || actionKey === "recovery" ? 25 : 30, Math.round(rawDurationMin))
      : rawDurationMin;
  const actionLabel = action ? ACTION_LABEL_MAP[actionKey] ?? action : null;
  const headlineParts =
    actionKey === "train" || actionKey === "recover" || actionKey === "recovery"
      ? [workoutTypeLabel ?? actionLabel, durationMin ? `${Math.round(durationMin)} 分钟` : null]
      : actionKey === "rest"
        ? [actionLabel]
        : [actionLabel, workoutTypeLabel, durationMin ? `${Math.round(durationMin)} 分钟` : null];
  const derivedHeadline = asStr(rec.headline) ?? (headlineParts.filter(Boolean).join(" · ") || null);

  const rdSleep = extractReading(readings.sleep_secs);
  const rdHrv = extractReading(readings.hrv);
  const rdRhr = extractReading(readings.resting_hr);

  const wSleep = latestWellnessMetric(wellness90d, todayIso, (w) => w.sleep_secs ?? null);
  const wHrv = latestWellnessMetric(wellness90d, todayIso, (w) => w.hrv ?? w.hrv_sdnn ?? null);
  const wRhr = latestWellnessMetric(wellness90d, todayIso, (w) => w.resting_hr ?? null);

  const directSleepHours = asNum(rs.sleep_hours);
  const sleepSecs = rdSleep.value !== null && rdSleep.value > 0 ? rdSleep.value : wSleep.value;
  const sleepHours =
    directSleepHours !== null && directSleepHours > 0
      ? directSleepHours
      : sleepSecs !== null
        ? Math.round((sleepSecs / 3600) * 100) / 100
        : null;
  const sleepObservedOn =
    directSleepHours !== null && directSleepHours > 0
      ? asStr(rs.sleep_observed_on) ?? rdSleep.observedOn ?? wSleep.observedOn
      : rdSleep.value !== null && rdSleep.value > 0
        ? rdSleep.observedOn ?? wSleep.observedOn
        : wSleep.observedOn;

  const directHrv = asNum(rs.hrv);
  const hrvVal = directHrv ?? rdHrv.value ?? wHrv.value ?? null;
  const hrvObservedOn =
    directHrv !== null
      ? asStr(rs.hrv_observed_on) ?? rdHrv.observedOn ?? wHrv.observedOn
      : rdHrv.value !== null
        ? rdHrv.observedOn ?? wHrv.observedOn
        : wHrv.observedOn;

  const directRhr = asNum(rs.resting_hr);
  const rhrVal = directRhr ?? rdRhr.value ?? wRhr.value ?? null;
  const rhrObservedOn =
    directRhr !== null
      ? asStr(rs.rhr_observed_on) ?? rdRhr.observedOn ?? wRhr.observedOn
      : rdRhr.value !== null
        ? rdRhr.observedOn ?? wRhr.observedOn
        : wRhr.observedOn;

  const rawHrvTrend = asObj(rd.hrv_trend);
  const parsedHrvTrend: HrvTrendSummary | null = asStr(rawHrvTrend.status)
    ? {
        avg_7d: asNum(rawHrvTrend.avg_7d),
        baseline_60d: asNum(rawHrvTrend.baseline_60d),
        band_low: asNum(rawHrvTrend.band_low),
        band_high: asNum(rawHrvTrend.band_high),
        status: asStr(rawHrvTrend.status)!,
        score: asNum(rawHrvTrend.score),
      }
    : computeHrvCorridor(wellness90d, todayIso);

  const rawDiag = asObj(rd.diagnosis);
  const tsbVal = asNum(rl.tsb) ?? asNum(rl.current_tsb);
  const scoreVal = asNum(rd.score);
  const parsedDiagnosis: ReadinessDiagnosis | null = asStr(rawDiag.label)
    ? {
        code: asStr(rawDiag.code) ?? "steady_build",
        label: asStr(rawDiag.label)!,
        summary: asStr(rawDiag.summary) ?? "",
        load_state: asStr(rawDiag.load_state) ?? "unknown",
        physio_state: asStr(rawDiag.physio_state) ?? "unknown",
      }
    : deriveFallbackDiagnosis(tsbVal, parsedHrvTrend, sleepHours, scoreVal);

  return {
    readiness: cc.readiness
      ? {
          score: scoreVal,
          level,
          band: asStr(rd.band) ?? levelInfo?.band ?? null,
          label: asStr(rd.label) ?? levelInfo?.label ?? null,
          summary: asStr(rd.summary) ?? asStr(rd.recommendation),
          max_intensity: asStr(rd.max_intensity),
          factors: asStrArray(rd.factors),
          factor_items: parseReadinessFactors(rd.factors),
          diagnosis: parsedDiagnosis,
          hrv_trend: parsedHrvTrend,
        }
      : undefined,
    recommendation: cc.recommendation
      ? {
          action,
          workout_type: workoutType,
          duration_min: durationMin,
          target_tss: asNum(rec.target_tss),
          headline: derivedHeadline,
          rationale: (asStr(rec.rationale) ?? asStr(rec.reason))?.replace(/\bTSS\b/gi, "负荷") ?? null,
          pace_targets: asStrArray(rec.pace_targets),
          risks: asStrArray(rec.risks),
        }
      : undefined,
    recent_load: cc.recent_load
      ? {
          weekly_distance_km: asNum(rl.weekly_distance_km) ?? activePlan?.week_actual_distance_km ?? null,
          weekly_target_km: asNum(rl.weekly_target_km) ?? activePlan?.target_distance_km ?? null,
          weekly_runs: asNum(rl.weekly_runs) ?? activePlan?.target_runs ?? null,
          ctl: asNum(rl.ctl) ?? asNum(rl.current_ctl),
          atl: asNum(rl.atl) ?? asNum(rl.current_atl),
          tsb: asNum(rl.tsb) ?? asNum(rl.current_tsb),
          acwr: asNum(rl.acwr),
          d7_tss: asNum(rl.d7_tss),
          d28_tss: asNum(rl.d28_tss),
          d90_tss: asNum(rl.d90_tss),
        }
      : undefined,
    recovery_signals:
      cc.recovery_signals || cc.readiness || wellness90d.length > 0
        ? {
            sleep_hours: sleepHours,
            sleep_observed_on: sleepObservedOn,
            sleep_avg_7d: asNum(rs.sleep_avg_7d),
            hrv: hrvVal,
            hrv_observed_on: hrvObservedOn,
            resting_hr: rhrVal,
            rhr_observed_on: rhrObservedOn,
            hrv_trend_direction: asStr(rs.hrv_trend_direction),
            rhr_trend_direction: asStr(rs.rhr_trend_direction),
            tsb_recovery_days: asNum(rs.tsb_recovery_days),
          }
        : undefined,
    plan_adherence: cc.plan_adherence
      ? {
          adherence_pct: asNum(pa.adherence_pct),
          completed_tss_7d: asNum(pa.completed_tss_7d),
          planned_tss_7d: asNum(pa.planned_tss_7d),
        }
      : undefined,
  };
}
