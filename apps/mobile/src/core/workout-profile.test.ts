import { describe, expect, it } from "vitest";
import { buildWorkoutProfile } from "./workout-profile";
import type { CalendarEvent } from "./types";

function makeEvent(steps: NonNullable<NonNullable<CalendarEvent["prescription"]>["steps"]>): CalendarEvent {
  return {
    id: "e1",
    scheduled_date: "2026-12-29",
    title: "测试课表",
    prescription: { steps },
  };
}

describe("buildWorkoutProfile", () => {
  it("expands 3x10min intervals with 2min rest into 3 work peaks and 2 recovery valleys summing to 34min", () => {
    const profile = buildWorkoutProfile(
      makeEvent([
        { phase: "热身", label: "轻松跑热身", duration_min: 15, target_pace: "5'20\"" },
        { phase: "主课", label: "3×10分钟 阈值间歇（休 2分钟）", duration_min: 34, target_pace: "4'18\"" },
        { phase: "放松", label: "慢跑冷身", duration_min: 10, target_pace: "5'30\"" },
      ]),
    );
    const works = profile.filter((s) => s.kind === "work");
    const recs = profile.filter((s) => s.kind === "recovery");
    expect(works).toHaveLength(3);
    expect(recs).toHaveLength(2);
    expect(profile.reduce((a, s) => a + s.durationMin, 0)).toBeCloseTo(59, 1);
    expect(works[0]!.startMin).toBe(15);
    expect(works[1]!.startMin).toBe(27);
    expect(works[2]!.startMin).toBe(39);
    expect(profile[profile.length - 1]!.endMin).toBe(59);
  });

  it("handles x-separated interval notation", () => {
    const profile = buildWorkoutProfile(
      makeEvent([{ phase: "主课", label: "6x1000米 间歇", duration_min: 24 }]),
    );
    // No minute pattern in "6x1000米" so treated as a steady/work block without crashing.
    expect(profile.length).toBeGreaterThanOrEqual(1);
    expect(profile.reduce((a, s) => a + s.durationMin, 0)).toBe(24);
  });
});
