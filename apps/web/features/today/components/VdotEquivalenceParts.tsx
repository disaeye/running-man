"use client";

import Link from "next/link";
import { activityDetailUrl } from "@shared/config/training-nav";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { cn } from "@shared/lib/utils";
import type { VdotTrendPoint } from "../hooks/useAthleteHome";
import type { DistanceEquivalenceRow } from "../lib/vdot-equivalence";

function formatDeltaShort(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}秒`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem === 0 ? `${m}分` : `${m}分${rem}秒`;
}

function PbDeltaPill({ deltaS }: { readonly deltaS: number }) {
  return (
    <span
      className={cn(
        "rounded-full px-1.5 py-0.5 font-sans text-caption1",
        deltaS > 0 ? "bg-tint-recovery text-domain-recovery" : "bg-surface-overlay text-text-secondary",
      )}
    >
      {deltaS > 0
        ? `有望快${formatDeltaShort(deltaS)}`
        : deltaS === 0
          ? "持平 PB"
          : `PB快${formatDeltaShort(-deltaS)}`}
    </span>
  );
}

/** 四距离等效表中的个人 PB 单元格：保留可点击跳转，缺失活动 ID 时仍显示成绩与差值。 */
export function PbCell({ row }: { readonly row: DistanceEquivalenceRow }) {
  if (!row.pbFormatted) return <span className="text-caption1 text-text-muted">{NO_VALUE}</span>;
  const content = (
    <>
      <span>{row.pbFormatted}</span>
      {row.deltaS != null ? <PbDeltaPill deltaS={row.deltaS} /> : null}
    </>
  );
  if (row.pbActivityId) {
    return (
      <Link
        href={activityDetailUrl(row.pbActivityId, "/")}
        className="focus-ring num inline-flex min-h-11 min-w-11 items-center justify-end gap-1.5 rounded-md px-1 text-caption1 font-medium text-accent-strong hover:underline"
      >
        {content}
      </Link>
    );
  }
  return (
    <span className="num inline-flex items-center justify-end gap-1.5 text-caption1 font-medium text-text-primary">
      {content}
    </span>
  );
}

/** VDOT 90 天趋势迷你折线图。 */
export function VdotSparkline({ points }: { readonly points: readonly VdotTrendPoint[] }) {
  if (points.length < 2) return null;
  const values = points.map((p) => p.vdot);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.5, max - min);
  const coords = points.map((p, i) => {
    const x = (i / (points.length - 1)) * 144 + 8;
    const y = 34 - ((p.vdot - min) / span) * 26;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <svg width={160} height={40} viewBox="0 0 160 40" aria-hidden="true" className="block h-8 w-28 shrink-0 sm:h-10 sm:w-40">
      <polyline
        fill="none"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords.join(" ")}
        className="stroke-[var(--color-fill-recovery)]"
      />
    </svg>
  );
}
