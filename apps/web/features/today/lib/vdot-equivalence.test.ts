import { describe, expect, it } from "vitest";
import {
  buildDistanceEquivalenceRows,
  equivalentRaceTimeS,
  parseClockToSeconds,
  vdotFromPerformance,
  vdotFromThresholdPace,
} from "./vdot-equivalence";

describe("vdot-equivalence math", () => {
  it("matches Daniels VDOT ≈ 49.8 for a 20:00 5K and threshold pace inversion", () => {
    expect(vdotFromPerformance(5000, 1200)).toBe(49.8);
    expect(vdotFromThresholdPace(242)).toBeCloseTo(53.4, 1);
  });

  it("solves 4-distance equivalent times monotonically and matches forward vdot", () => {
    const t5k = equivalentRaceTimeS(50, 5000)!;
    const t10k = equivalentRaceTimeS(50, 10000)!;
    const thm = equivalentRaceTimeS(50, 21097.5)!;
    const tfm = equivalentRaceTimeS(50, 42195)!;
    expect(t5k).toBeGreaterThan(1180);
    expect(t5k).toBeLessThan(1210);
    expect(t10k).toBeGreaterThan(2450);
    expect(thm).toBeGreaterThan(5400);
    expect(tfm).toBeGreaterThan(11400);
    expect(vdotFromPerformance(10000, t10k)).toBe(50);
    expect(vdotFromPerformance(42195, tfm)).toBe(50);
  });

  it("returns null for missing or non-physiological VDOT inputs", () => {
    expect(equivalentRaceTimeS(null, 5000)).toBeNull();
    expect(equivalentRaceTimeS(0, 5000)).toBeNull();
  });

  it("parses MM:SS and H:MM:SS formats and compares real PBs without inventing gaps", () => {
    expect(parseClockToSeconds("19:45")).toBe(1185);
    expect(parseClockToSeconds("1:32:10")).toBe(5530);
    expect(parseClockToSeconds("")).toBeNull();

    const rows = buildDistanceEquivalenceRows(50, [
      {
        type: "fastest_5000m",
        label: "5K",
        sport: "Run",
        date: "2026-10-01",
        activityId: "a1",
        value_formatted: "19:40",
      },
      {
        type: "fastest_10000m",
        label: "10K",
        sport: "Run",
        date: "2026-10-05",
        activity_id: "a2",
        value_formatted: "41:20",
      } as unknown as Parameters<typeof buildDistanceEquivalenceRows>[1][number],
    ]);
    expect(rows).toHaveLength(4);
    expect(rows[0]!.pbFormatted).toBe("19:40");
    expect(rows[0]!.pbActivityId).toBe("a1");
    expect(rows[0]!.deltaS).toBeLessThan(0);
    expect(rows[1]!.pbFormatted).toBe("41:20");
    expect(rows[1]!.pbActivityId).toBe("a2");
    expect(rows[3]!.pbFormatted).toBeNull();
    expect(rows[3]!.deltaS).toBeNull();
  });
});
