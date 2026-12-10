import { createHmac, randomUUID } from "node:crypto";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { runHorizonEvaluationSweep, type HorizonClient } from "../src/capabilities/horizon-evaluator.js";
import { runProactiveCoachJob } from "../src/capabilities/proactive-coach.js";
import { dispatchChatRoute } from "../src/gateway/chat.js";
import { GuardrailEngine } from "../src/gateway/guardrails.js";
import { handleInternalEvent } from "../src/gateway/internal-events.js";
import { evaluateProactivePacing, FACT_EVENT_TYPES } from "../src/gateway/pacing.js";
import { ActiveRunRegistry } from "../src/runtime/agent-runner.js";
import { ModelRouterCache } from "../src/runtime/model-router.js";
import { PgJobQueue } from "../src/store/queue.js";
import { createMockPgPool } from "./helpers/mock-pg.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

function signHmac(rawBody: Buffer, secret: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

function makeChatDeps(pool: ReturnType<typeof createMockPgPool>["pool"]) {
  return {
    pool,
    routerCache: new ModelRouterCache(pool, ""),
    guardrails: new GuardrailEngine(path.join(ROOT, "contracts/agent/v1/guardrails.yaml")),
    activeRuns: new ActiveRunRegistry(),
    mcpConnector: null,
    skills: [],
    lockLeaseMs: 60_000,
    sseRetryMs: 3000,
    fakeModel: true,
  };
}

test("evaluateProactivePacing enforces wrap-around quiet hours, caps, min gap, and low-value filter", () => {
  expect(evaluateProactivePacing({ agentEnabled: true, eventType: "notification_raised", severity: "warning", localHour: 23, deliveredToday: 0, lastDeliveredAt: null })).toEqual({ action: "drop", reason: "quiet_hours" });
  expect(evaluateProactivePacing({ agentEnabled: true, eventType: "notification_raised", severity: "warning", localHour: 6, deliveredToday: 0, lastDeliveredAt: null })).toEqual({ action: "drop", reason: "quiet_hours" });
  expect(evaluateProactivePacing({ agentEnabled: true, eventType: "notification_raised", severity: "warning", localHour: 9, deliveredToday: 0, lastDeliveredAt: null })).toEqual({ action: "enqueue" });
  expect(evaluateProactivePacing({ agentEnabled: true, eventType: "notification_raised", severity: "warning", localHour: 10, deliveredToday: 2, lastDeliveredAt: null })).toEqual({ action: "drop", reason: "daily_cap" });
  const nowMs = Date.parse("2026-12-10T10:00:00Z");
  expect(evaluateProactivePacing({ agentEnabled: true, eventType: "notification_raised", severity: "warning", localHour: 10, deliveredToday: 1, lastDeliveredAt: "2026-12-10T09:00:00Z", nowMs })).toEqual({ action: "drop", reason: "min_gap" });
  expect(evaluateProactivePacing({ agentEnabled: true, eventType: "notification_raised", severity: "warning", localHour: 10, deliveredToday: 1, lastDeliveredAt: "2026-12-10T06:00:00Z", nowMs })).toEqual({ action: "enqueue" });
  expect(evaluateProactivePacing({ agentEnabled: true, eventType: "unknown_noise", severity: "high", localHour: 10, deliveredToday: 0, lastDeliveredAt: null })).toEqual({ action: "drop", reason: "low_value" });
  expect(evaluateProactivePacing({ agentEnabled: true, eventType: "notification_raised", severity: "info", localHour: 10, deliveredToday: 0, lastDeliveredAt: null })).toEqual({ action: "drop", reason: "low_value" });
  expect([...FACT_EVENT_TYPES]).toEqual(expect.arrayContaining(["account_deleted", "plan_committed", "plan_manually_changed", "plan_adjustment_applied", "plan_adjustment_rejected"]));
});

test("runProactiveCoachJob delivers, suppresses in quiet hours, respects tombstone, and serves GET /v1/proactive", async () => {
  const { pool, state } = createMockPgPool();
  const athleteId = randomUUID();
  const delivered = await runProactiveCoachJob({ pool, generateCopy: () => Promise.resolve("昨日恢复提示：建议改为轻松跑。") }, { athleteId, eventId: "evt-deliv-1", eventType: "notification_raised", severity: "warning", summary: "HRV drop", localHour: 10 });
  expect(delivered.action).toBe("delivered");
  expect(state.proactiveDeliveries.get(`${athleteId}:evt-deliv-1`)?.status).toBe("delivered");
  expect(state.messages).toHaveLength(1);

  const suppressed = await runProactiveCoachJob({ pool }, { athleteId, eventId: "evt-quiet-1", eventType: "notification_raised", severity: "warning", summary: "Night alert", localHour: 23 });
  expect(suppressed).toEqual({ action: "suppressed", reason: "quiet_hours" });
  expect(state.proactiveDeliveries.get(`${athleteId}:evt-quiet-1`)?.suppression_reason).toBe("quiet_hours");

  const dummyRes = new ServerResponse(new IncomingMessage(new Socket()));
  const res = await dispatchChatRoute(makeChatDeps(pool), dummyRes, { method: "GET", path: "proactive", rawBody: Buffer.alloc(0), headers: {}, athleteId, operationId: randomUUID() });
  expect(res?.statusCode).toBe(200);
  const items = (res?.body as { items: Array<{ event_id: string }> }).items;
  expect(items.map((x) => x.event_id)).toEqual(["evt-deliv-1"]);

  state.deletedAccounts.add(athleteId);
  expect(await runProactiveCoachJob({ pool }, { athleteId, eventId: "evt-del-1", eventType: "notification_raised", severity: "warning", summary: "x", localHour: 10 })).toEqual({ action: "deleted" });
});

test("handleInternalEvent keeps fact events exempt from pacing, enqueues proactive alerts, and purges Phase 3 tables on account_deleted", async () => {
  const { pool, state } = createMockPgPool();
  const athleteId = randomUUID();
  const draftId = randomUUID();
  const queue = new PgJobQueue(pool);
  state.drafts.set(draftId, {
    id: draftId, athlete_id: athleteId, session_id: randomUUID(), goal_id: randomUUID(), scope: "daily_adjust", status: "pending",
    payload_bytes: "{}", payload_sha256: "b".repeat(64), diff_summary: ["adjust"], warnings_json: [], notes_json: [], affected_event_ids: ["ev-plan-1"],
    rationale: "r", resolution_id: null, commit_deadline: null, revision_id: null, resolution_reason: null, violations_json: [],
    expires_at: new Date(Date.now() + 3600_000).toISOString(), resolved_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });

  const factBody = Buffer.from(JSON.stringify({ event_id: "fact-1", subject_id: athleteId, event_type: "plan_manually_changed", payload: { event_ids: ["ev-plan-1"] } }));
  expect((await handleInternalEvent(pool, { eventsSecret: "sec" }, factBody, { eventId: "fact-1", signature: signHmac(factBody, "sec") }, { jobQueue: queue })).statusCode).toBe(200);
  expect(state.drafts.get(draftId)?.status).toBe("expired");
  expect([...state.memory.jobs.values()]).toHaveLength(0);

  const alertBody = Buffer.from(JSON.stringify({ event_id: "alert-1", subject_id: athleteId, event_type: "notification_raised", payload: { severity: "warning", summary: "疲劳过高" } }));
  expect((await handleInternalEvent(pool, { eventsSecret: "sec" }, alertBody, { eventId: "alert-1", signature: signHmac(alertBody, "sec") }, { jobQueue: queue })).statusCode).toBe(200);
  expect([...state.memory.jobs.values()].map((j) => j.job_name)).toEqual(["proactive-coach"]);

  state.proactiveDeliveries.set(`${athleteId}:p1`, { id: randomUUID(), athlete_id: athleteId, event_id: "p1", event_type: "notification_raised", status: "delivered", suppression_reason: null, channel: "in_app", session_id: null, message_id: null, summary_text: "hi", delivered_at: new Date().toISOString(), created_at: new Date().toISOString() });
  const delBody = Buffer.from(JSON.stringify({ event_id: "del-1", subject_id: athleteId, event_type: "account_deleted", payload: {} }));
  expect((await handleInternalEvent(pool, { eventsSecret: "sec" }, delBody, { eventId: "del-1", signature: signHmac(delBody, "sec") })).statusCode).toBe(200);
  expect(state.deletedAccounts.has(athleteId)).toBe(true);
  expect(state.proactiveDeliveries.size).toBe(0);
});

test("runHorizonEvaluationSweep records missed_session, sync_stale, and race_countdown idempotently and skips tombstones", async () => {
  const { pool, state } = createMockPgPool();
  const activeId = randomUUID();
  const deletedId = randomUUID();
  state.deletedAccounts.add(deletedId);
  const queue = new PgJobQueue(pool);
  const horizonClient: HorizonClient = {
    listActiveAthletes: () => Promise.resolve([activeId, deletedId]),
    fetchSignals: (id) => Promise.resolve(id === activeId ? {
      athlete_id: id, timezone: "Asia/Shanghai", local_day: "2026-12-10", local_hour: 10, data_freshness: "fresh",
      signals: [
        { kind: "missed_session", dedupe_key: "ms:2026-12-09", severity: "warning", summary: "昨日未完成" },
        { kind: "sync_stale", dedupe_key: "ss:2026-12-10", severity: "info", summary: "3天未同步" },
        { kind: "race_countdown", dedupe_key: "rc:7d", severity: "info", summary: "赛前7天" },
      ],
    } : null),
  };

  const first = await runHorizonEvaluationSweep({ pool, horizonClient, jobQueue: queue });
  expect(first).toEqual({ athletesChecked: 2, signalsRecorded: 3, skippedDeleted: 1 });
  expect([...state.memory.jobs.values()]).toHaveLength(3);

  const second = await runHorizonEvaluationSweep({ pool, horizonClient, jobQueue: queue });
  expect(second).toEqual({ athletesChecked: 2, signalsRecorded: 0, skippedDeleted: 1 });
  expect([...state.memory.jobs.values()]).toHaveLength(3);
});
