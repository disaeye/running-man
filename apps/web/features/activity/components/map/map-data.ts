"use client";

import type { GpsTrackPoint } from "@features/activity/lib/gps-track";
import { HR_INTENSITY_RAMP, ROUTE_SPEED_RAMP, rampColor } from "@shared/lib/chart-subject";
import type { StreamMap, StreamPoint } from "@shared/types/activity";

export interface TrackSample {
  readonly point: GpsTrackPoint;
  /** 相对纪元的秒时间戳 */
  readonly timeSec: number;
  /** 就近速度流数值（m/s），超过容差视为无数据 */
  readonly speed: number | null;
  readonly hr: number | null;
}

const JOIN_TOLERANCE_MS = 15000;
export const NO_DATA_COLOR = "var(--color-text-muted)";

/** 将速度/心率流按时间就近合并到轨迹点上（输入均按时间升序） */
export function joinTrackSamples(
  track: readonly GpsTrackPoint[],
  streams: StreamMap,
): TrackSample[] {
  const speedLookup = nearestValueLookup(streams["speed"] ?? []);
  const hrLookup = nearestValueLookup(streams["heart_rate"] ?? []);
  return track.map((point) => {
    const timeSec = new Date(point.sample_time).getTime() / 1000;
    return {
      point,
      timeSec,
      speed: speedLookup(timeSec),
      hr: hrLookup(timeSec),
    };
  });
}

function nearestValueLookup(rows: readonly StreamPoint[]): (timeSec: number) => number | null {
  const ts = rows.map((p) => ({ t: new Date(p.sample_time).getTime(), v: p.value }));
  let cursor = 0;
  return (timeSec: number) => {
    const t = timeSec * 1000;
    while (
      cursor + 1 < ts.length &&
      Math.abs(ts[cursor + 1]!.t - t) < Math.abs(ts[cursor]!.t - t)
    ) {
      cursor += 1;
    }
    const current = ts[cursor];
    return current != null && Math.abs(current.t - t) < JOIN_TOLERANCE_MS ? current.v : null;
  };
}

/**
 * Slow → fast along a neutral-to-blue ramp.
 *
 * Deliberately not red → amber → blue: red is the status colour for danger, and
 * painting the slowest stretch of a route with it told a colour-blind reader the
 * run went wrong. The ends come from `chart-subject.ts` so P1-1 can swap the
 * tokens without touching this function.
 */
export function speedToColor(speed: number | null, min: number, max: number): string {
  if (speed == null || max === min) return NO_DATA_COLOR;
  const ratio = Math.min(1, Math.max(0, (speed - min) / (max - min)));
  return rampColor(ROUTE_SPEED_RAMP, ratio);
}

/** Low → high along the primary-to-warning ramp: a hard effort is a real warning. */
export function hrToColor(hr: number | null, min: number, max: number): string {
  if (hr == null || max === min) return NO_DATA_COLOR;
  const ratio = Math.min(1, Math.max(0, (hr - min) / (max - min)));
  return rampColor(HR_INTENSITY_RAMP, ratio);
}
