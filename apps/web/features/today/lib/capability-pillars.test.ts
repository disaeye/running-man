import { describe, expect, it } from "vitest";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { buildCapabilityPillars } from "./capability-pillars";
import { buildDistanceEquivalenceRows } from "./vdot-equivalence";

describe("buildCapabilityPillars", () => {
  it("marks only the lowest warning pillar as bottleneck", () => {
    const eq = buildDistanceEquivalenceRows(50, [
      { type: "fastest_5000m", label: "5K", sport: "Run", date: "2026-10-01", activityId: "a1", value_formatted: "19:30" },
      { type: "fastest_21097m", label: "半马", sport: "Run", date: "2026-10-10", activityId: "a2", value_formatted: "1:33:00" },
    ]);

    const rows = buildCapabilityPillars({
      vdot: 50,
      primaryGoal: null,
      equivalenceRows: eq,
      intensityPoints28d: [
        { bucket: "W1", zoneSeconds: [3600, 3600, 1000, 800, 200], byZone: {}, distributionType: "hr" },
      ],
      kineticChains14d: {
        chains: [
          { key: "hip_glute", label: "臀髋稳定", hard_sets: 4, target_sets: 6 },
          { key: "posterior", label: "后链腘绳", hard_sets: 0, target_sets: 6 },
          { key: "quad_knee", label: "股四头", hard_sets: 3, target_sets: 6 },
          { key: "calf_ankle", label: "小腿跟腱", hard_sets: 0, target_sets: 6 },
          { key: "core_anti_rot", label: "核心抗旋", hard_sets: 0, target_sets: 6 },
        ],
      },
      planQuality28d: {
        grade: "B",
        score: 85,
        message: "良好",
        weekly_tss: 320,
        target_tss: 350,
        key_sessions_completed: 7,
        key_sessions_total: 8,
        concerns: [],
      },
    });

    expect(rows).toHaveLength(5);
    const bottlenecks = rows.filter((r) => r.isBottleneck);
    expect(bottlenecks).toHaveLength(1);
    expect(bottlenecks[0]!.key).toBe("strength");
  });

  it("returns NO_VALUE honestly when all telemetry streams are empty", () => {
    const rows = buildCapabilityPillars({
      vdot: null,
      primaryGoal: null,
      equivalenceRows: [],
      intensityPoints28d: [],
      kineticChains14d: null,
      planQuality28d: null,
    });
    expect(rows.every((r) => r.valueText === NO_VALUE && !r.isBottleneck)).toBe(true);
  });
});
