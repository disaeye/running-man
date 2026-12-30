import { describe, expect, it } from "vitest";
import { addDaysIso, formatLocalIso, monthBoundsIso, startOfWeekIso } from "./format";

describe("timezone-safe ISO date helpers", () => {
  it("keeps dates invariant under positive UTC offsets (e.g. Asia/Shanghai UTC+8)", () => {
    expect(addDaysIso("2026-12-30", 0)).toBe("2026-12-30");
    expect(addDaysIso("2026-12-30", 1)).toBe("2026-12-31");
    expect(addDaysIso("2026-12-30", 2)).toBe("2027-01-01");
    expect(addDaysIso("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("computes Monday-start week boundaries consistently", () => {
    // 2026-12-30 is Wednesday -> Monday is 2026-12-28
    expect(startOfWeekIso("2026-12-30")).toBe("2026-12-28");
    // 2027-01-03 is Sunday -> Monday is 2026-12-28
    expect(startOfWeekIso("2027-01-03")).toBe("2026-12-28");
    // 2026-12-28 is Monday -> itself
    expect(startOfWeekIso("2026-12-28")).toBe("2026-12-28");
  });

  it("computes month start and end dates accurately including leap years", () => {
    expect(monthBoundsIso("2026-12-30")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthBoundsIso("2024-02-15")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(monthBoundsIso("2026-02-15")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });

  it("formats local Date objects without UTC day drift", () => {
    const localMidnight = new Date(2026, 11, 30, 0, 5, 0);
    expect(formatLocalIso(localMidnight)).toBe("2026-12-30");
  });
});
