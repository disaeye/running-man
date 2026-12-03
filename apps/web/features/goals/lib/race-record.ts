import type { PersonalRecord } from "@features/performance/components/PerformancePRs";

const RACE_RECORDS = [
  { distance: 5000, tolerance: 25, type: "fastest_5000m" },
  { distance: 10000, tolerance: 50, type: "fastest_10000m" },
  { distance: 21097.5, tolerance: 50, type: "fastest_21097m" },
  { distance: 42195, tolerance: 50, type: "fastest_42195m" },
] as const;

export function findRaceRecord(distance: number | null, records: readonly PersonalRecord[]): PersonalRecord | null {
  if (distance == null || !Number.isFinite(distance) || distance <= 0) return null;
  const race = RACE_RECORDS.find((spec) => Math.abs(distance - spec.distance) <= spec.tolerance);
  const type = race?.type ?? `fastest_${Math.round(distance)}m`;
  return records.find((record) => record.sport === "Run" && record.type === type) ?? null;
}

export function elapsedFraction(daysRemaining: number, start: string | null, finish: string | null): number | null {
  if (!start || !finish) return null;
  const totalDays = (Date.parse(finish) - Date.parse(start)) / 86_400_000;
  return totalDays > 0 ? Math.max(0, Math.min(1, 1 - daysRemaining / totalDays)) : null;
}
