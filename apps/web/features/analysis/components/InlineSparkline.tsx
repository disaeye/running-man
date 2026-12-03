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
  if (points.length < 2) return null;
  const start = points[0]![0];
  const end = points.at(-1)![0];
  const values = points.map(([, value]) => value);
  const min = Math.min(...values);
  const span = Math.max(...values) - min;
  const path = points.map(([date, value]) => {
    const x = 2 + 72 * (date - start) / (end - start);
    const ratio = span > 0 ? (value - min) / span : 0.5;
    const y = 4 + 16 * (invert ? ratio : 1 - ratio);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  return (
    <svg role="img" aria-label={label} viewBox="0 0 76 24" className="mt-1.5 block h-6 w-20 max-w-full">
      <polyline fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" points={path} />
    </svg>
  );
}
