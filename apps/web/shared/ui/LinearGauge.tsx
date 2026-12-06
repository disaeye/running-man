"use client";

import { cn } from "@shared/lib/utils";

export interface LinearGaugeBand {
  readonly key: string;
  readonly label?: string;
  /** 起止位置（百分比 0–100），用于拼出 3 段或安全走廊标尺 */
  readonly fromPct: number;
  readonly toPct: number;
  readonly toneClass: string;
}

interface LinearGaugeProps {
  /** 当前指示值落在整个标尺上的百分比位置（0–100，若 null 则仅渲染轨道，不画指针） */
  readonly valuePct: number | null;
  readonly bands: readonly LinearGaugeBand[];
  readonly leftLabel?: string;
  readonly centerLabel?: string;
  readonly rightLabel?: string;
  readonly dark?: boolean;
  readonly ariaLabel: string;
  readonly className?: string;
}

/**
 * 线性生理刻度尺：就绪度 0–100 三色段、ACWR 0.8–1.3 安全走廊与 TSB 状态带。
 *
 * It is a read-only scale, and it must not look like a slider: the pointer is a
 * fixed marker on a banded track, with no thumb and no drag affordance. A
 * reader has to be able to tell "this is a measurement" from "this is a control"
 * without touching it.
 *
 * A ring is not banned — `ReadinessArcGauge` is the one radial instrument, and
 * it earns it by being the single hero number on the home screen. The rule is
 * that a *secondary* reading stays linear: a ring per metric turns a page into
 * a dashboard of dials.
 */
export function LinearGauge({
  valuePct,
  bands,
  leftLabel,
  centerLabel,
  rightLabel,
  dark = false,
  ariaLabel,
  className,
}: LinearGaugeProps) {
  const clamped =
    valuePct == null || !Number.isFinite(valuePct)
      ? null
      : Math.max(2, Math.min(98, valuePct));

  return (
    <div className={cn("space-y-1.5", className)}>
      <div
        role="img"
        aria-label={ariaLabel}
        className={cn(
          "relative h-2.5 w-full overflow-visible rounded-full",
          dark ? "bg-surface-dark-soft" : "bg-surface-overlay",
        )}
      >
        <div className="relative h-full w-full overflow-hidden rounded-full">
          {bands.map((band) => (
            <span
              key={band.key}
              style={{
                left: `${band.fromPct}%`,
                width: `${Math.max(0, band.toPct - band.fromPct)}%`,
              }}
              className={cn("absolute inset-y-0", band.toneClass)}
            />
          ))}
        </div>

        {clamped != null ? (
          // A read-only marker, not a thumb: a vertical tick that crosses the
          // track. A round knob with a ring is exactly what a slider looks
          // like, and a reader would try to drag it.
          <span
            aria-hidden="true"
            style={{ left: `${clamped}%` }}
            className={cn(
              "absolute top-1/2 h-4 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full",
              dark ? "bg-on-dark" : "bg-text-primary",
            )}
          />
        ) : null}
      </div>

      {leftLabel || centerLabel || rightLabel ? (
        <div
          className={cn(
            "num flex items-center justify-between text-caption1 leading-none",
            dark ? "text-on-dark-soft" : "text-text-muted",
          )}
        >
          <span>{leftLabel ?? ""}</span>
          <span>{centerLabel ?? ""}</span>
          <span>{rightLabel ?? ""}</span>
        </div>
      ) : null}
    </div>
  );
}
