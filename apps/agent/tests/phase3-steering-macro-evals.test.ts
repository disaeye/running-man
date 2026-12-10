import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { runEvalSamplerBatch } from "../src/capabilities/eval-sampler.js";
import { runMacroPlannerJob } from "../src/capabilities/macro-planner.js";
import { dispatchAdminOpsRoute } from "../src/gateway/admin-ops.js";
import { createWorkerProposalSessionFactory } from "../src/jobs/scheduler.js";
import { ActiveRunRegistry } from "../src/runtime/agent-runner.js";
import { SteeringBus } from "../src/runtime/steering-bus.js";
import { PgJobQueue } from "../src/store/queue.js";
import { StoreConflictError, type RunRecord } from "../src/store/types.js";
import { createMockPgPool } from "./helpers/mock-pg.js";

function seedRun(id: string, athleteId: string, overrides: Partial<RunRecord> = {}): RunRecord {
  return {
    id, session_id: randomUUID(), athlete_id: athleteId, trigger_type: "chat", client_message_id: randomUUID(),
    status: "completed", provider_name: "p", model_id: "m", route_kind: "chat_primary", trace_id: null,
    tool_names: ["get_athlete_snapshot"], input_tokens: 100, output_tokens: 80, cache_read_tokens: 0, cost_usd: 0.01,
    tool_calls_count: 1, latency_ms: 400, skill_name: "workout_analysis", guardrail_action: "allow", guardrail_category: null,
    error_code: null, error_summary: null, started_at: new Date().toISOString(), finished_at: new Date().toISOString(), ...overrides,
  };
}

test("SteeringBus broadcasts PG NOTIFY to peer node for steer/abort while ignoring self", async () => {
  const { pool, state } = createMockPgPool();
  const sessId = randomUUID();
  const runsA = new ActiveRunRegistry();
  const runsB = new ActiveRunRegistry();
  const steeredA: string[] = [];
  const steeredB: string[] = [];
  let aborted = 0;
  runsA.register(sessId, { abort: () => undefined, steer: (msg) => { steeredA.push(msg); } });
  runsB.register(sessId, { abort: () => { aborted += 1; }, steer: (msg) => { steeredB.push(msg); } });

  const nodeA = new SteeringBus(pool, runsA, "node-a");
  const nodeB = new SteeringBus(pool, runsB, "node-b");

  await nodeA.publish({ sessionId: sessId, action: "steer", message: "改为恢复跑" });
  expect(steeredA).toEqual(["改为恢复跑"]);
  const lastSteer = state.notifications.at(-1)?.payload ?? "";
  expect(nodeA.handleRemotePayload(lastSteer)).toBe(false);
  expect(steeredA).toEqual(["改为恢复跑"]);
  expect(nodeB.handleRemotePayload(lastSteer)).toBe(true);
  expect(steeredB).toEqual(["改为恢复跑"]);

  await nodeA.publish({ sessionId: sessId, action: "abort" });
  expect(nodeB.handleRemotePayload(state.notifications.at(-1)?.payload ?? "")).toBe(true);
  expect(aborted).toBe(1);
});

test("runMacroPlannerJob handles tombstones, budget blocks, and worker-signed validation drafts", async () => {
  const { pool, state } = createMockPgPool();
  const athleteId = randomUUID();
  const goalId = randomUUID();
  const sessionId = randomUUID();

  const blocked = await runMacroPlannerJob({ pool }, { athleteId, goalId, sessionId, maxSeconds: 0 });
  expect(blocked.status).toBe("blocked");
  expect(state.messages).toHaveLength(1);

  const costBlocked = await runMacroPlannerJob({ pool }, { athleteId, goalId, sessionId, estimatedCostUsd: 0.9, maxCostUsd: 0.3 });
  expect(costBlocked.status).toBe("blocked");

  const factory = createWorkerProposalSessionFactory({
    mcpUrl: "http://mcp.local:31007/mcp",
    workerSigning: { kid: "worker-1", seedBase64: Buffer.alloc(32, 7).toString("base64") },
    fetchFn: (_url, init) => Promise.resolve(new Response(JSON.stringify({
      ok: true, goal_id: goalId, plan_version: 2,
      changes: [{ op: "add", day: "2026-12-12", training_type: "tempo", duration_min: 45, event_id: "ev-m-1" }],
      baseline: {}, affected_event_ids: ["ev-m-1"], diff_summary: ["12月12日 节奏跑 45 分钟"], warnings: [], notes: [],
    }), { status: 200, headers: { "Content-Type": "application/json", "X-Seen-Auth": (init?.headers as Record<string, string>)["X-Agent-Service"] ?? "" } })),
  });
  const mcpSession = await factory(athleteId);
  const created = await runMacroPlannerJob({ pool, mcpSession }, { athleteId, goalId, sessionId, weeks: 1, startDay: "2026-12-11" });
  expect(created.status).toBe("draft_created");
  expect(state.drafts.size).toBe(1);

  state.deletedAccounts.add(athleteId);
  expect(await runMacroPlannerJob({ pool, mcpSession }, { athleteId, goalId, sessionId })).toEqual({ status: "aborted_deleted" });
});

test("runEvalSamplerBatch scores completed runs, flags golden candidates, and skips tombstones", async () => {
  const { pool, state } = createMockPgPool();
  const goodAthlete = randomUUID();
  const badAthlete = randomUUID();
  const deletedAthlete = randomUUID();
  state.deletedAccounts.add(deletedAthlete);

  const rGood = randomUUID();
  const rBad = randomUUID();
  const rDeleted = randomUUID();
  state.runs.set(rGood, seedRun(rGood, goodAthlete));
  state.runs.set(rBad, seedRun(rBad, badAthlete, { tool_calls_count: 0, tool_names: [], skill_name: "sports_science_qa" }));
  state.runs.set(rDeleted, seedRun(rDeleted, deletedAthlete));

  const batch = await runEvalSamplerBatch({ pool });
  expect(batch.sampled).toBe(2);
  expect(batch.goldenCandidates).toBe(1);
  expect(batch.records[0]?.dimensions_json["screening_mode"]).toBe("deterministic_rules");
  expect(state.evals.size).toBe(2);
  const second = await runEvalSamplerBatch({ pool });
  expect(second.sampled).toBe(0);
});

test("dispatchAdminOpsRoute & PgJobQueue.enqueueIfNotPending handle trigger, retry, replay, and eval review", async () => {
  const { pool, state } = createMockPgPool();
  const athleteId = randomUUID();
  const queue = new PgJobQueue(pool);

  expect(await queue.enqueueIfNotPending("horizon-evaluator", {})).toMatchObject({ queued: true, status: "queued", alreadyPending: false });
  expect(await queue.enqueueIfNotPending("horizon-evaluator", {})).toEqual({ queued: false, status: "already_pending", jobId: null, alreadyPending: true });
  expect(await queue.enqueue("proactive-coach", {}, { athleteId, dedupeKey: "event:e-dedupe" })).toMatchObject({ queued: true, status: "queued" });
  expect(await queue.enqueue("proactive-coach", {}, { athleteId, dedupeKey: "event:e-dedupe" })).toEqual({ queued: false, status: "already_pending", jobId: null, alreadyPending: true });

  const hitlEnq = await queue.enqueue("hitl-reconciler", { draft_id: randomUUID(), athlete_id: athleteId }, { athleteId, dedupeKey: "event:ev-hitl-term" });
  expect(hitlEnq.queued).toBe(true);
  const hitlRow = state.memory.jobs.get(hitlEnq.jobId ?? "")!;
  state.memory.jobs.set(hitlRow.id, { ...hitlRow, status: "failed", attempts: 3, last_error: "network" });
  expect(await queue.enqueue("hitl-reconciler", { draft_id: randomUUID(), athlete_id: athleteId }, { athleteId, dedupeKey: "event:ev-hitl-term" })).toEqual({ queued: false, status: "already_pending", jobId: null, alreadyPending: true });
  expect(await queue.retryJob(hitlRow.id)).toBe(true);
  expect(state.memory.jobs.get(hitlRow.id)?.status).toBe("queued");
  expect(state.memory.jobs.get(hitlRow.id)?.attempts).toBe(0);

  const dupSingletonId = randomUUID();
  state.memory.jobs.set(dupSingletonId, { id: dupSingletonId, job_name: "horizon-evaluator", athlete_id: null, payload_json: {}, status: "failed", attempts: 1, max_attempts: 3, run_after: new Date().toISOString(), locked_at: null, locked_by: null, last_error: "old", dedupe_key: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  await expect(queue.retryJob(dupSingletonId)).rejects.toThrow(StoreConflictError);

  const triggered = await dispatchAdminOpsRoute({ pool, jobQueue: queue }, "POST", ["admin", "jobs", "trigger"], new URLSearchParams(), Buffer.from(JSON.stringify({ job_name: "eval-sampler", payload: {} })));
  expect(triggered?.statusCode).toBe(202);

  const failedJobId = randomUUID();
  state.memory.jobs.set(failedJobId, { id: failedJobId, job_name: "proactive-coach", athlete_id: athleteId, payload_json: {}, status: "failed", attempts: 3, max_attempts: 3, run_after: new Date().toISOString(), locked_at: null, locked_by: null, last_error: "boom", created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  expect((await dispatchAdminOpsRoute({ pool, jobQueue: queue }, "POST", ["admin", "jobs", failedJobId, "retry"], new URLSearchParams(), Buffer.alloc(0)))?.statusCode).toBe(200);
  expect(state.memory.jobs.get(failedJobId)?.status).toBe("queued");

  state.events.set("evt-fail-1", { event_id: "evt-fail-1", event_type: "notification_raised", subject_id: athleteId, payload_json: { severity: "warning", summary: "s" }, status: "failed", received_at: new Date().toISOString(), processed_at: null, error_summary: "err" });
  expect((await dispatchAdminOpsRoute({ pool, jobQueue: queue }, "POST", ["admin", "events", "evt-fail-1", "replay"], new URLSearchParams(), Buffer.alloc(0)))?.statusCode).toBe(200);

  const evalId = randomUUID();
  state.evals.set(evalId, { id: evalId, run_id: randomUUID(), athlete_id: athleteId, skill_name: "chat", overall_score: 0.6, numeric_faithful: false, guardrail_compliant: true, citation_supported: true, dimensions_json: {}, review_status: "golden_candidate", reviewer_note: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  expect((await dispatchAdminOpsRoute({ pool }, "GET", ["admin", "evals"], new URLSearchParams("status=golden_candidate"), Buffer.alloc(0)))?.statusCode).toBe(200);
  const patched = await dispatchAdminOpsRoute({ pool }, "PATCH", ["admin", "evals", evalId], new URLSearchParams(), Buffer.from(JSON.stringify({ review_status: "reviewed", reviewer_note: "已加黄金集" })));
  expect(patched?.statusCode).toBe(200);
  expect(state.evals.get(evalId)?.review_status).toBe("reviewed");
});
