import { describe, expect, it } from "vitest";
import { resolveHomeScenario, type ResolveHomeScenarioInput } from "./home-scenario";

function baseInput(overrides: Partial<ResolveHomeScenarioInput> = {}): ResolveHomeScenarioInput {
  return {
    today: "2026-12-21",
    hasData: true,
    lastActivityDay: "2026-12-20",
    lastWellnessDay: null,
    assessedScore: null,
    readiness: null,
    decision: null,
    corridors: [],
    latestPmc: { tsb: 2, acwr: 1.05 },
    recentLoad: null,
    todayEvent: null,
    completedToday: null,
    activePlan: null,
    pendingAdjustments: [],
    ...overrides,
  };
}

describe("resolveHomeScenario", () => {
  it("returns empty when user has no data", () => {
    const res = resolveHomeScenario(baseInput({ hasData: false }));
    expect(res.scenario).toBe("empty");
  });

  it("returns stale when latest activity and wellness are >= 7 days old", () => {
    const res = resolveHomeScenario(
      baseInput({ lastActivityDay: "2026-12-10", lastWellnessDay: "2026-12-11" }),
    );
    expect(res.scenario).toBe("stale");
    expect(res.staleDays).toBe(10);
  });

  it("returns activity_only for scenario 3 runners without recent wellness or plan", () => {
    const res = resolveHomeScenario(
      baseInput({ latestPmc: { tsb: -25, acwr: 1.42 } }),
    );
    expect(res.scenario).toBe("activity_only");
    expect(res.verdict.tone).toBe("warning");
  });

  it("returns readiness_only for scenario 4 self-coached runners with recent wellness", () => {
    const res = resolveHomeScenario(
      baseInput({
        lastWellnessDay: "2026-12-21",
        assessedScore: 82,
        readiness: {
          score: 82,
          level: "high",
          factors: [],
          recommendation: "ok",
          max_intensity: "high",
          readings: { hrv: null, resting_hr: null, sleep_secs: null },
        },
      }),
    );
    expect(res.scenario).toBe("readiness_only");
    expect(res.verdict.tone).toBe("success");
  });

  it("returns training_plan when user has an active plan session", () => {
    const res = resolveHomeScenario(
      baseInput({
        activePlan: {
          goal: null,
          phase: null,
          week_sessions: [
            {
              id: "1",
              date: "2026-12-21",
              name: "轻松跑",
              training_type: "easy",
              status: "planned",
            } as never,
          ],
          week_completion: { completed: 0, planned: 1 },
        } as never,
      }),
    );
    expect(res.scenario).toBe("training_plan");
  });
});
