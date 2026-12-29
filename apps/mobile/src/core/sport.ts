import type { ActivitySummary } from "./types";
import { formatDistanceKm, formatDuration, formatPaceFromSpeed } from "./format";

export interface SessionSetDetail {
  readonly id: number;
  readonly set_number: number;
  readonly weight_kg?: number | null;
  readonly reps: number;
  readonly duration_s?: number | null;
  readonly is_per_side?: boolean;
  readonly rpe?: number | null;
  readonly set_type?: string | null;
  readonly rest_seconds?: number | null;
  readonly completed: boolean;
  readonly estimated_1rm_kg?: number | null;
}

export interface SessionExerciseDetail {
  readonly id: number;
  readonly exercise_id: number;
  readonly order_index: number;
  readonly notes?: string | null;
  readonly name_cn: string;
  readonly name_en: string;
  readonly category: string;
  readonly equipment?: string | null;
  readonly runner_tier?: string;
  readonly runner_chain?: string | null;
  readonly metric_mode?: string;
  readonly is_unilateral?: boolean;
  readonly sets: readonly SessionSetDetail[];
}

export interface StrengthSessionDetail {
  readonly activity_id: string;
  readonly start_time: string;
  readonly sport: string;
  readonly source: string;
  readonly name?: string | null;
  readonly duration_s?: number | null;
  readonly avg_hr?: number | null;
  readonly rpe?: number | null;
  readonly source_training_load?: number | null;
  readonly notes?: string | null;
  readonly exercises: readonly SessionExerciseDetail[];
}

const STRENGTH_TOKENS = [
  "weight",
  "strength",
  "workout",
  "crossfit",
  "core",
  "yoga",
  "pilates",
  "hiit",
  "gym",
  "力量",
];

const RUN_TOKENS = ["run", "trail", "treadmill", "marathon", "track", "跑"];

export function isStrengthSport(sport?: string | null): boolean {
  if (!sport) return false;
  const s = sport.toLowerCase();
  return STRENGTH_TOKENS.some((tok) => s.includes(tok));
}

export function isRunningSport(sport?: string | null): boolean {
  if (!sport) return true;
  const s = sport.toLowerCase();
  return RUN_TOKENS.some((tok) => s.includes(tok));
}

export function getSportTag(sport?: string | null): string {
  if (isStrengthSport(sport)) return "力量";
  if (isRunningSport(sport)) return "实跑";
  return sport || "运动";
}

export function formatActivityCardMeta(act: ActivitySummary): string {
  if (isStrengthSport(act.sport_type)) {
    const parts = [formatDuration(act.moving_time_s)];
    if (act.average_heartrate) parts.push(`均心率 ${Math.round(act.average_heartrate)} bpm`);
    if (act.tss) parts.push(`负荷 ${Math.round(act.tss)}`);
    else if (act.calories) parts.push(`${Math.round(act.calories)} kcal`);
    if (act.rpe) parts.push(`RPE ${act.rpe}`);
    return parts.join(" · ");
  }
  const parts = [
    formatDistanceKm(act.distance_m),
    formatDuration(act.moving_time_s),
    formatPaceFromSpeed(act.average_speed),
  ];
  if (act.average_heartrate) parts.push(`${Math.round(act.average_heartrate)} bpm`);
  return parts.join(" · ");
}

const CHAIN_LABELS: Record<string, string> = {
  posterior_chain: "后侧链",
  quad_knee: "股四头肌 / 膝稳",
  single_leg: "单腿稳定",
  calf_ankle: "小腿 / 踝跟腱",
  core_trunk: "核心躯干",
  upper_posture: "上肢与跑姿",
};

export function formatRunnerChain(chain?: string | null): string | null {
  if (!chain) return null;
  return CHAIN_LABELS[chain] ?? chain;
}

export function computeStrengthSessionStats(session: StrengthSessionDetail | null): {
  exerciseCount: number;
  totalSets: number;
  totalVolumeKg: number;
  bestE1rmKg: number | null;
} {
  if (!session) {
    return { exerciseCount: 0, totalSets: 0, totalVolumeKg: 0, bestE1rmKg: null };
  }
  let totalSets = 0;
  let totalVolumeKg = 0;
  let bestE1rmKg: number | null = null;
  for (const ex of session.exercises) {
    for (const st of ex.sets) {
      if (!st.completed) continue;
      totalSets += 1;
      const sideFactor = st.is_per_side ? 2 : 1;
      if (st.weight_kg && st.weight_kg > 0 && st.reps > 0) {
        totalVolumeKg += st.weight_kg * st.reps * sideFactor;
      }
      if (st.estimated_1rm_kg && (bestE1rmKg === null || st.estimated_1rm_kg > bestE1rmKg)) {
        bestE1rmKg = st.estimated_1rm_kg;
      }
    }
  }
  return {
    exerciseCount: session.exercises.length,
    totalSets,
    totalVolumeKg: Math.round(totalVolumeKg),
    bestE1rmKg: bestE1rmKg !== null ? Math.round(bestE1rmKg * 10) / 10 : null,
  };
}
