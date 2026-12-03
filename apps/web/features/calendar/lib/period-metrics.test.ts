import { describe, expect, it } from "vitest";
import type { ActivitySummary } from "@shared/types/activity";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import { comparePeriodMetrics, dayLoadValue } from "./period-metrics";

function activity(id: string, sport: string, tss: number | null = 42): ActivitySummary {
  return {
    activity_id: id, sport, tss, start_time: "2026-11-03T08:00:00Z",
    duration_s: 2880, distance_m: sport === "Run" ? 5000 : null,
    avg_hr: null, max_hr: null, avg_power: null, np: null, intensity_factor: null,
    icu_ctl: null, avg_cadence: null, avg_speed: null, elevation_gain_m: null,
    calories: null, external_id: null, source: null, file_type: null, device_name: null,
  };
}

function plan(id: string, fields: Partial<CalendarEventDTO> = {}): CalendarEventDTO {
  return {
    event_id: id, category: "workout", start_time: "2026-11-03T09:00:00Z", sport_type: "Run",
    predicted_distance_m: 5000, predicted_tss: 45,
    workout_prescription: { type: "easy", duration_min: 50, segments: [] }, ...fields,
  };
}

describe("plan completion evidence", () => {
  it("does not credit unrelated strength work or an unlinked same-day run", () => {
    const comparison = comparePeriodMetrics([activity("gym", "Workout"), activity("unlinked", "Run")], [plan("one")]);
    expect(comparison.metrics.durationMin).toEqual({ actual: 0, planned: 50, delta: -50 });
    expect(comparison.metrics.sessions.actual).toBe(0);
  });

  it("rejects an incompatible sport link and counts a repeated compatible link only once", () => {
    const comparison = comparePeriodMetrics([activity("gym", "Workout"), activity("run", "Run")], [
      plan("wrong", { linked_activity_id: "gym" }), plan("first", { linked_activity_id: "run" }),
      plan("second", { linked_activity_id: "run" }),
    ]);
    expect(comparison.metrics.sessions.actual).toBe(1);
    expect(comparison.metrics.durationMin.actual).toBe(48);
    expect(comparison.metrics.distanceKm.actual).toBe(5);
  });

  it("requires a present, sport-compatible activity even when the calendar reports completion", () => {
    const result = { completed_duration_s: 1200, completed_distance_m: 5000 };
    const comparison = comparePeriodMetrics([activity("present", "Run")], [
      plan("done", { ...result, done: true }),
      plan("logged", { ...result, actual_logged_at: "2026-11-03T09:00:00Z" }),
      plan("absent", { ...result, done: true, linked_activity_id: "absent" }),
      plan("unknown-sport", { ...result, done: true, linked_activity_id: "present", sport_type: undefined }),
    ]);
    expect(comparison.metrics.sessions.actual).toBe(0);
    expect(comparison.metrics.durationMin.actual).toBe(0);
    expect(comparison.metrics.distanceKm.actual).toBe(0);
  });

  it("keeps linked activity measurements unknown instead of using calendar results", () => {
    const comparison = comparePeriodMetrics([{ ...activity("run", "Run", null), distance_m: null, duration_s: 0 }], [
      plan("linked", { linked_activity_id: "run", completed_distance_m: 5000, completed_duration_s: 1200 }),
    ]);
    expect(comparison.metrics.sessions.actual).toBe(1);
    expect(comparison.metrics.durationMin.actual).toBe(0);
    expect(comparison.actualKnown).toEqual({ sessions: true, durationMin: true, distanceKm: false, tss: false });
  });
});

describe("daily load", () => {
  it("uses actual zero or missing instead of borrowing the plan's estimate", () => {
    const events = [plan("one")];
    expect(dayLoadValue({ events, activities: [activity("a", "Run", 0)] })).toEqual({ kind: "actual", value: 0 });
    expect(dayLoadValue({ events, activities: [activity("a", "Run"), activity("b", "Run", null)] })).toEqual({ kind: "actual", value: null });
    expect(dayLoadValue({ events, activities: [] })).toEqual({ kind: "planned", value: 45 });
    expect(dayLoadValue({ events: [], activities: [] })).toEqual({ kind: "empty", value: null });
  });
});
