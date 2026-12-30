import type { HomeSummary } from "./types";

export interface AbilityPoint {
  readonly date: string;
  readonly vo2max?: number | null;
  readonly avgPace?: number | null;
  readonly ftp?: number | null;
}

export interface ThresholdHistoryEntry {
  readonly effective_from: string;
  readonly lthr?: number | null;
  readonly hr_max?: number | null;
  readonly resting_hr?: number | null;
  readonly threshold_pace?: number | null;
  readonly source?: string | null;
}

export function mergeAbilityPoints(
  apiPoints: readonly AbilityPoint[],
  summary?: HomeSummary | null,
): readonly AbilityPoint[] {
  const byDate = new Map<string, AbilityPoint>();
  for (const w of summary?.wellness_90d ?? []) {
    if (!w.day || w.vo2max == null || !Number.isFinite(w.vo2max) || w.vo2max <= 0) continue;
    byDate.set(w.day.slice(0, 10), { date: w.day.slice(0, 10), vo2max: w.vo2max });
  }
  for (const p of apiPoints) {
    if (!p.date) continue;
    const key = p.date.slice(0, 10);
    const prev = byDate.get(key);
    byDate.set(key, {
      date: key,
      vo2max: p.vo2max != null && p.vo2max > 0 ? p.vo2max : prev?.vo2max ?? null,
      avgPace: p.avgPace != null && p.avgPace > 0 ? p.avgPace : prev?.avgPace ?? null,
      ftp: p.ftp ?? prev?.ftp ?? null,
    });
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function thresholdSignature(row: ThresholdHistoryEntry): string {
  const pace = row.threshold_pace != null ? Math.round(row.threshold_pace) : "";
  const lthr = row.lthr != null ? Math.round(row.lthr) : "";
  const maxHr = row.hr_max != null ? Math.round(row.hr_max) : "";
  const rhr = row.resting_hr != null ? Math.round(row.resting_hr) : "";
  return `${pace}|${lthr}|${maxHr}|${rhr}`;
}

/**
 * Deduplicate consecutive identical threshold snapshots:
 * keeps only the latest snapshot plus prior snapshots where values actually changed.
 */
export function dedupeThresholdHistory(entries: readonly ThresholdHistoryEntry[]): readonly ThresholdHistoryEntry[] {
  if (entries.length <= 1) return [...entries];
  const sortedAsc = [...entries].sort((a, b) => a.effective_from.localeCompare(b.effective_from));
  const runs: ThresholdHistoryEntry[][] = [];
  let prevSig: string | null = null;
  for (const row of sortedAsc) {
    const sig = thresholdSignature(row);
    if (sig === prevSig && runs.length > 0) {
      runs[runs.length - 1]!.push(row);
    } else {
      runs.push([row]);
      prevSig = sig;
    }
  }
  const kept = runs.map((group, idx) => (idx === runs.length - 1 ? group[group.length - 1]! : group[0]!));
  return kept.reverse().slice(0, 5);
}
