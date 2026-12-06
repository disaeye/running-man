import { ChartFrame } from "@shared/ui/ChartFrame";
import { summarizeSeries, summaryItems } from "@shared/ui/chart-summary-helpers";
import { scrubPointIndex, scrubValueLabel } from "@shared/lib/chart-scrub";

export interface SparkSample {
  readonly day: string;
  readonly value: number | null | undefined;
}

export function InlineSparkline({ samples, color, label, invert = false }: {
  readonly samples: readonly SparkSample[];
  readonly color: string;
  readonly label: string;
  readonly invert?: boolean;
}) {
  const byDay = new Map<number, number>();
  for (const { day, value } of samples) {
    const timestamp = Date.parse(day);
    if (Number.isFinite(timestamp) && value != null && Number.isFinite(value)) byDay.set(timestamp, value);
  }
  const points = [...byDay].sort(([a], [b]) => a - b).slice(-21);
  const hasData = points.length >= 2;
  const values = points.map(([, value]) => value);
  // Keep the 40px plot box and the ChartDataSummary toggle mounted even before
  // the SWR history arrives. Returning null until two points existed inserted
  // five new figures into the analysis StatStrip after first paint, pushing the
  // later cards down (Lighthouse caught a 0.19 CLS burst on that transition).
  const summary = hasData
    ? summaryItems(
        summarizeSeries({ label, values: points.map(([, value]) => value), labels: points.map(([date]) => new Date(date).toISOString().slice(5, 10)) }),
      )
    : [{ label, start: "未记录", turning: null, end: "未记录", points: 0 }];
  const start = points[0]?.[0] ?? 0;
  const end = points.at(-1)?.[0] ?? start;
  const min = values.length ? Math.min(...values) : 0;
  const span = values.length ? Math.max(...values) - min : 0;
  const path = hasData ? points.map(([date, value]) => {
    const x = 2 + 72 * (date - start) / (end - start);
    const ratio = span > 0 ? (value - min) / span : 0.5;
    const y = 4 + 16 * (invert ? ratio : 1 - ratio);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ') : "";

  return (
    <ChartFrame
      height="compact"
      summary={summary}
      ariaLabel={hasData ? label : `${label}：暂无足够数据`}
      scrubLabel={(ratio) => scrubValueLabel(label, values[scrubPointIndex(ratio, points.length)])}
      className="w-20 max-w-full"
      testId="inline-sparkline"
    >
      <div data-sparkline-chart role="img" aria-label={hasData ? label : `${label}：暂无足够数据`} className="relative h-full w-full">
        <svg viewBox="0 0 76 24" className="block h-full w-full" preserveAspectRatio="none">
          {hasData ? <polyline fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" points={path} vectorEffect="non-scaling-stroke" /> : null}
        </svg>
      </div>
    </ChartFrame>
  );
}
