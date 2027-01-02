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
  if (isRunningSport(sport)) return "跑步";
  return sport || "运动";
}

export function formatActivityCardMeta(act: ActivitySummary): string {
  if (isStrengthSport(act.sport_type)) {
    const parts = [formatDuration(act.moving_time_s)];
    if (act.average_heartrate) parts.push(`均心率 ${Math.round(act.average_heartrate)} 次/分`);
    if (act.tss) parts.push(`负荷 ${Math.round(act.tss)}`);
    else if (act.calories) parts.push(`${Math.round(act.calories)} 千卡`);
    if (act.rpe) parts.push(`体感 ${act.rpe}`);
    return parts.join(" · ");
  }
  const parts = [
    formatDistanceKm(act.distance_m),
    formatDuration(act.moving_time_s),
    formatPaceFromSpeed(act.average_speed),
  ];
  if (act.average_heartrate) parts.push(`${Math.round(act.average_heartrate)} 次/分`);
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


function inferPhysiologicalRunTitle(act: ActivitySummary): string {
  const distM = act.distance_m ?? 0;
  const durS = act.moving_time_s ?? act.elapsed_time_s ?? 0;
  const hr = act.average_heartrate ?? null;
  const ifVal = act.intensity_factor ?? null;
  const elev = act.total_elevation_gain ?? 0;
  const sportLow = (act.sport_type || "").toLowerCase();

  if (act.is_race) {
    const raw = (act.name || "").trim();
    if (/(马拉松|半马|全马|越野赛|锦标赛|公开赛|挑战赛)/.test(raw)) return raw;
    if (distM >= 40_000) return "全程马拉松比赛";
    if (distM >= 20_000) return "半程马拉松比赛";
    if (distM >= 9_500) return "10公里比赛";
    if (distM >= 4_800) return "5公里比赛";
    return "正式比赛";
  }

  let zone = 2;
  if (ifVal != null && ifVal > 0.2) {
    zone = ifVal < 0.72 ? 1 : ifVal < 0.83 ? 2 : ifVal < 0.92 ? 3 : ifVal < 1.01 ? 4 : 5;
  } else if (hr != null && hr >= 60) {
    zone = hr < 135 ? 1 : hr < 152 ? 2 : hr < 165 ? 3 : hr < 176 ? 4 : 5;
  }

  const isLong = distM >= 14_000 || durS >= 4_800;
  const isTrail = sportLow.includes("trail") || (distM >= 3_000 && elev >= 180 && elev / distM >= 0.015);
  const isTreadmill = sportLow.includes("treadmill") || sportLow.includes("virtual") || sportLow.includes("indoor");
  let title: string;
  if (isTrail) {
    title = isLong ? "长距离越野跑" : "爬坡耐力跑";
  } else if (isLong) {
    if (zone <= 2) {
      const iso = (act.start_time || "").slice(0, 10);
      const dt = iso.length === 10 ? new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) : null;
      const isWeekend = dt != null && !Number.isNaN(dt.getTime()) && (dt.getDay() === 0 || dt.getDay() === 6);
      title = isWeekend ? "周末长距离慢跑" : "长距离慢跑";
    } else if (zone === 3) {
      title = "长距离马拉松配速跑";
    } else {
      title = "高强度长距离跑";
    }
  } else if (zone === 1 || (zone === 2 && durS > 0 && durS <= 2_400 && hr != null && hr < 144)) {
    title = "轻松恢复跑";
  } else if (zone === 2) {
    title = durS > 0 && durS <= 2_700 ? "有氧轻松跑" : "基础有氧跑";
  } else if (zone === 3) {
    title = "节奏跑";
  } else if (zone === 4) {
    title = "乳酸阈值跑";
  } else {
    title = "高强度跑";
  }
  return isTreadmill ? `室内${title}` : title;
}

function hasCleanChineseTitle(raw: string): boolean {
  if (!/[\u4e00-\u9fff]/.test(raw)) return false;
  return !/(morning|afternoon|evening|lunch|night|run|ride|walk|workout|training)/i.test(raw);
}

export function getActivityDisplayTitle(act: ActivitySummary | null | undefined): string {
  if (!act) return "训练记录";
  const fromBackend = act.run_profile?.display_title?.trim();
  if (fromBackend && hasCleanChineseTitle(fromBackend)) return fromBackend;
  const sportLow = (act.sport_type || "").toLowerCase();
  const raw = (act.name || "").trim();
  if (isStrengthSport(act.sport_type)) {
    if (hasCleanChineseTitle(raw)) return raw;
    if (sportLow.includes("yoga")) return "瑜伽拉伸";
    if (sportLow.includes("pilates")) return "普拉提核心";
    if (sportLow.includes("hiit") || sportLow.includes("crossfit")) return "高强度间歇训练";
    if (sportLow.includes("core")) return "核心力量训练";
    return "力量训练";
  }
  if (isRunningSport(act.sport_type)) {
    return inferPhysiologicalRunTitle(act);
  }
  if (hasCleanChineseTitle(raw)) return raw;
  if (sportLow.includes("virtual") && (sportLow.includes("ride") || sportLow.includes("cycl") || sportLow.includes("bike"))) {
    return "室内骑行交叉训练";
  }
  if (sportLow.includes("ride") || sportLow.includes("cycl") || sportLow.includes("bike")) return "骑行交叉训练";
  if (sportLow.includes("swim")) return "游泳交叉训练";
  if (sportLow.includes("hike")) return "户外徒步";
  if (sportLow.includes("walk")) return "轻松步行";
  if (sportLow.includes("row")) return "划船机交叉训练";
  if (sportLow.includes("elliptical")) return "椭圆机交叉训练";
  if (sportLow.includes("stretch") || sportLow.includes("mobility")) return "恢复拉伸";
  return "交叉训练";
}

export function getActivityZoneBadge(act: ActivitySummary): { label: string; zone: number } {
  if (isStrengthSport(act.sport_type)) return { label: "力", zone: 1 };
  const z = Math.max(1, Math.min(5, Math.round(act.run_profile?.dominant_zone ?? 2)));
  return { label: `Z${z}`, zone: z };
}

export function isHardWorkout(act: ActivitySummary): boolean {
  if (isStrengthSport(act.sport_type)) return false;
  const tier = act.run_profile?.intensity_tier;
  if (tier) return tier === "hard" || tier === "moderate" || tier === "race";
  return Boolean(act.is_race || (act.intensity_factor != null && act.intensity_factor >= 0.85));
}
