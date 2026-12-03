import { formatZoneRange, metricZones, zoneFor } from "@shared/lib/metric-zone";
import { NO_VALUE } from "@shared/lib/use-data-state";
import type { WellnessPoint } from "@features/health/hooks/useWellness";
import type { CoachReadiness, RecentLoad } from "@features/today/hooks/useCoachContext";

export type CorridorStatus = "ok" | "warn" | "missing";

export interface BaselineCorridorItem {
  readonly key: "hrv" | "rhr" | "tsb" | "acwr";
  readonly label: string;
  readonly valueText: string;
  readonly unit?: string;
  readonly rangeLabel: string;
  readonly markerPct: number | null;
  readonly bandStartPct: number | null;
  readonly bandWidthPct: number | null;
  readonly status: CorridorStatus;
}

export interface BuildCorridorsInput {
  readonly readiness: CoachReadiness | null;
  readonly wellness90d: readonly WellnessPoint[];
  readonly latestPmc: { readonly tsb: number; readonly acwr: number | null } | null;
  readonly recentLoad: RecentLoad | null;
}

function quantile(sorted: readonly number[], p: number): number {
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

function clampPct(value: number): number {
  return Math.max(4, Math.min(96, Math.round(value)));
}

function positionOnScale(value: number, scaleMin: number, scaleMax: number): number {
  if (!(scaleMax > scaleMin)) return 50;
  return clampPct(((value - scaleMin) / (scaleMax - scaleMin)) * 100);
}

function personalBand(
  values: readonly (number | null | undefined)[],
  fallbackBaseline: number | null | undefined,
): { readonly low: number; readonly high: number; readonly source: "p10_p90" | "baseline" } | null {
  const valid = values.filter((v): v is number => v != null && Number.isFinite(v)).sort((a, b) => a - b);
  if (valid.length >= 5) {
    const low = Math.round(quantile(valid, 0.1));
    const high = Math.round(quantile(valid, 0.9));
    return { low, high: Math.max(low + 1, high), source: "p10_p90" };
  }
  if (fallbackBaseline != null && Number.isFinite(fallbackBaseline) && fallbackBaseline > 0) {
    return {
      low: Math.round(fallbackBaseline * 0.9),
      high: Math.round(fallbackBaseline * 1.1),
      source: "baseline",
    };
  }
  return null;
}

function buildPersonalCorridor(args: {
  readonly key: "hrv" | "rhr";
  readonly label: string;
  readonly current: number | null | undefined;
  readonly unit: string;
  readonly series: readonly (number | null | undefined)[];
  readonly fallbackBaseline: number | null | undefined;
  readonly warnWhen: "below" | "above";
}): BaselineCorridorItem {
  const { key, label, current, unit, series, fallbackBaseline, warnWhen } = args;
  const hasVal = current != null && Number.isFinite(current);
  const rounded = hasVal ? Math.round(current) : null;
  const band = personalBand(series, fallbackBaseline);

  if (rounded == null) {
    return {
      key,
      label,
      valueText: NO_VALUE,
      rangeLabel: band ? `90天常态 ${band.low}–${band.high}` : "暂无基线数据",
      markerPct: null,
      bandStartPct: band ? 22 : null,
      bandWidthPct: band ? 56 : null,
      status: "missing",
    };
  }

  if (!band) {
    return {
      key,
      label,
      valueText: String(rounded),
      unit,
      rangeLabel: "90天基线累积中",
      markerPct: null,
      bandStartPct: null,
      bandWidthPct: null,
      status: "ok",
    };
  }

  const span = Math.max(4, band.high - band.low);
  const scaleMin = Math.min(band.low - span * 0.45, rounded - span * 0.15);
  const scaleMax = Math.max(band.high + span * 0.45, rounded + span * 0.15);
  const bandStartPct = positionOnScale(band.low, scaleMin, scaleMax);
  const bandEndPct = positionOnScale(band.high, scaleMin, scaleMax);
  const markerPct = positionOnScale(rounded, scaleMin, scaleMax);
  const isWarn = warnWhen === "below" ? rounded < band.low : rounded > band.high;

  return {
    key,
    label,
    valueText: String(rounded),
    unit,
    rangeLabel: `${band.source === "p10_p90" ? "90天常态" : "基线区间"} ${band.low}–${band.high}`,
    markerPct,
    bandStartPct,
    bandWidthPct: Math.max(12, bandEndPct - bandStartPct),
    status: isWarn ? "warn" : "ok",
  };
}

export function buildAthleteCorridors({
  readiness,
  wellness90d,
  latestPmc,
  recentLoad,
}: BuildCorridorsInput): BaselineCorridorItem[] {
  const latestWellness = [...wellness90d].reverse();
  const hrvVal = readiness?.readings?.hrv?.value ?? latestWellness.find((w) => w.hrv != null)?.hrv ?? null;
  const rhrVal =
    readiness?.readings?.resting_hr?.value ?? latestWellness.find((w) => w.resting_hr != null)?.resting_hr ?? null;

  const hrvItem = buildPersonalCorridor({
    key: "hrv",
    label: "HRV",
    current: hrvVal,
    unit: "ms",
    series: wellness90d.map((w) => w.hrv),
    fallbackBaseline: readiness?.readings?.hrv?.baseline,
    warnWhen: "below",
  });

  const rhrItem = buildPersonalCorridor({
    key: "rhr",
    label: "静息心率",
    current: rhrVal,
    unit: "bpm",
    series: wellness90d.map((w) => w.resting_hr),
    fallbackBaseline: readiness?.readings?.resting_hr?.baseline,
    warnWhen: "above",
  });

  const tsbRaw = latestPmc?.tsb ?? (recentLoad && !recentLoad.ctl_warming_up ? recentLoad.current_tsb : null);
  const tsbValid = tsbRaw != null && Number.isFinite(tsbRaw) ? tsbRaw : null;
  const tsbSafeBand = metricZones("tsb").find((z) => z.tone === "safe" && Number.isFinite(z.min) && Number.isFinite(z.max));
  const tsbZone = zoneFor("tsb", tsbValid);
  const tsbBandMin = tsbSafeBand?.min ?? -20;
  const tsbBandMax = tsbSafeBand?.max ?? 10;
  const tsbBandStart = positionOnScale(tsbBandMin, -40, 40);
  const tsbBandEnd = positionOnScale(tsbBandMax, -40, 40);
  const tsbRangeText = tsbSafeBand ? `${tsbSafeBand.label} ${formatZoneRange(tsbSafeBand, 0)}` : "平衡 -20 到 10";
  const tsbItem: BaselineCorridorItem = {
    key: "tsb",
    label: "TSB 状态",
    valueText: tsbValid == null ? NO_VALUE : `${tsbValid >= 0 ? "+" : ""}${tsbValid.toFixed(1)}`,
    rangeLabel: tsbRangeText,
    markerPct: tsbValid == null ? null : positionOnScale(tsbValid, -40, 40),
    bandStartPct: tsbBandStart,
    bandWidthPct: tsbBandEnd - tsbBandStart,
    status: tsbZone == null ? "missing" : tsbZone.tone === "caution" || tsbZone.tone === "danger" ? "warn" : "ok",
  };

  const acwrRaw = latestPmc?.acwr ?? null;
  const acwrValid = acwrRaw != null && Number.isFinite(acwrRaw) ? acwrRaw : null;
  const acwrSafeBand = metricZones("acwr").find((z) => z.tone === "safe");
  const acwrZone = zoneFor("acwr", acwrValid);
  const acwrBandStart = positionOnScale(acwrSafeBand?.min ?? 0.8, 0.4, 1.8);
  const acwrBandEnd = positionOnScale(acwrSafeBand?.max ?? 1.3, 0.4, 1.8);
  const acwrItem: BaselineCorridorItem = {
    key: "acwr",
    label: "ACWR 负荷比",
    valueText: acwrValid == null ? NO_VALUE : acwrValid.toFixed(2),
    rangeLabel: acwrSafeBand ? `甜区 ${formatZoneRange(acwrSafeBand, 2)}` : "甜区 0.80–1.30",
    markerPct: acwrValid == null ? null : positionOnScale(acwrValid, 0.4, 1.8),
    bandStartPct: acwrBandStart,
    bandWidthPct: acwrBandEnd - acwrBandStart,
    status: acwrZone == null ? "missing" : acwrZone.tone === "caution" || acwrZone.tone === "danger" ? "warn" : "ok",
  };

  return [hrvItem, rhrItem, tsbItem, acwrItem];
}
