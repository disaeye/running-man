import { addDaysIso } from "./format";
import type { HrvTrendSummary, ReadinessDiagnosis, ReadinessFactorItem, WellnessEntry } from "./types";

const LONG_BASELINE_DAYS = 60;
const SHORT_TREND_DAYS = 7;
const MIN_LONG_SAMPLES = 10;
const SWC_SD_MULTIPLIER = 0.75;
const MIN_SWC_MS = 2.5;

const round1 = (v: number) => Math.round(v * 10) / 10;

export function pickHrvValue(w: WellnessEntry): number | null {
  const v = w.hrv ?? w.hrv_sdnn ?? null;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

export function computeHrvCorridor(
  wellness90d: readonly WellnessEntry[],
  todayIso?: string | null,
): HrvTrendSummary | null {
  const valid = wellness90d
    .map((w) => ({ day: w.day, val: pickHrvValue(w) }))
    .filter((x): x is { day: string; val: number } => Boolean(x.day) && x.val !== null);
  if (valid.length === 0) return null;

  const anchor = todayIso ?? valid[valid.length - 1].day;
  const shortStart = addDaysIso(anchor, -(SHORT_TREND_DAYS - 1));
  const longStart = addDaysIso(anchor, -LONG_BASELINE_DAYS);

  const shortVals = valid.filter((x) => x.day >= shortStart && x.day <= anchor).map((x) => x.val);
  const longVals = valid.filter((x) => x.day >= longStart && x.day < anchor).map((x) => x.val);
  const avg7d =
    shortVals.length > 0
      ? shortVals.reduce((a, b) => a + b, 0) / shortVals.length
      : valid[valid.length - 1].val;

  if (longVals.length < MIN_LONG_SAMPLES) {
    return {
      avg_7d: round1(avg7d),
      baseline_60d: null,
      band_low: null,
      band_high: null,
      status: "building",
      score: null,
    };
  }

  const mean = longVals.reduce((a, b) => a + b, 0) / longVals.length;
  const variance = longVals.reduce((s, v) => s + (v - mean) ** 2, 0) / longVals.length;
  const spread = Math.max(MIN_SWC_MS, Math.sqrt(variance) * SWC_SD_MULTIPLIER);
  const bandLow = Math.max(1, mean - spread);
  const bandHigh = mean + spread;
  const status = avg7d < bandLow ? "below" : avg7d > bandHigh ? "above" : "balanced";

  return {
    avg_7d: round1(avg7d),
    baseline_60d: round1(mean),
    band_low: round1(bandLow),
    band_high: round1(bandHigh),
    status,
    score: null,
  };
}

export function computeRollingHrv7d(wellness: readonly WellnessEntry[]): (number | null)[] {
  return wellness.map((_, i) => {
    const vals: number[] = [];
    for (let j = Math.max(0, i - 6); j <= i; j += 1) {
      const v = pickHrvValue(wellness[j]);
      if (v !== null) vals.push(v);
    }
    if (vals.length === 0) return null;
    return round1(vals.reduce((a, b) => a + b, 0) / vals.length);
  });
}

export function parseReadinessFactors(raw: unknown): ReadinessFactorItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ReadinessFactorItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.name !== "string" || !obj.name) continue;
    out.push({
      name: obj.name,
      weight: typeof obj.weight === "number" && Number.isFinite(obj.weight) ? obj.weight : null,
      score: typeof obj.score === "number" && Number.isFinite(obj.score) ? Math.round(obj.score) : null,
      status: typeof obj.status === "string" ? obj.status : null,
      detail: typeof obj.detail === "string" ? obj.detail : null,
    });
  }
  return out;
}

export function deriveFallbackDiagnosis(
  tsb: number | null,
  hrvTrend: HrvTrendSummary | null,
  sleepHours: number | null,
  score: number | null,
): ReadinessDiagnosis | null {
  if (tsb === null && hrvTrend === null && sleepHours === null && score === null) return null;

  const loadState =
    tsb === null ? "unknown" : tsb < -15 ? "high" : tsb >= 2 ? "low" : "balanced";
  const hrvLow = hrvTrend?.status === "below";
  const sleepLow = sleepHours !== null && sleepHours < 6.2;
  const physioState =
    hrvLow || sleepLow || (score !== null && score < 55)
      ? "suppressed"
      : (hrvTrend?.status === "above" || (score !== null && score >= 78))
        ? "optimal"
        : "normal";

  if (loadState === "high" && physioState === "suppressed") {
    return {
      code: "functional_overreaching",
      label: "真实过劳积累",
      summary: "近期训练负荷偏高，且心率变异与恢复指标同步承压，建议主动减量或降强度。",
      load_state: loadState,
      physio_state: physioState,
    };
  }
  if (loadState === "high") {
    return {
      code: "productive_overload",
      label: "良性超量负荷",
      summary: "训练负荷较高但生理恢复稳在基线内，身体适应良好，可按计划推进。",
      load_state: loadState,
      physio_state: physioState,
    };
  }
  if (physioState === "suppressed") {
    return {
      code: "non_training_stress",
      label: "隐性压力疲劳",
      summary: "近期跑量负荷并不高，但生理恢复明显承压，优先恢复而非硬补课表。",
      load_state: loadState,
      physio_state: physioState,
    };
  }
  if (physioState === "optimal") {
    return {
      code: "peak_ready",
      label: "状态饱满",
      summary: "训练负荷可控且自主神经恢复充沛，适合安排高质量强度课或比赛。",
      load_state: loadState,
      physio_state: physioState,
    };
  }
  return {
    code: "steady_build",
    label: "状态平稳",
    summary: "训练负荷与生理恢复节奏基本匹配，按既定计划稳步推进即可。",
    load_state: loadState,
    physio_state: physioState,
  };
}
