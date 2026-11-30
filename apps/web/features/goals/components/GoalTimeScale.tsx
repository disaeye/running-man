"use client";

import { formatClock } from "@shared/lib/format";

interface GoalTimeScaleProps {
  readonly pbFormatted: string | null;
  readonly predictedTimeS: number | null;
  readonly targetTimeS: number | null;
}

function parseFormattedSeconds(raw: string | null): number | null {
  if (!raw) return null;
  const clean = raw.trim();
  if (!/^\d{1,2}(:\d{2}){1,2}$/.test(clean)) return null;
  const parts = clean.split(":").map(Number);
  if (parts.length === 2) return (parts[0] ?? 0) * 60 + (parts[1] ?? 0);
  if (parts.length === 3) return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0);
  return null;
}

function formatGapDelta(deltaS: number): string {
  const abs = Math.abs(Math.round(deltaS));
  const min = Math.floor(abs / 60);
  const sec = abs % 60;
  const body = `${min}:${String(sec).padStart(2, "0")}`;
  return deltaS <= 0 ? `已达标 · 领先 ${body}` : `距目标差 ${body}`;
}

/**
 * 历史 PB → 当前预测 → 目标成绩 横向时间刻度条（嵌入深曜石赛事焦点卡，左快右慢）。
 */
export function GoalTimeScale({
  pbFormatted,
  predictedTimeS,
  targetTimeS,
}: GoalTimeScaleProps) {
  const pbS = parseFormattedSeconds(pbFormatted);
  const points: { key: string; label: string; sec: number; dotClass: string }[] = [];
  if (targetTimeS != null && targetTimeS > 0) {
    points.push({ key: "target", label: "目标", sec: targetTimeS, dotClass: "bg-fill-warm" });
  }
  if (predictedTimeS != null && predictedTimeS > 0) {
    points.push({ key: "pred", label: "预测", sec: predictedTimeS, dotClass: "bg-on-dark" });
  }
  if (pbS != null && pbS > 0) {
    points.push({ key: "pb", label: "PB", sec: pbS, dotClass: "bg-fill-recovery" });
  }

  if (points.length < 2) return null;

  const minSec = Math.min(...points.map((p) => p.sec));
  const maxSec = Math.max(...points.map((p) => p.sec));
  const span = Math.max(60, maxSec - minSec);
  const pad = Math.round(span * 0.14);
  const lo = minSec - pad;
  const hi = maxSec + pad;
  const pctOf = (sec: number) => Math.max(4, Math.min(96, ((sec - lo) / (hi - lo)) * 100));

  const targetPct = targetTimeS != null ? pctOf(targetTimeS) : null;
  const predPct = predictedTimeS != null ? pctOf(predictedTimeS) : null;
  const gapText =
    predictedTimeS != null && targetTimeS != null
      ? formatGapDelta(predictedTimeS - targetTimeS)
      : null;

  return (
    <div
      data-testid="goal-time-scale"
      className="space-y-2 rounded-xl bg-surface-dark-elevated/90 px-4 py-3"
    >
      <div className="flex items-center justify-between gap-2 text-caption1">
        <span className="font-medium text-on-dark-soft">完赛时间标尺（越靠左越快）</span>
        {gapText ? <span className="num font-medium text-on-dark">{gapText}</span> : null}
      </div>

      <div
        role="img"
        aria-label="目标成绩、当前预测与历史 PB 时间标尺"
        className="relative h-2.5 w-full overflow-visible rounded-full bg-surface-dark-soft/90"
      >
        {targetPct != null && predPct != null ? (
          <span
            style={{
              left: `${Math.min(targetPct, predPct)}%`,
              width: `${Math.abs(predPct - targetPct)}%`,
            }}
            className={`absolute inset-y-0 rounded-full ${
              predictedTimeS! <= targetTimeS! ? "bg-fill-recovery/90" : "bg-fill-warm/90"
            }`}
          />
        ) : null}

        {points.map((pt) => (
          <span
            key={pt.key}
            title={`${pt.label} ${formatClock(pt.sec)}`}
            style={{ left: `${pctOf(pt.sec)}%` }}
            className={`absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface-dark-soft ${pt.dotClass}`}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-caption1 text-on-dark-soft">
        {points
          .slice()
          .sort((a, b) => a.sec - b.sec)
          .map((pt) => (
            <span key={pt.key} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className={`size-2 rounded-full ${pt.dotClass}`} />
              <span>{pt.label}</span>
              <span className="num font-medium text-on-dark">{formatClock(pt.sec)}</span>
            </span>
          ))}
      </div>
    </div>
  );
}
