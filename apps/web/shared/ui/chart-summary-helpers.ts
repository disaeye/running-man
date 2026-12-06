import type { ChartSummaryItem } from "@shared/ui/ChartDataSummary";

/**
 * One summary row for a chart that is not built from `TelemetryLineSeries`.
 *
 * `ChartFrame` renders the summary as the chart's text alternative: a screen
 * reader hears start / end / point count, and a keyboard user can expand the
 * same numbers as a table. `TelemetryChart` builds its rows from its series
 * definitions (`telemetry-chart-summary.ts`); every other adapter — the SVG
 * stream charts, the sparkline, the five-pillar bar list, the daily load
 * pulse — has its readings as plain arrays, so it uses this instead of
 * hand-rolling the same five fields and drifting.
 *
 * Deliberately takes parallel arrays rather than objects: callers already hold
 * `values[]` and `labels[]` side by side, and zipping them first only to unzip
 * here would add a pass over the data for nothing.
 */
export function summarizeSeries(args: {
  readonly label: string;
  readonly values: readonly (number | null | undefined)[];
  readonly labels?: readonly string[];
  readonly format?: (value: number) => string;
}): ChartSummaryItem | null {
  const { label, values, labels, format } = args;
  const valid = values
    .map((value, index) => ({ value, index }))
    .filter((entry): entry is { value: number; index: number } => entry.value != null && Number.isFinite(entry.value));
  if (valid.length === 0) return null;

  const fmt = format ?? ((value: number) => value.toFixed(1));
  const labelAt = (index: number) => labels?.[index] ?? "";

  // Largest swing between two adjacent samples: the reading a reader would
  // point at if asked "when did this change direction?".
  let turning: string | null = null;
  if (valid.length >= 3) {
    let bestIndex = -1;
    let largestSwing = 0;
    for (let index = 1; index < valid.length - 1; index += 1) {
      const before = valid[index]!.value - valid[index - 1]!.value;
      const after = valid[index + 1]!.value - valid[index]!.value;
      if ((before > 0 && after < 0) || (before < 0 && after > 0)) {
        const swing = Math.abs(before) + Math.abs(after);
        if (swing > largestSwing) {
          largestSwing = swing;
          bestIndex = index;
        }
      }
    }
    if (bestIndex > 0) {
      const point = valid[bestIndex]!;
      const where = labelAt(point.index);
      turning = `${where ? `${where} ` : ""}${fmt(point.value)}`;
    }
  }

  const first = valid[0]!;
  const last = valid[valid.length - 1]!;
  const firstWhere = labelAt(first.index);
  const lastWhere = labelAt(last.index);
  return {
    label,
    start: `${firstWhere ? `${firstWhere} ` : ""}${fmt(first.value)}`,
    turning,
    end: `${lastWhere ? `${lastWhere} ` : ""}${fmt(last.value)}`,
    points: valid.length,
  };
}

/** Drop the nulls so a caller can pass `summarizeSeries(...) ? [item] : []`. */
export function summaryItems(...items: readonly (ChartSummaryItem | null)[]): ChartSummaryItem[] {
  return items.filter((item): item is ChartSummaryItem => item != null);
}
