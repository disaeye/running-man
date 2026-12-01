import type { PersonalRecord } from "@features/performance/components/PerformancePRs";

// Exact Jack Daniels constants mirrored from apps/api/src/domain/physiology/vdot.py
const COST_QUADRATIC = 0.000104;
const COST_LINEAR = 0.182258;
const COST_INTERCEPT = -4.6;

const FRACTION_INTERCEPT = 0.8;
const FRACTION_FAST_AMP = 0.1894393;
const FRACTION_FAST_DECAY = -0.012778;
const FRACTION_SLOW_AMP = 0.2989558;
const FRACTION_SLOW_DECAY = -0.1932605;

const THRESHOLD_OXYGEN_PCT = 0.88;

export interface DistanceSpec {
  readonly key: "5k" | "10k" | "hm" | "fm";
  readonly label: string;
  readonly distanceM: number;
  readonly distanceKmLabel: string;
}

export const CANONICAL_DISTANCES: readonly DistanceSpec[] = [
  { key: "5k", label: "5K", distanceM: 5000, distanceKmLabel: "5 km" },
  { key: "10k", label: "10K", distanceM: 10000, distanceKmLabel: "10 km" },
  { key: "hm", label: "半马", distanceM: 21097.5, distanceKmLabel: "21.1 km" },
  { key: "fm", label: "全马", distanceM: 42195, distanceKmLabel: "42.2 km" },
] as const;

export interface DistanceEquivalenceRow {
  readonly key: DistanceSpec["key"];
  readonly label: string;
  readonly distanceM: number;
  readonly distanceKmLabel: string;
  readonly equivalentTimeS: number | null;
  readonly equivalentPaceS: number | null;
  readonly pbFormatted: string | null;
  readonly pbTimeS: number | null;
  readonly pbVdot: number | null;
  readonly pbActivityId: string | null;
  readonly pbDate: string | null;
  /** pbTimeS - equivalentTimeS: negative means PB is faster than current VDOT equivalent. */
  readonly deltaS: number | null;
}

export function vo2FromVelocity(velocityMPerMin: number): number {
  return COST_INTERCEPT + COST_LINEAR * velocityMPerMin + COST_QUADRATIC * velocityMPerMin ** 2;
}

export function velocityFromVo2(vo2: number): number | null {
  const c = COST_INTERCEPT - vo2;
  const discriminant = COST_LINEAR * COST_LINEAR - 4 * COST_QUADRATIC * c;
  if (discriminant < 0) return null;
  const root = (-COST_LINEAR + Math.sqrt(discriminant)) / (2 * COST_QUADRATIC);
  return root > 0 ? root : null;
}

export function fractionVo2maxUtilized(timeS: number): number {
  const minutes = timeS / 60;
  if (minutes <= 3) return 1;
  const fraction =
    FRACTION_INTERCEPT +
    FRACTION_FAST_AMP * Math.exp(FRACTION_FAST_DECAY * minutes) +
    FRACTION_SLOW_AMP * Math.exp(FRACTION_SLOW_DECAY * minutes);
  return Math.max(0, Math.min(1, fraction));
}

export function vdotFromPerformance(distanceM: number, timeS: number): number | null {
  if (!(distanceM > 0) || !(timeS >= 180)) return null;
  const speedMPerMin = (distanceM / timeS) * 60;
  const observedVo2 = vo2FromVelocity(speedMPerMin);
  const fraction = fractionVo2maxUtilized(timeS);
  if (!(fraction > 0)) return null;
  return Math.round((observedVo2 / fraction) * 10) / 10;
}

export function vdotFromThresholdPace(thresholdPaceSPerKm: number): number | null {
  if (!(thresholdPaceSPerKm > 0)) return null;
  const velocityMPerMin = 60000 / thresholdPaceSPerKm;
  return Math.round((vo2FromVelocity(velocityMPerMin) / THRESHOLD_OXYGEN_PCT) * 10) / 10;
}

/**
 * 给定 VDOT 与目标距离，利用单调二分求解满足 `VO2(d/t) / %max(t) = vdot` 的等效完赛时间（秒）。
 * 若输入无效则诚实返回 null，不做虚假估计。
 */
export function equivalentRaceTimeS(vdot: number | null | undefined, distanceM: number): number | null {
  if (vdot == null || !(vdot > 15 && vdot < 95) || !(distanceM > 0)) return null;
  let lo = 180;
  let hi = 43200; // 12h upper bound
  for (let i = 0; i < 48; i += 1) {
    const mid = (lo + hi) / 2;
    const speedMPerMin = (distanceM / mid) * 60;
    const predictedVdot = vo2FromVelocity(speedMPerMin) / fractionVo2maxUtilized(mid);
    // Larger time_s implies lower velocity & smaller numerator/denominator drop -> lower VDOT overall.
    if (predictedVdot > vdot) lo = mid;
    else hi = mid;
  }
  return Math.round((lo + hi) / 2);
}

/** Parse "MM:SS" or "H:MM:SS" formatted race clock strings into seconds. */
export function parseClockToSeconds(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const clean = raw.trim().replace(/\s*\/km.*$/u, "");
  const parts = clean.split(":").map((part) => Number(part));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    const [m, s] = parts as [number, number];
    return Math.round(m * 60 + s);
  }
  if (parts.length === 3) {
    const [h, m, s] = parts as [number, number, number];
    return Math.round(h * 3600 + m * 60 + s);
  }
  return null;
}

function matchRunRecord(spec: DistanceSpec, records: readonly PersonalRecord[]): PersonalRecord | null {
  const isMatch = (record: PersonalRecord): boolean => {
    const type = record.type.toLowerCase();
    const label = record.label.toLowerCase();
    switch (spec.key) {
      case "5k":
        return type === "fastest_5000m" || type.includes("5000") || type.includes("5k");
      case "10k":
        return type === "fastest_10000m" || type.includes("10000") || type.includes("10k");
      case "hm":
        return type === "fastest_21097m" || type.includes("21097") || type.includes("half") || label.includes("半马");
      case "fm":
        return (
          type === "fastest_42195m" ||
          type.includes("42195") ||
          (type.includes("marathon") && !type.includes("half")) ||
          label.includes("全马")
        );
    }
  };
  return (
    records.find((r) => r.sport === "Run" && isMatch(r)) ??
    records.find((r) => isMatch(r)) ??
    null
  );
}

export function buildDistanceEquivalenceRows(
  vdot: number | null | undefined,
  records: readonly PersonalRecord[],
): DistanceEquivalenceRow[] {
  return CANONICAL_DISTANCES.map((spec) => {
    const equivalentTimeS = equivalentRaceTimeS(vdot, spec.distanceM);
    const equivalentPaceS =
      equivalentTimeS != null ? Math.round(equivalentTimeS / (spec.distanceM / 1000)) : null;
    const pb = matchRunRecord(spec, records);
    const pbActivityId = pb
      ? (pb.activityId ?? (pb as PersonalRecord & { activity_id?: string | null }).activity_id ?? null)
      : null;
    const pbTimeS = pb ? parseClockToSeconds(pb.value_formatted) : null;
    const pbVdot = pbTimeS != null ? vdotFromPerformance(spec.distanceM, pbTimeS) : null;
    const deltaS =
      pbTimeS != null && equivalentTimeS != null ? pbTimeS - equivalentTimeS : null;
    return {
      key: spec.key,
      label: spec.label,
      distanceM: spec.distanceM,
      distanceKmLabel: spec.distanceKmLabel,
      equivalentTimeS,
      equivalentPaceS,
      pbFormatted: pb?.value_formatted ?? null,
      pbTimeS,
      pbVdot,
      pbActivityId,
      pbDate: pb?.date ?? null,
      deltaS,
    };
  });
}
