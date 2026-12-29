import { describe, expect, it } from "vitest";
import {
  resolveAbilityAnchorSlots,
  resolveMeSpotlight,
  resolveTodayBentoLeft,
  resolveTodayBentoRight,
  resolveTodayStripSlots,
} from "./slot-resolvers";
import { resolveTodayState } from "./today-state";
import type { ActivitySummary, HomeSummary } from "./types";

const SAMPLE_ACT: ActivitySummary = {
  id: "a1",
  name: "晨间有氧跑",
  start_time: "2026-12-29T07:00:00Z",
  distance_m: 10_000,
  moving_time_s: 3000,
  average_speed: 3.333,
  tss: 58,
};

describe("isomorphic slot resolvers", () => {
  it("falls back Today 3-col strip from wearable (A) to PMC (B1) to cold-start runs (B2) to null (C)", () => {
    const withWearable: HomeSummary = {
      today: "2026-12-29",
      coach_context: { recovery_signals: { sleep_hours: 7.5, hrv: 65, resting_hr: 48 } },
    };
    const a = resolveTodayStripSlots(withWearable, [SAMPLE_ACT]);
    expect(a?.map((x) => x.label)).toEqual(["睡眠", "心率变异", "静息心率"]);
    expect(a?.[0]?.value).toBe("7小时30分");
    expect(a?.[0]?.tone).toBe("good");

    const noWearablePmc: HomeSummary = {
      today: "2026-12-29",
      pmc_14d: [
        { day: "2026-12-27", ctl: 50, atl: 52, tsb: -2, tss: 45 },
        { day: "2026-12-28", ctl: 51, atl: 54, tsb: -3, tss: 50 },
        { day: "2026-12-29", ctl: 52, atl: 55, tsb: -3, tss: 58 },
      ],
    };
    const b1 = resolveTodayStripSlots(noWearablePmc, [SAMPLE_ACT]);
    expect(b1?.map((x) => x.label)).toEqual(["近7天跑量", "近期负荷", "当前状态"]);
    expect(b1?.[0]?.tone).toBe("neutral");

    const coldStart: HomeSummary = { today: "2026-12-29", pmc_14d: [] };
    const b2 = resolveTodayStripSlots(coldStart, [SAMPLE_ACT]);
    expect(b2?.map((x) => x.label)).toEqual(["已记录跑量", "近7天训练", "平均配速"]);

    const empty: HomeSummary = { today: "2026-12-29", pmc_14d: [] };
    expect(resolveTodayStripSlots(empty, [])).toBeNull();
  });

  it("keeps Today Bento 2-col isomorphic across full and cold-start states", () => {
    const noGoal: HomeSummary = { today: "2026-12-29" };
    const leftB = resolveTodayBentoLeft(noGoal, [SAMPLE_ACT], "2026-12-29");
    expect(leftB.title).toBe("近7天跑量");
    expect(leftB.bars).toHaveLength(7);
    expect(leftB.heroValue).toBe("10.0");

    const rightB = resolveTodayBentoRight(noGoal, [SAMPLE_ACT]);
    expect(rightB.title).toBe("近期概览");
    expect(rightB.heroValue).toBe("1 次");
    expect(rightB.rows).toHaveLength(2);
  });

  it("distinguishes unplanned free-training days from explicit rest days", () => {
    const unplanned: HomeSummary = {
      today: "2026-12-29",
      today_events: [],
      coach_context: { recommendation: { action: "train", workout_type: "endurance" } },
    };
    expect(resolveTodayState(unplanned).mode).toBe("unplanned");

    const explicitRest: HomeSummary = {
      today: "2026-12-29",
      today_events: [{ id: "r1", scheduled_date: "2026-12-29", title: "计划休息日", workout_type: "rest" }],
    };
    expect(resolveTodayState(explicitRest).mode).toBe("rest_day");
  });

  it("falls back Ability 3-col anchor and Me Spotlight cleanly", () => {
    const noAbility: HomeSummary = { today: "2026-12-29" };
    const b = resolveAbilityAnchorSlots(noAbility, [SAMPLE_ACT]);
    expect(b?.map((x) => x.label)).toEqual(["近期均速", "最快单次配速", "有效跑步"]);
    expect(resolveAbilityAnchorSlots(noAbility, [])).toBeNull();

    const pbOnly: HomeSummary = {
      today: "2026-12-29",
      records: [{ distance_label: "半程马拉松", distance_m: 21097, best_time_s: 5040, achieved_at: "2026-10-18" }],
    };
    const sp = resolveMeSpotlight(pbOnly);
    expect(sp.mode).toBe("pb");
    expect(sp.stats).toHaveLength(3);
  });
});
