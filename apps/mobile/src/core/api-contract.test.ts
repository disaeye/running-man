import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  normalizeActivity,
  normalizeCalendarEvent,
  normalizeHomeSummary,
  normalizeLap,
} from "./api-normalize";
import { parseAgentSseText } from "./agent-sse";
import { computeSyncProgressPct, formatSyncSummaryLine, getSyncPhaseInfo, isSyncJobActive } from "./sync-progress";
import { parseRaceTimeToSeconds } from "./marathons";
import { formatActivityCardMeta, isStrengthSport } from "./sport";
import { decodePolyline } from "./polyline";

interface OpenApiSpec {
  paths: Record<
    string,
    Record<
      string,
      {
        parameters?: Array<{ name: string; in: string; required?: boolean }>;
        requestBody?: {
          content?: {
            "application/json"?: { schema?: { $ref?: string } };
          };
        };
      }
    >
  >;
  components: {
    schemas: Record<
      string,
      {
        required?: string[];
        properties?: Record<string, unknown>;
      }
    >;
  };
}

const OPENAPI_PATH = path.resolve(__dirname, "../../../../contracts/v1/openapi.json");
const spec = JSON.parse(fs.readFileSync(OPENAPI_PATH, "utf-8")) as OpenApiSpec;

describe("mobile API contract alignment against contracts/v1/openapi.json", () => {
  it("matches every mobile API route and HTTP method in OpenAPI", () => {
    const mobileEndpoints: Array<[string, string]> = [
      ["post", "/api/v1/auth/login"],
      ["get", "/api/v1/home/summary"],
      ["get", "/api/v1/calendar"],
      ["post", "/api/v1/calendar"],
      ["put", "/api/v1/calendar/{event_id}"],
      ["delete", "/api/v1/calendar/{event_id}"],
      ["get", "/api/v1/activities"],
      ["get", "/api/v1/activities/{activity_id}"],
      ["get", "/api/v1/activities/{activity_id}/analysis"],
      ["get", "/api/v1/activities/{activity_id}/laps"],
      ["patch", "/api/v1/activities/{activity_id}/rpe"],
      ["get", "/api/v1/pmc"],
      ["post", "/api/v1/goals"],
      ["delete", "/api/v1/goals/{goal_id}"],
      ["post", "/api/v1/plan/generate"],
      ["post", "/api/v1/plan/adjustments/detect"],
      ["post", "/api/v1/plan/adjustments/{adjustment_id}/accept"],
      ["post", "/api/v1/plan/adjustments/{adjustment_id}/keep"],
      ["post", "/api/v1/gear/shoes"],
      ["post", "/api/v1/gear/shoes/{shoe_id}/assign"],
      ["post", "/api/v1/integrations/{source}/sync"],
    ];

    for (const [method, route] of mobileEndpoints) {
      expect(spec.paths[route]?.[method], `Missing ${method.toUpperCase()} ${route}`).toBeDefined();
    }
  });

  it("ensures required query params (from/to) match calendar, activities, and pmc", () => {
    for (const route of ["/api/v1/calendar", "/api/v1/activities", "/api/v1/pmc"]) {
      const reqParams = (spec.paths[route]?.get?.parameters ?? [])
        .filter((p) => p.in === "query" && p.required)
        .map((p) => p.name);
      expect(reqParams).toEqual(["from", "to"]);
    }
  });

  it("ensures mobile write payloads satisfy OpenAPI required fields", () => {
    const goalSchema = spec.components.schemas.GoalCreate!;
    expect(goalSchema.required).toEqual(["type", "title"]);
    expect(goalSchema.properties).toHaveProperty("race_distance_m");

    const calCreate = spec.components.schemas.CalendarEventCreate!;
    expect(calCreate.required).toEqual(["event_id", "start_time", "category"]);

    const detectReq = spec.components.schemas.DetectionRequest!;
    expect(detectReq.required).toEqual(["event_id"]);

    const shoeCreate = spec.components.schemas.ShoeCreate!;
    expect(shoeCreate.required).toEqual(["name"]);
  });

  it("uses intervals_icu source key in DataManagementScreen", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../screens/DataManagementScreen.tsx"),
      "utf-8",
    );
    expect(src).toContain("/integrations/intervals_icu/sync");
    expect(src).not.toContain("/integrations/intervals/sync");
  });
});

describe("API response normalizers & SSE parser", () => {
  it("normalizes real OpenAPI HomeSummary, coach_context, prediction, records, active_plan, and adjustments", () => {
    const summary = normalizeHomeSummary({
      today: "2026-12-29",
      profile: { name: "陈远", hr_max: 192, lthr: 172, threshold_pace: 258 },
      grade: { configured: true, grade: "大众一级", age_graded_pct: 76.4 },
      lifetime: { total_distance_m: 3420000, activity_count: 318, total_duration_s: 900000 },
      ability: { vdot: 54.2, threshold_pace_s_per_km: 258 },
      latest_vo2max: { day: "2026-12-28", value: 56.4 },
      wellness_90d: [{ day: "2026-12-29", sleep_secs: 27000, hrv: 65, resting_hr: 48, weight: 64.5, source_readiness: 82 }],
      coach_context: {
        readiness: {
          score: 82,
          level: "high",
          recommendation: "状态饱满，可按原计划执行。",
          readings: { sleep_secs: 27000, hrv: 65, resting_hr: 48 },
        },
        recommendation: {
          action: "proceed",
          workout_type: "阈值跑",
          duration_min: 50,
          reason: "恢复充分，保持 4'20\" 配速。",
          pace_targets: ["4'20\""],
          risks: [],
        },
        recent_load: {
          current_ctl: 58.2,
          current_atl: 61.5,
          current_tsb: -3.3,
          acwr: 1.06,
          d7_tss: 412,
          d28_tss: 1620,
          d90_tss: 4850,
        },
        recovery_signals: {
          sleep_avg_7d: 7.5,
          hrv_trend_direction: "up",
          rhr_trend_direction: "stable",
        },
      },
      prediction: {
        basis: "近 90 天模型",
        confidence: "高",
        predictions: [{ label: "half_marathon", distance_m: 21097, time_s: 5040, pace_s_per_km: 239 }],
      },
      records: [{ activity_id: "a1", date: "2026-11-19", label: "marathon", value_formatted: "3:08:00", value_seconds: 11280 }],
      active_plan: {
        goal_title: "全马破三",
        current_phase: "提升期",
        phase_week_number: 3,
        phase_total_weeks: 5,
        week_actual_distance_m: 38400,
        week_planned_distance_m: 65000,
        week_actual_tss: 260,
        week_planned_tss: 410,
        week_sessions: [
          { title: "阈值跑", training_type: "threshold" },
          { title: "下肢力量", training_type: "strength" },
        ],
        phases: [{ name: "build", label: "提升期", is_current: true, start_date: "2026-12-14", end_date: "2027-01-17" }],
      },
      adjustments: {
        adjustments: [
          {
            adjustment_id: "adj-1",
            status: "pending",
            event_date: "2026-12-31",
            event_title: "阈值跑 14km",
            adjustment_pct: -12,
            trigger_summary: "建议改为有氧节奏跑",
          },
        ],
      },
      shoes: [{ id: "s1", name: "Alphafly 3", current_mileage_m: 248000, retired_at: null }],
      goals: [{ goal_id: "g1", title: "东京马拉松", race_distance_m: 42195, target_date: "2027-03-07" }],
      today_events: [{ event_id: "e1", name: "阈值跑", start_time: "2026-12-29T07:00:00Z", predicted_distance_m: 12000, predicted_tss: 80 }],
      today_activities: [{ activity_id: "a1", name: "间歇跑", sport: "Run", start_time: "2026-12-29T06:30:00Z", distance_m: 10000, duration_s: 2700, avg_hr: 162, avg_speed: 3.7 }],
    });

    expect(summary.profile?.max_hr).toBe(192);
    expect(summary.profile?.weight_kg).toBe(64.5);
    expect(summary.coach_context?.readiness?.label).toBe("状态饱满");
    expect(summary.coach_context?.readiness?.summary).toContain("按原计划");
    expect(summary.coach_context?.recommendation?.headline).toContain("按计划执行");
    expect(summary.coach_context?.recommendation?.rationale).toContain("4'20\"");
    expect(summary.coach_context?.recent_load?.ctl).toBe(58.2);
    expect(summary.coach_context?.recent_load?.weekly_distance_km).toBe(38.4);
    expect(summary.coach_context?.recent_load?.weekly_target_km).toBe(65);
    expect(summary.coach_context?.recovery_signals?.sleep_hours).toBe(7.5);
    expect(summary.coach_context?.recovery_signals?.hrv).toBe(65);
    expect(summary.prediction?.predictions?.[0]?.distance_label).toBe("半程马拉松");
    expect(summary.prediction?.predictions?.[0]?.predicted_time_s).toBe(5040);
    expect(summary.prediction?.predictions?.[0]?.pace_s_per_km).toBe(239);
    expect(summary.records?.[0]?.distance_label).toBe("全程马拉松");
    expect(summary.records?.[0]?.best_time_s).toBe(11280);
    expect(summary.active_plan?.target_runs).toBe(1);
    expect(summary.active_plan?.target_strength).toBe(1);
    expect(summary.adjustments?.items?.[0]?.id).toBe("adj-1");
    expect(summary.adjustments?.items?.[0]?.load_delta_pct).toBe(-12);

    expect(normalizeCalendarEvent({ event_id: "e2", name: "长距离", start_time: "2026-12-30T07:00:00Z" }).title).toBe("长距离");
    expect(normalizeActivity({ activity_id: "a2", duration_s: 3600, avg_hr: 150 }).moving_time_s).toBe(3600);
    expect(normalizeLap({ lap_index: 1, duration_s: 250, avg_hr: 168, avg_pace: 250 }).average_speed).toBeCloseTo(4.0);
  });

  it("parses real /api/v1/agent/chat SSE frames", () => {
    const sse = [
      'event: session\ndata: {"session_id":"sess_123"}',
      'event: text_delta\ndata: {"delta":"昨日恢复良好，"}',
      'event: text_delta\ndata: {"delta":"可以按计划执行。"}',
      'event: hitl_request\ndata: {"draft_id":"draft_9"}',
      'event: done\ndata: {"message_ids":["u1","a1"]}',
    ].join("\n\n");
    const parsed = parseAgentSseText(sse);
    expect(parsed.sessionId).toBe("sess_123");
    expect(parsed.reply).toBe("昨日恢复良好，可以按计划执行。");
    expect(parsed.draftId).toBe("draft_9");
  });
});

describe("Integration sync telemetry endpoints & progress logic", () => {
  it("verifies all sync progress/coverage/history endpoints exist in OpenAPI", () => {
    const telemetryEndpoints: Array<[string, string]> = [
      ["get", "/api/v1/integrations/{source}"],
      ["get", "/api/v1/integrations/{source}/coverage"],
      ["get", "/api/v1/integrations/{source}/jobs/current"],
      ["get", "/api/v1/integrations/{source}/jobs/{job_id}"],
      ["post", "/api/v1/integrations/{source}/jobs/{job_id}/cancel"],
      ["post", "/api/v1/integrations/{source}/jobs/{job_id}/retry"],
      ["get", "/api/v1/integrations/sync-runs"],
    ];
    for (const [method, endpoint] of telemetryEndpoints) {
      expect(spec.paths[endpoint]?.[method], `Missing ${method.toUpperCase()} ${endpoint}`).toBeDefined();
    }
  });

  it("computes real progress percentage and summary across sync phases", () => {
    const runningJob = {
      id: "j1",
      source: "intervals_icu",
      kind: "sync",
      trigger: "manual",
      phase: "activities",
      status: "running",
      created_at: "2026-12-29T08:00:00Z",
      windows_done: 2,
      windows_total: 4,
      activities_seen: 12,
      activities_upserted: 5,
      streams_inserted: 3,
      wellness_days: 7,
    };
    expect(isSyncJobActive(runningJob.status)).toBe(true);
    expect(computeSyncProgressPct(runningJob)).toBe(30);
    expect(getSyncPhaseInfo(runningJob.phase, runningJob.status).stageIndex).toBe(0);
    expect(formatSyncSummaryLine(runningJob)).toContain("发现 12 / 入库 5");

    const doneJob = { ...runningJob, phase: "done", status: "succeeded" };
    expect(isSyncJobActive(doneJob.status)).toBe(false);
    expect(computeSyncProgressPct(doneJob)).toBe(100);
    expect(getSyncPhaseInfo(doneJob.phase, doneJob.status).stageIndex).toBe(3);
  });
});

describe("Marathon catalog, passport, and strength session contracts", () => {
  it("verifies marathon, passport, race-results, and strength session endpoints exist in OpenAPI", () => {
    const endpoints: Array<[string, string]> = [
      ["get", "/api/v1/marathons"],
      ["post", "/api/v1/marathons/sync"],
      ["post", "/api/v1/marathons/{event_key}/refresh"],
      ["get", "/api/v1/passport"],
      ["get", "/api/v1/race-results"],
      ["post", "/api/v1/race-results"],
      ["delete", "/api/v1/race-results/{result_id}"],
      ["get", "/api/v1/strength/workouts/{activity_id}/session"],
    ];
    for (const [method, endpoint] of endpoints) {
      expect(spec.paths[endpoint]?.[method], `Missing ${method.toUpperCase()} ${endpoint}`).toBeDefined();
    }
  });

  it("parses race times and differentiates strength vs running activity cards", () => {
    expect(parseRaceTimeToSeconds("3:28:15")).toBe(3 * 3600 + 28 * 60 + 15);
    expect(parseRaceTimeToSeconds("42:30")).toBe(42 * 60 + 30);
    expect(parseRaceTimeToSeconds("invalid")).toBeNull();

    expect(isStrengthSport("WeightTraining")).toBe(true);
    expect(isStrengthSport("Run")).toBe(false);

    const strengthMeta = formatActivityCardMeta({
      id: "s1",
      sport_type: "WeightTraining",
      start_time: "2026-12-29T10:00:00Z",
      distance_m: 0,
      moving_time_s: 2700,
      average_heartrate: 118,
      tss: 42,
    });
    expect(strengthMeta).not.toContain("公里");
    expect(strengthMeta).toContain("118 次/分");
    expect(strengthMeta).toContain("负荷 42");
  });
});

describe("Strength logging, streams, race flag, profile/weight, and marathon course metadata contracts", () => {
  it("verifies all newly wired endpoints and MarathonEventItem course fields in OpenAPI", () => {
    const endpoints: Array<[string, string]> = [
      ["get", "/api/v1/strength/templates"],
      ["post", "/api/v1/strength/sessions"],
      ["get", "/api/v1/strength/analytics/kinetic-chains"],
      ["get", "/api/v1/activities/{activity_id}/streams"],
      ["patch", "/api/v1/activities/{activity_id}/race"],
      ["put", "/api/v1/athletes/me"],
      ["post", "/api/v1/weight"],
    ];
    for (const [method, endpoint] of endpoints) {
      expect(spec.paths[endpoint]?.[method], `Missing ${method.toUpperCase()} ${endpoint}`).toBeDefined();
    }

    const marathonProps = spec.components.schemas.MarathonEventItem?.properties ?? {};
    expect(marathonProps).toHaveProperty("elevation_m");
    expect(marathonProps).toHaveProperty("elevation_gain_m");
    expect(marathonProps).toHaveProperty("course_profile");
    expect(marathonProps).toHaveProperty("course_summary");
    expect(marathonProps).toHaveProperty("cutoff_hours");
  });

  it("decodes Google encoded polylines accurately", () => {
    const pts = decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(pts.length).toBe(3);
    expect(pts[0][0]).toBeCloseTo(38.5, 2);
    expect(pts[0][1]).toBeCloseTo(-120.2, 2);
  });
});
