import { describe, expect, it } from "vitest";
import { buildStreamGeometry } from "./stream-chart-geometry";
import { createTimeLookup, valueAt } from "./stream-time-lookup";
import type { TimePoint } from "./stream-series";

/** The pre-optimization semantics, without Math.max's argument-count limit. */
function reference(points: readonly TimePoint[], timeSec: number, toleranceSec?: number) {
  let sampleInterval = 20;
  let best: TimePoint | null = null;
  let bestDelta = Infinity;
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index]!;
    if (index > 0) sampleInterval = Math.max(sampleInterval, point.timeSec - points[index - 1]!.timeSec || 0);
    const delta = Math.abs(point.timeSec - timeSec);
    if (delta < bestDelta) {
      best = point;
      bestDelta = delta;
    }
  }
  return best && bestDelta <= (toleranceSec ?? sampleInterval) ? best.value : null;
}

describe("stream time lookup", () => {
  it("keeps ties and duplicate timestamps on the first sample", () => {
    const points = [{ timeSec: 10, value: 1 }, { timeSec: 10, value: 2 }, { timeSec: 20, value: 3 }];
    const lookup = createTimeLookup(points);
    expect(lookup(10)).toBe(1);
    expect(lookup(15)).toBe(1);
    expect(lookup(19)).toBe(3);
    expect(lookup(100, 5)).toBeNull();
    expect(valueAt(points, 15)).toBe(1);
  });

  it("matches the old linear semantics for ordered and unordered samples", () => {
    const samples: TimePoint[][] = [
      [],
      [{ timeSec: 0, value: 5 }],
      [{ timeSec: 0, value: 1 }, { timeSec: 0, value: 2 }, { timeSec: 50, value: 3 }],
      [{ timeSec: 30, value: 1 }, { timeSec: -5, value: 2 }, { timeSec: 30, value: 3 }],
      [{ timeSec: NaN, value: 1 }, { timeSec: 3, value: 2 }, { timeSec: Infinity, value: 3 }],
    ];
    for (const points of samples) {
      const lookup = createTimeLookup(points);
      for (const time of [-100, -5, 0, 3, 10, 25, 30, 50, 100, NaN, Infinity]) {
        for (const tolerance of [undefined, 0, 7, 100]) {
          expect(lookup(time, tolerance)).toBe(reference(points, time, tolerance));
        }
      }
    }
  });

  it("handles a long activity without spreading samples onto the call stack", () => {
    const points = Array.from({ length: 150_000 }, (_, index) => ({ timeSec: index, value: index % 200 }));
    const lookup = createTimeLookup(points);
    expect(lookup(125_000.5)).toBe(125_000 % 200);
    const geometry = buildStreamGeometry(points, { start: 0, end: 149_999 }, false);
    expect(geometry?.visiblePoints).toHaveLength(points.length);
    expect(geometry?.min).toBe(0);
    expect(geometry?.max).toBe(199);
  });
});
