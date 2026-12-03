import { Flag } from "lucide-react";
import { formatClock, formatPaceFromSeconds } from "@shared/lib/format";

interface GoalTimeScaleProps {
  readonly distanceM: number | null;
  readonly pbTimeS: number | null;
  readonly predictedTimeS: number | null;
  readonly targetTimeS: number | null;
  readonly actualTimeS?: number | null;
}

const LANES = [
  { key: "targetTimeS", label: "目标", color: "var(--color-domain-warm)" },
  { key: "predictedTimeS", label: "预测", color: "var(--color-domain-strain)" },
  { key: "pbTimeS", label: "PB", color: "var(--color-domain-recovery)" },
  { key: "actualTimeS", label: "实测", color: "var(--color-text-primary)" },
] as const;

export function GoalTimeScale(times: GoalTimeScaleProps) {
  const lanes = LANES.flatMap((lane) => {
    const seconds = times[lane.key];
    return seconds != null && Number.isFinite(seconds) && seconds > 0 ? [{ ...lane, seconds }] : [];
  });
  if (lanes.length === 0) return null;

  const hasComparison = lanes.length > 1;
  const fastest = Math.min(...lanes.map(({ seconds }) => seconds));
  const slowest = Math.max(...lanes.map(({ seconds }) => seconds));
  const span = Math.max(30, slowest - fastest);
  const midpoint = (fastest + slowest) / 2;
  const position = (time: number) => hasComparison ? 50 + 80 * (time - midpoint) / span : 96;
  const target = lanes.find(({ key }) => key === "targetTimeS");
  const predicted = lanes.find(({ key }) => key === "predictedTimeS");
  const gap = target && predicted ? Math.round(predicted.seconds - target.seconds) : null;

  return (
    <figure data-testid="goal-time-scale" className="space-y-2 rounded-xl bg-tint-strain/65 px-3 py-2.5">
      <figcaption className="flex flex-wrap items-center justify-between gap-x-2 text-caption1 text-text-secondary">
        <span className="inline-flex items-center gap-1.5 font-medium"><Flag className="size-3.5" aria-hidden="true" />冲线时间轴</span>
        {gap != null ? <span className="num font-semibold text-text-primary">{gap === 0 ? "与目标持平" : `${gap < 0 ? "领先" : "差"} ${formatClock(Math.abs(gap))}`}</span> : null}
      </figcaption>
      <div className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-2">
        {hasComparison ? (
          <div aria-hidden="true" className="col-start-2 flex justify-between text-caption1 text-text-muted"><span>较快</span><span>较慢</span></div>
        ) : null}
        {lanes.map(({ key, label, seconds, color }, index) => (
          <div key={key} data-finish-lane={key} className="col-span-3 grid grid-cols-subgrid items-center">
            <span className="text-caption1 font-medium text-text-secondary">{label}</span>
            <div aria-hidden="true" className={`relative h-6 border-t border-border-subtle bg-surface-card/75 ${index === lanes.length - 1 ? "border-b" : ""}`}>
              {target ? <span className="absolute inset-y-0 border-l border-dashed border-domain-warm/55" style={{ left: `${position(target.seconds)}%` }} /> : null}
              <span className="absolute left-0 top-1/2 h-0.5 -translate-y-1/2" style={{ width: `${position(seconds)}%`, backgroundColor: color }} />
              <span className="absolute top-1/2 h-3 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm" style={{ left: `${position(seconds)}%`, backgroundColor: color }} />
            </div>
            <div className="num py-1 text-right text-caption1 font-semibold text-text-primary">
              <span className="block">{formatClock(seconds)}</span>
              {times.distanceM != null && times.distanceM > 0 && key !== "pbTimeS" ? (
                <span className="block font-normal text-text-muted">{formatPaceFromSeconds(Math.round(seconds * 1000 / times.distanceM))}/km</span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </figure>
  );
}
