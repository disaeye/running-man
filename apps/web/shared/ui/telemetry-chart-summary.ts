import type { ChartSummaryItem } from "@shared/ui/ChartDataSummary";
import type { TelemetryBarSeries, TelemetryLineSeries } from "@shared/ui/telemetry-chart-types";

export function buildTelemetrySummary(
  lines: readonly TelemetryLineSeries[],
  bars: TelemetryBarSeries | undefined,
  labels: readonly string[],
): ChartSummaryItem[] {
  const candidates = [
    ...lines.map((l) => ({ label: l.label, data: l.data, format: l.format })),
    ...(bars ? [{ label: bars.label, data: bars.data, format: bars.format }] : []),
  ];

  const items: ChartSummaryItem[] = [];
  for (const s of candidates) {
    const valid = s.data
      .map((val, idx) => ({ val, idx }))
      .filter((e): e is { val: number; idx: number } => e.val != null && Number.isFinite(e.val));
    if (valid.length === 0) continue;
    const fmt = s.format ?? ((v: number) => v.toFixed(1));
    let turning: string | null = null;
    if (valid.length >= 3) {
      let best = -1;
      let maxSwing = 0;
      for (let i = 1; i < valid.length - 1; i += 1) {
        const d1 = valid[i]!.val - valid[i - 1]!.val;
        const d2 = valid[i + 1]!.val - valid[i]!.val;
        if ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) {
          const swing = Math.abs(d1) + Math.abs(d2);
          if (swing > maxSwing) {
            maxSwing = swing;
            best = i;
          }
        }
      }
      if (best > 0) {
        const lbl = labels[valid[best]!.idx];
        turning = `${lbl ? `${lbl} ` : ""}${fmt(valid[best]!.val)}`;
      }
    }
    items.push({
      label: s.label,
      start: fmt(valid[0]!.val),
      turning,
      end: fmt(valid[valid.length - 1]!.val),
      points: valid.length,
    });
  }
  return items;
}
