import { describe, expect, it } from "vitest";
import { elapsedFraction, findRaceRecord } from "./race-record";

const half = { type: "fastest_21097m", label: "半马", sport: "Run", activityId: "half", date: "2026-01-01", value_formatted: "1:36:11", valueSeconds: 5771 };
const full = { ...half, type: "fastest_42195m", label: "全马", activityId: "full", value_formatted: "3:20:00", valueSeconds: 12000 };

describe("race goal records", () => {
  it("matches exact backend running record types for half and full marathon", () => {
    const records = [{ ...half, sport: "Ride" }, { ...full, type: "fastest_42195m_other" }, full, half];
    expect(findRaceRecord(21100, records)).toBe(half);
    expect(findRaceRecord(42200, records)).toBe(full);
    expect(findRaceRecord(42195, [half])).toBeNull();
    expect(findRaceRecord(21097, [{ ...half, sport: "Ride" }])).toBeNull();
  });

  it("uses actual goal dates rather than a fixed countdown horizon", () => {
    expect(elapsedFraction(10, "2026-06-01", "2026-06-21")).toBe(0.5);
    expect(elapsedFraction(25, "2026-06-01", "2026-06-21")).toBe(0);
    expect(elapsedFraction(0, "2026-06-01", "2026-06-21")).toBe(1);
    expect(elapsedFraction(2, null, "2026-06-21")).toBeNull();
    expect(elapsedFraction(2, "2026-06-21", "2026-06-21")).toBeNull();
  });
});
