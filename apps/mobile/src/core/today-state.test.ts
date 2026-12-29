import { describe, expect, it } from "vitest";
import { resolveTodayState } from "./today-state";
import type { HomeSummary } from "./types";

const baseSummary: HomeSummary = {
  today: "2026-03-18",
  today_activities: [],
  today_events: [{ id: "e1", scheduled_date: "2026-03-18", title: "乳酸阈值跑" }],
  goals: [{ id: "g1", name: "上海半马", target_date: "2026-04-29", status: "active" }],
};

describe("resolveTodayState", () => {
  it("returns unsynced when summary is missing", () => {
    expect(resolveTodayState(null, new Date("2026-03-18T08:00:00")).mode).toBe("unsynced");
  });

  it("prioritizes race_day when goal target_date equals today", () => {
    const raceSummary: HomeSummary = {
      ...baseSummary,
      goals: [{ id: "g1", name: "上海半马", target_date: "2026-03-18", status: "active" }],
    };
    expect(resolveTodayState(raceSummary, new Date("2026-03-18T06:30:00")).mode).toBe("race_day");
  });

  it("returns post_workout when today already has an activity", () => {
    const doneSummary: HomeSummary = {
      ...baseSummary,
      today_activities: [{ id: "a1", start_time: "2026-03-18T07:00:00Z", rpe: null }],
    };
    const res = resolveTodayState(doneSummary, new Date("2026-03-18T09:00:00"));
    expect(res.mode).toBe("post_workout");
    expect(res.badgeLabel).toContain("体感");
  });

  it("distinguishes morning, pre_workout, evening, unplanned, and explicit rest_day", () => {
    expect(resolveTodayState(baseSummary, new Date("2026-03-18T08:00:00")).mode).toBe("morning");
    expect(resolveTodayState(baseSummary, new Date("2026-03-18T16:00:00")).mode).toBe("pre_workout");
    expect(resolveTodayState(baseSummary, new Date("2026-03-18T21:00:00")).mode).toBe("evening");
    expect(
      resolveTodayState({ ...baseSummary, today_events: [] }, new Date("2026-03-18T09:00:00")).mode,
    ).toBe("unplanned");
    expect(
      resolveTodayState(
        { ...baseSummary, today_events: [{ id: "r1", scheduled_date: "2026-03-18", title: "计划休息日", workout_type: "rest" }] },
        new Date("2026-03-18T09:00:00"),
      ).mode,
    ).toBe("rest_day");
  });
});
