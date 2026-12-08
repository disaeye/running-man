"use client";

import { useCallback, useId, useMemo } from "react";
import { createTimeLookup, formatElapsed } from "@features/activity/lib/stream-series";
import { buildStreamGeometry, STREAM_PAD_X, STREAM_PAD_Y, STREAM_VIEW_H, STREAM_VIEW_W } from "@features/activity/lib/stream-chart-geometry";
import type { ScrubSource } from "@shared/lib/chart-scrub";
import { ChartFrame } from "@shared/ui/ChartFrame";
import { summarizeSeries, summaryItems } from "@shared/ui/chart-summary-helpers";
import { READER_TERMS } from "@shared/config/reader-terms";

export interface StreamMiniChartProps {
  title: string;
  unit: string;
  points: Parameters<typeof buildStreamGeometry>[0];
  domain: Parameters<typeof buildStreamGeometry>[1];
  color: string;
  invertY?: boolean;
  formatValue: (value: number) => string;
  hoverTimeSec: number | null;
  onHoverTime: (timeSec: number | null, source: ScrubSource) => void;
  testId?: string;
}

/**
 * SVG adapter for a single activity stream.
 *
 * It maps the shared ChartFrame scrub ratio onto the activity time domain,
 * while all actual pointer handling and the visible crosshair are owned by the
 * same frame used by every other adapter.
 */
export function StreamMiniChart(props: StreamMiniChartProps) {
  const { title, unit, points, domain, color, invertY = false, formatValue, hoverTimeSec, onHoverTime, testId } = props;
  const gradientId = useId();
  const geometry = useMemo(() => buildStreamGeometry(points, domain, invertY), [points, domain, invertY]);
  const lookup = useMemo(
    () => createTimeLookup(geometry?.visiblePoints ?? []),
    [geometry],
  );
  const summary = useMemo(() => {
    if (!geometry) return [];
    return summaryItems(
      summarizeSeries({
        label: title,
        values: geometry.visiblePoints.map((point) => point.value),
        labels: geometry.visiblePoints.map((point) => formatElapsed(point.timeSec - domain.start)),
        format: (value) => `${formatValue(value)} ${unit}`.trim(),
      }),
    );
  }, [geometry, title, domain.start, formatValue, unit]);

  const onScrub = useCallback(
    (ratio: number | null, source: ScrubSource) => {
      if (ratio == null) {
        onHoverTime(null, source);
        return;
      }
      onHoverTime(domain.start + ratio * (domain.end - domain.start), source);
    },
    [domain, onHoverTime],
  );
  if (!geometry) {
    return (
      <ChartFrame title={title} height="stream" empty={`暂无${title}数据`} testId={testId}>
        <span />
      </ChartFrame>
    );
  }

  const hoverValue = hoverTimeSec != null ? lookup(hoverTimeSec) : null;
  const hoverPoint =
    hoverTimeSec != null && hoverValue != null
      ? { x: geometry.toX(hoverTimeSec), y: geometry.toY(hoverValue) }
      : null;
  const reading = hoverValue ?? geometry.average;
  return (
    <ChartFrame
      title={title}
      subtitle={reading != null ? `${hoverValue != null ? "" : `${READER_TERMS.movingAverage} `}${formatValue(reading)} ${unit}` : undefined}
      height="stream"
      summary={summary}
      selectedRatio={hoverTimeSec == null ? null : Math.min(1, Math.max(0, (hoverTimeSec - domain.start) / (domain.end - domain.start)))}
      scrubInset={STREAM_PAD_X / STREAM_VIEW_W}
      scrubLabel={(ratio) => {
        const timeSec = domain.start + ratio * (domain.end - domain.start);
        const value = lookup(timeSec);
        return value == null ? `${title} 无该时刻读数` : `${formatElapsed(timeSec - domain.start)} ${title} ${formatValue(value)} ${unit}`.trim();
      }}
      onScrub={onScrub}
      testId={testId}
    >
      <div className="relative h-full w-full">
        <div className={`relative h-full w-full touch-pan-y overflow-hidden ${hoverPoint ? "cursor-crosshair" : ""}`} data-chart-stream-surface>
          <span aria-hidden="true" className="num pointer-events-none absolute top-1 left-1 z-10 rounded-full bg-surface-card/80 px-1 text-caption2 text-text-muted">
            {formatValue(invertY ? geometry.min : geometry.max)}
          </span>
          <span aria-hidden="true" className="num pointer-events-none absolute bottom-1 left-1 z-10 rounded-full bg-surface-card/80 px-1 text-caption2 text-text-muted">
            {formatValue(invertY ? geometry.max : geometry.min)}
          </span>
          <svg viewBox={`0 0 ${STREAM_VIEW_W} ${STREAM_VIEW_H}`} className="h-full w-full" preserveAspectRatio="none">
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.18} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <path d={geometry.area} fill={`url(#${gradientId})`} />
            <path d={geometry.line} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            {hoverPoint ? (
              <>
                <line x1={hoverPoint.x} y1={STREAM_PAD_Y} x2={hoverPoint.x} y2={STREAM_VIEW_H - STREAM_PAD_Y} stroke="var(--color-chart-pace)" strokeWidth="1" strokeDasharray="3 3" opacity="0.7" vectorEffect="non-scaling-stroke" />
                <circle cx={hoverPoint.x} cy={hoverPoint.y} r="3" fill={color} stroke="var(--color-surface-card)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
              </>
            ) : null}
          </svg>
        </div>
      </div>
    </ChartFrame>
  );
}
