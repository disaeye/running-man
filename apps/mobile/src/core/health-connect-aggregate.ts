import type { SleepStageSegment } from "./types";

export type SleepStageKind = "deep" | "rem" | "light" | "awake";

export interface HealthConnectWellnessDay {
  readonly day: string;
  readonly sleep_start?: string | null;
  readonly sleep_end?: string | null;
  readonly sleep_secs?: number | null;
  readonly deep_sleep_s?: number | null;
  readonly rem_sleep_s?: number | null;
  readonly light_sleep_s?: number | null;
  readonly awake_sleep_s?: number | null;
  readonly sleep_stages?: readonly SleepStageSegment[] | null;
  readonly hrv?: number | null;
  readonly resting_hr?: number | null;
  readonly avg_sleeping_hr?: number | null;
  readonly weight?: number | null;
  readonly steps?: number | null;
  readonly spo2?: number | null;
  readonly respiration_rate?: number | null;
  readonly active_kcal?: number | null;
  readonly floors_climbed?: number | null;
}

export interface RawHealthConnectBatch {
  readonly sleepSessions?: readonly {
    readonly startTime: string;
    readonly endTime: string;
    readonly stages?: readonly {
      readonly startTime: string;
      readonly endTime: string;
      readonly stage: number;
    }[];
  }[];
  readonly hrvRecords?: readonly { readonly time: string; readonly heartRateVariabilityMillis: number }[];
  readonly rhrRecords?: readonly { readonly time: string; readonly beatsPerMinute: number }[];
  readonly weightRecords?: readonly {
    readonly time: string;
    readonly weight?: { readonly inKilograms?: number };
  }[];
  readonly stepsRecords?: readonly { readonly startTime: string; readonly endTime: string; readonly count: number }[];
  readonly spo2Records?: readonly { readonly time: string; readonly percentage: number }[];
  readonly respRecords?: readonly { readonly time: string; readonly rate: number }[];
  readonly activeCalRecords?: readonly {
    readonly startTime: string;
    readonly endTime: string;
    readonly energy?: { readonly inKilocalories?: number };
  }[];
  readonly floorsRecords?: readonly { readonly startTime: string; readonly endTime: string; readonly floors: number }[];
}

// SleepStageType values from react-native-health-connect:
// 1=AWAKE, 2=SLEEPING, 3=OUT_OF_BED, 4=LIGHT, 5=DEEP, 6=REM
function mapHcStage(code: number): SleepStageKind | null {
  if (code === 5) return "deep";
  if (code === 6) return "rem";
  if (code === 4 || code === 2) return "light";
  if (code === 1 || code === 3) return "awake";
  return null;
}

function toLocalDay(iso: string): string {
  const explicitOffset = /^(\d{4}-\d{2}-\d{2})T.*[+-]\d{2}:?\d{2}$/.exec(iso);
  if (explicitOffset) return explicitOffset[1];
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function diffSecs(startIso: string, endIso: string): number {
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return 0;
  return Math.round((e - s) / 1000);
}

/**
 * Pure aggregator converting raw Android Health Connect records into per-day
 * wellness summaries + chronological sleep stage segments. Sleep sessions are
 * attributed to the local wake-up date (`endTime`), matching Huawei Health and
 * Intervals.icu conventions.
 */
export function aggregateHealthConnectRecords(batch: RawHealthConnectBatch): HealthConnectWellnessDay[] {
  const byDay = new Map<string, Record<string, unknown>>();
  const ensure = (day: string) => {
    let entry = byDay.get(day);
    if (!entry) {
      entry = { day };
      byDay.set(day, entry);
    }
    return entry;
  };

  const sleepByDay = new Map<string, { start: string; end: string; totalS: number; stages: SleepStageSegment[] }>();
  for (const sess of batch.sleepSessions ?? []) {
    const dur = diffSecs(sess.startTime, sess.endTime);
    if (dur <= 0) continue;
    const day = toLocalDay(sess.endTime);
    const segments: SleepStageSegment[] = [];
    for (const st of sess.stages ?? []) {
      const kind = mapHcStage(st.stage);
      const sdur = diffSecs(st.startTime, st.endTime);
      if (kind && sdur > 0) {
        segments.push({ stage: kind, start: st.startTime, end: st.endTime, duration_s: sdur });
      }
    }
    const prev = sleepByDay.get(day);
    if (!prev) {
      sleepByDay.set(day, { start: sess.startTime, end: sess.endTime, totalS: dur, stages: segments });
    } else {
      const mergedStages = [...prev.stages, ...segments].sort((a, b) => a.start.localeCompare(b.start));
      sleepByDay.set(day, {
        start: sess.startTime < prev.start ? sess.startTime : prev.start,
        end: sess.endTime > prev.end ? sess.endTime : prev.end,
        totalS: prev.totalS + dur,
        stages: mergedStages,
      });
    }
  }

  for (const [day, s] of sleepByDay.entries()) {
    const row = ensure(day);
    const sortedStages = [...s.stages].sort((a, b) => a.start.localeCompare(b.start));
    let deep = 0;
    let rem = 0;
    let light = 0;
    let awake = 0;
    for (const seg of sortedStages) {
      if (seg.stage === "deep") deep += seg.duration_s;
      else if (seg.stage === "rem") rem += seg.duration_s;
      else if (seg.stage === "light") light += seg.duration_s;
      else if (seg.stage === "awake") awake += seg.duration_s;
    }
    const asleepFromStages = deep + rem + light;
    row.sleep_start = s.start;
    row.sleep_end = s.end;
    row.sleep_secs = asleepFromStages > 0 ? asleepFromStages : s.totalS;
    if (sortedStages.length > 0) {
      row.deep_sleep_s = deep;
      row.rem_sleep_s = rem;
      row.light_sleep_s = light;
      row.awake_sleep_s = awake;
      row.sleep_stages = sortedStages;
    }
  }

  const avgBucket = (items: readonly { day: string; val: number }[], field: string, roundInt: boolean) => {
    const map = new Map<string, number[]>();
    for (const it of items) {
      if (!Number.isFinite(it.val) || it.val <= 0) continue;
      const arr = map.get(it.day) ?? [];
      arr.push(it.val);
      map.set(it.day, arr);
    }
    for (const [day, vals] of map.entries()) {
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      ensure(day)[field] = roundInt ? Math.round(mean) : Math.round(mean * 10) / 10;
    }
  };

  avgBucket(
    (batch.hrvRecords ?? []).map((r) => ({ day: toLocalDay(r.time), val: r.heartRateVariabilityMillis })),
    "hrv",
    false,
  );
  avgBucket(
    (batch.rhrRecords ?? []).map((r) => ({ day: toLocalDay(r.time), val: r.beatsPerMinute })),
    "resting_hr",
    true,
  );
  avgBucket(
    (batch.spo2Records ?? []).map((r) => ({ day: toLocalDay(r.time), val: r.percentage })),
    "spo2",
    true,
  );
  avgBucket(
    (batch.respRecords ?? []).map((r) => ({ day: toLocalDay(r.time), val: r.rate })),
    "respiration_rate",
    false,
  );

  for (const r of batch.weightRecords ?? []) {
    const kg = r.weight?.inKilograms;
    if (typeof kg === "number" && Number.isFinite(kg) && kg > 20 && kg < 300) {
      ensure(toLocalDay(r.time)).weight = Math.round(kg * 10) / 10;
    }
  }

  const sumBucket = (items: readonly { day: string; val: number }[], field: string) => {
    const map = new Map<string, number>();
    for (const it of items) {
      if (!Number.isFinite(it.val) || it.val <= 0) continue;
      map.set(it.day, (map.get(it.day) ?? 0) + it.val);
    }
    for (const [day, total] of map.entries()) {
      ensure(day)[field] = Math.round(total);
    }
  };

  sumBucket(
    (batch.stepsRecords ?? []).map((r) => ({ day: toLocalDay(r.endTime), val: r.count })),
    "steps",
  );
  sumBucket(
    (batch.activeCalRecords ?? []).map((r) => ({
      day: toLocalDay(r.endTime),
      val: r.energy?.inKilocalories ?? 0,
    })),
    "active_kcal",
  );
  sumBucket(
    (batch.floorsRecords ?? []).map((r) => ({ day: toLocalDay(r.endTime), val: r.floors })),
    "floors_climbed",
  );

  return Array.from(byDay.values())
    .sort((a, b) => String(a.day).localeCompare(String(b.day))) as unknown as HealthConnectWellnessDay[];
}
