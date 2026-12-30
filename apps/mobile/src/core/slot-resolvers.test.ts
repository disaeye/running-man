import { describe, expect, it } from "vitest";
import {
  resolveAbilityAnchorSlots,
  resolveMeSpotlight,
  resolveTodayBentoLeft,
  resolveTodayBentoRight,
  resolveTodayStripSlots,
} from "./slot-resolvers";
import { resolveTodayState } from "./today-state";
import { normalizeHomeSummary } from "./api-normalize";
import type { ActivitySummary, HomeSummary } from "./types";
import { dedupeThresholdHistory, mergeAbilityPoints } from "./ability-helpers";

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
    expect(b1?.map((x) => x.label)).toEqual(["近7天跑量", "近期负荷", "训练新鲜度"]);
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

  it("parses structured backend readiness.readings, preserves sleep stages, and never fakes today sleep with sleep_avg_7d", () => {
    const normalized = normalizeHomeSummary({
      today: "2026-12-29",
      profile: { name: "跑者", weight_kg: 74.0 },
      wellness_90d: [
        {
          day: "2026-12-28",
          sleep_secs: 25200,
          deep_sleep_s: 5400,
          rem_sleep_s: 4800,
          light_sleep_s: 15000,
          hrv_sdnn: 58,
          avg_sleeping_hr: 51,
          resting_hr: 53,
          weight: 71.2,
        },
        {
          day: "2026-12-29",
          sleep_secs: null,
          hrv: null,
          resting_hr: 52,
          steps: 4200,
        },
      ],
      coach_context: {
        readiness: {
          score: 78,
          level: "moderate",
          readings: {
            sleep_secs: { value: 25200, unit: "s", observed_on: "2026-12-28" },
            hrv: { value: 58, unit: "ms", observed_on: "2026-12-28" },
            resting_hr: { value: 52, unit: "bpm", observed_on: "2026-12-29" },
          },
        },
        recovery_signals: {
          sleep_avg_7d: 7.8,
        },
      },
    });

    // Latest wellness weight overrides stale profile weight for Me/Body consistency
    expect(normalized.profile?.weight_kg).toBe(71.2);
    // Sleep stages & hrv_sdnn preserved on wellness_90d
    expect(normalized.wellness_90d?.[0]?.deep_sleep_s).toBe(5400);
    expect(normalized.wellness_90d?.[0]?.hrv_sdnn).toBe(58);
    expect(normalized.wellness_90d?.[0]?.avg_sleeping_hr).toBe(51);
    // Uses actual 7.0h reading from 2026-12-28, NOT 7.8h sleep_avg_7d
    expect(normalized.coach_context?.recovery_signals?.sleep_hours).toBe(7);
    expect(normalized.coach_context?.recovery_signals?.sleep_observed_on).toBe("2026-12-28");

    const slots = resolveTodayStripSlots(normalized, []);
    expect(slots?.[0]).toMatchObject({ value: "7小时", label: "睡眠 · 昨日" });
    expect(slots?.[1]).toMatchObject({ value: "58", label: "心率变异 · 昨日" });
    expect(slots?.[2]).toMatchObject({ value: "52", label: "静息心率" });

    // When no recent sleep exists at all, never fake sleep with sleep_avg_7d
    const noSleep = normalizeHomeSummary({
      today: "2026-12-29",
      wellness_90d: [{ day: "2026-12-29", sleep_secs: null, resting_hr: 52 }],
      coach_context: {
        readiness: { score: 65, level: "moderate", readings: { resting_hr: { value: 52, unit: "bpm", observed_on: "2026-12-29" } } },
        recovery_signals: { sleep_avg_7d: 7.4 },
      },
    });
    expect(noSleep.coach_context?.recovery_signals?.sleep_hours).toBeNull();
    const slotsNoSleep = resolveTodayStripSlots(noSleep, []);
    expect(slotsNoSleep?.[0]).toMatchObject({ value: "--", label: "睡眠" });
  });

  it("excludes activities outside the rolling 7-day window from Today Bento Left count", () => {
    const oldAct: ActivitySummary = {
      ...SAMPLE_ACT,
      id: "old",
      start_time: "2026-12-22T07:00:00Z", // 7 days before Dec 29 (outside [Dec 23..Dec 29])
      distance_m: 15_000,
    };
    const left = resolveTodayBentoLeft({ today: "2026-12-29" }, [oldAct, SAMPLE_ACT], "2026-12-29");
    expect(left.heroValue).toBe("10.0");
    expect(left.badge?.text).toBe("1 次");
  });

  it("resolves VO2max from wellness_90d or VDOT fallback and merges ability trend points", () => {
    const fromWellness = normalizeHomeSummary({
      today: "2026-12-29",
      ability: { vdot: 52.0, threshold_pace_sec: 265 },
      wellness_90d: [
        { day: "2026-12-10", vo2max: 54.0 },
        { day: "2026-12-28", vo2max: 55.3 },
      ],
    });
    expect(fromWellness.ability?.vo2max).toBe(55.3);
    const slots = resolveAbilityAnchorSlots(fromWellness, []);
    expect(slots?.[2]).toMatchObject({ value: "55.3", label: "最大摄氧量" });

    const merged = mergeAbilityPoints([{ date: "2026-12-29", avgPace: 295 }], fromWellness);
    expect(merged.filter((p) => (p.vo2max ?? 0) > 0)).toHaveLength(2);

    const vdotOnly: HomeSummary = {
      today: "2026-12-29",
      ability: { vdot: 51.4, threshold_pace_sec: 270, vo2max: null },
    };
    const estSlots = resolveAbilityAnchorSlots(vdotOnly, []);
    expect(estSlots?.[2]).toMatchObject({ value: "51.4", label: "估算摄氧量" });
  });

  it("deduplicates unchanged threshold history rows to keep only latest plus actual changes", () => {
    const identical = [
      { effective_from: "2026-10-01", lthr: 170, hr_max: 192, threshold_pace: 260 },
      { effective_from: "2026-11-01", lthr: 170, hr_max: 192, threshold_pace: 260 },
      { effective_from: "2026-12-01", lthr: 170, hr_max: 192, threshold_pace: 260 },
    ];
    const single = dedupeThresholdHistory(identical);
    expect(single).toHaveLength(1);
    expect(single[0]?.effective_from).toBe("2026-12-01");

    const changed = [
      { effective_from: "2026-09-01", lthr: 168, hr_max: 190, threshold_pace: 270 },
      { effective_from: "2026-10-01", lthr: 168, hr_max: 190, threshold_pace: 270 },
      { effective_from: "2026-11-01", lthr: 172, hr_max: 192, threshold_pace: 258 },
      { effective_from: "2026-12-15", lthr: 172, hr_max: 192, threshold_pace: 258 },
    ];
    const res = dedupeThresholdHistory(changed);
    expect(res).toHaveLength(2);
    expect(res[0]?.effective_from).toBe("2026-12-15");
    expect(res[1]?.effective_from).toBe("2026-09-01");
  });
});
