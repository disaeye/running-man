import type { TimePoint } from "./stream-series";

/** Prepare once per immutable series; sorted timestamps support binary lookup. */
export function createTimeLookup(points: readonly TimePoint[]) {
  let sorted = true;
  let sampleInterval = 20;
  for (let index = 0; index < points.length; index += 1) {
    const time = points[index]!.timeSec;
    if (!Number.isFinite(time)) sorted = false;
    if (index === 0) continue;
    const gap = time - points[index - 1]!.timeSec;
    if (gap < 0) sorted = false;
    if (gap > sampleInterval) sampleInterval = gap;
  }

  return (timeSec: number, toleranceSec?: number): number | null => {
    const tolerance = toleranceSec ?? sampleInterval;
    if (!sorted || !Number.isFinite(timeSec)) return linearValueAt(points, timeSec, tolerance);
    const next = lowerBound(points, timeSec);
    // An earlier duplicate wins ties, just as the original linear scan did.
    const previous = next > 0 ? lowerBound(points, points[next - 1]!.timeSec) : -1;
    let best: TimePoint | null = null;
    let bestDelta = Infinity;
    for (const index of [previous, next]) {
      if (index < 0 || index >= points.length) continue;
      const point = points[index]!;
      const delta = Math.abs(point.timeSec - timeSec);
      if (delta < bestDelta) {
        best = point;
        bestDelta = delta;
      }
    }
    return best && bestDelta <= tolerance ? best.value : null;
  };
}

/** A one-off lookup; callers doing repeated reads should retain createTimeLookup(). */
export function valueAt(points: readonly TimePoint[], timeSec: number, toleranceSec?: number): number | null {
  return createTimeLookup(points)(timeSec, toleranceSec);
}

function lowerBound(points: readonly TimePoint[], timeSec: number): number {
  let low = 0;
  let high = points.length;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (points[mid]!.timeSec < timeSec) low = mid + 1;
    else high = mid;
  }
  return low;
}

function linearValueAt(points: readonly TimePoint[], timeSec: number, tolerance: number): number | null {
  let best: TimePoint | null = null;
  let bestDelta = Infinity;
  for (const point of points) {
    const delta = Math.abs(point.timeSec - timeSec);
    if (delta < bestDelta) {
      best = point;
      bestDelta = delta;
    }
  }
  return best && bestDelta <= tolerance ? best.value : null;
}
