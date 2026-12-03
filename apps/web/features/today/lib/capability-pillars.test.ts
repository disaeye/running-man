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
      planSessions: [],
      today: "2026-10-14",
    });

    expect(rows).toHaveLength(5);
    expect(rows.find((r) => r.key === "aerobic")).toMatchObject({ valueText: "50.0", pct: null });
    const bottlenecks = rows.filter((r) => r.isBottleneck);
    expect(bottlenecks).toHaveLength(1);
    expect(bottlenecks[0]!.key).toBe("strength");
  });

  it("counts scheduled sessions actually marked complete and excludes future sessions", () => {
    const session = (date: string, completed: boolean) => ({
      event_id: date, date, is_completed: completed, title: "轻松跑", training_type: "easy",
      duration_min: null, predicted_distance_m: null, pace_min_s_km: null, pace_max_s_km: null,
    });
    const rows = buildCapabilityPillars({
      vdot: null, primaryGoal: null, equivalenceRows: [], intensityPoints28d: [], kineticChains14d: null,
      today: "2026-10-14",
      planSessions: [session("2026-10-12", true), session("2026-10-13", false), session("2026-10-14", false), session("2026-10-15", false)],
    });
    expect(rows.find((r) => r.key === "adherence")).toMatchObject({ valueText: "50%", targetText: "本周 1/2 节课", pct: 50 });
  });

  it("returns NO_VALUE honestly when all telemetry streams are empty", () => {
    const rows = buildCapabilityPillars({
      vdot: null,
      primaryGoal: null,
      equivalenceRows: [],
      intensityPoints28d: [],
      kineticChains14d: null,
      planSessions: [],
      today: "2026-10-14",
    });
    expect(rows.every((r) => r.valueText === NO_VALUE && !r.isBottleneck)).toBe(true);
  });
});
