"use client";

import { useMemo } from "react";
import { cn } from "@shared/lib/utils";
import { decodePolyline } from "@shared/lib/decode-polyline";
import { projectGpsTrack } from "@features/activity/lib/gps-projection";

const THUMB_W = 96;
const THUMB_H = 72;
const THUMB_PAD = 10;

/**
 * 迷你 GPS 轨迹缩略框（对标 COROS Activities / Garmin 活动列表右侧轨迹图）。
 * 无有效轨迹时以等宽运动色条代替；色条只标类别，不编码距离或负荷。
 */
export function MiniRouteThumbnail({
  polyline,
  sportColor = "var(--color-sport-run)",
  className,
  compact = false,
}: {
  readonly polyline?: string | null;
  readonly sportColor?: string;
  readonly className?: string;
  readonly compact?: boolean;
}) {
  const projected = useMemo(() => {
    if (!polyline) return null;
    const decoded = decodePolyline(polyline, 5);
    if (decoded.length < 2) return null;
    const result = projectGpsTrack(decoded, {
      width: THUMB_W,
      height: THUMB_H,
      pad: THUMB_PAD,
    });
    if (result.points.length < 2) return null;
    return {
      pointsAttr: result.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "),
      start: result.points[0]!,
      end: result.points[result.points.length - 1]!,
    };
  }, [polyline]);

  if (!projected) {
    return (
      <span
        aria-hidden="true"
        data-sport-color-strip
        title="未记录 GPS 轨迹"
        className={cn("flex shrink-0 items-center justify-center", compact ? "h-3 w-11" : "h-3 w-14 sm:w-16")}
      >
        <span className="block h-1 w-7 rounded-full" style={{ backgroundColor: sportColor }} />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      data-route-thumbnail
      className={cn("relative block shrink-0 overflow-hidden border border-border-subtle bg-surface-overlay", compact ? "h-8 w-11 rounded-lg" : "h-[56px] w-[72px] rounded-xl sm:h-[68px] sm:w-[88px]", className)}
    >
      <svg
        viewBox={`0 0 ${THUMB_W} ${THUMB_H}`}
        className="h-full w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <line x1="0" y1="24" x2={THUMB_W} y2="24" stroke="var(--color-border-subtle)" strokeWidth="0.75" />
        <line x1="0" y1="48" x2={THUMB_W} y2="48" stroke="var(--color-border-subtle)" strokeWidth="0.75" />
        <line x1="32" y1="0" x2="32" y2={THUMB_H} stroke="var(--color-border-subtle)" strokeWidth="0.75" />
        <line x1="64" y1="0" x2="64" y2={THUMB_H} stroke="var(--color-border-subtle)" strokeWidth="0.75" />
        <polyline
          points={projected.pointsAttr}
          fill="none"
          stroke={sportColor}
          strokeWidth={2.25}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={projected.start.x} cy={projected.start.y} r="3" fill="var(--color-success)" />
        <circle cx={projected.end.x} cy={projected.end.y} r="3" fill="var(--color-accent-strong)" />
      </svg>
    </span>
  );
}
