import { describe, expect, it } from "vitest";
import { NO_VALUE } from "@shared/lib/use-data-state";
import type { WellnessPoint } from "@features/health/hooks/useWellness";
import { buildAthleteCorridors } from "./athlete-corridors";

function emptyWellness(day: string, hrv: number | null, resting_hr: number | null): WellnessPoint {
  return {
    day,
    resting_hr,
    hrv,
    hrv_sdnn: null,
    weight: null,
    body_fat_pct: null,
    sleep_secs: null,
    sleep_score: null,
    sleep_quality: null,
    avg_sleeping_hr: null,
    steps: null,
    vo2max: null,
    spo2: null,
    respiration_rate: null,
    systolic_bp: null,
    diastolic_bp: null,
    kcal_consumed: null,
    carbs_g: null,
    protein_g: null,
    fat_g: null,
    hydration: null,
    menstrual_phase: null,
    menstrual_phase_predicted: null,
    fatigue: null,
    soreness: null,
    stress: null,
    mood: null,
    motivation: null,
    injury_status: null,
    source_readiness: null,
  };
}

describe("buildAthleteCorridors", () => {
  it("computes real 90-day P10-P90 bands and flags out-of-band metrics only", () => {
    const wellness90d = [
      emptyWellness("2026-10-01", 60, 48),
      emptyWellness("2026-10-02", 64, 49),
      emptyWellness("2026-10-03", 68, 50),
      emptyWellness("2026-10-04", 72, 51),
      emptyWellness("2026-10-05", 76, 52),
      emptyWellness("2026-10-06", 70, 50),
    ];

    const result = buildAthleteCorridors({
      readiness: {
        score: 76,
        level: "moderate",
        factors: [],
        recommendation: "",
        max_intensity: "moderate",
        readings: {
          hrv: { value: 68, unit: "ms", baseline: 69, delta: -1, observedOn: "2026-10-06" },
          resting_hr: { value: 49, unit: "bpm", baseline: 50, delta: -1, observedOn: "2026-10-06" },
          sleep_secs: null,
        },
      },
      wellness90d,
      latestPmc: { tsb: -8, acwr: 1.38 },
      recentLoad: null,
    });

    expect(result.map((c) => c.key)).toEqual(["hrv", "rhr", "tsb", "acwr"]);
    expect(result[0]!.status).toBe("ok");
    expect(result[1]!.status).toBe("ok");
    expect(result[2]!.status).toBe("ok");
    expect(result[2]!.valueText).toBe("-8.0");
    expect(result[3]!.status).toBe("warn");
    expect(result[3]!.valueText).toBe("1.38");
  });

  it("renders NO_VALUE without unit concatenation when inputs are absent", () => {
    const result = buildAthleteCorridors({
      readiness: null,
      wellness90d: [],
      latestPmc: null,
      recentLoad: null,
    });
    for (const item of result) {
      expect(item.valueText).toBe(NO_VALUE);
      expect(item.unit).toBeUndefined();
      expect(item.status).toBe("missing");
    }
  });
});
