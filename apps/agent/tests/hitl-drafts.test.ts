import { createHash, createHmac, randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import { reconcileCommittingDraft } from "../src/capabilities/hitl-reconciler.js";
import type { McpSessionHandle } from "../src/capabilities/mcp-client.js";
import type { PlanCommitClient } from "../src/capabilities/plan-commit-client.js";
import { dispatchDraftRoute } from "../src/gateway/draft-routes.js";
import { handleInternalEvent } from "../src/gateway/internal-events.js";
import { createPlanDraftLocalTool } from "../src/runtime/hitl-tool.js";
import { PgJobQueue } from "../src/store/queue.js";
import { StoreConflictError } from "../src/store/types.js";
import { createMockPgPool, type InMemoryDbState } from "./helpers/mock-pg.js";

function makeValidatedMcp(goalId: string, eventId: string): { mcp: McpSessionHandle; calledTools: string[] } {
  const calledTools: string[] = [];
  const mcp: McpSessionHandle = {
    listTools: () => Promise.resolve([]),
    callTool: (name) => {
      calledTools.push(name);
      return Promise.resolve({
        text: JSON.stringify({ ok: true }),
        isError: false,
        structuredContent: {
          ok: true,
          goal_id: goalId,
          plan_version: 2,
          changes: [{ op: "cancel", event_id: eventId }],
          baseline: [{ event_id: eventId, revision_id: null, status: "planned", done: false, athlete_edited: false, start_time: "2026-12-12T06:00:00Z", content_digest: "d" }],
          affected_event_ids: [eventId],
          diff_summary: ["取消 2026-12-12 easy"],
          warnings: [{ code: "minor", severity: "warning", message: "建议注意恢复" }],
          notes: ["依据当前配速基线物化"],
        },
      });
    },
    close: () => Promise.resolve(),
  };
  return { mcp, calledTools };
}

async function seedPendingDraft(state: InMemoryDbState, pool: ReturnType<typeof createMockPgPool>["pool"], opts?: { athleteId?: string; eventId?: string }): Promise<{ athleteId: string; draftId: string; sha: string; eventId: string }> {
  const athleteId = opts?.athleteId ?? randomUUID();
  const goalId = randomUUID();
  const eventId = opts?.eventId ?? "evt-100";
  const { mcp } = makeValidatedMcp(goalId, eventId);
  const tool = createPlanDraftLocalTool({ pool, mcpSession: mcp, athleteId, sessionId: randomUUID() });
  const result = await tool.execute("call-1", { goal_id: goalId, scope: "daily_adjust", changes: [{ op: "cancel", event_id: eventId }], rationale: "疲劳降低强度" });
  const draft = [...state.drafts.values()][0]!;
  expect(result.details.uiCard?.kind).toBe("hitl_draft");
  expect(result.details.hitlRequest?.actions).toEqual(["confirm", "reject"]);
  return { athleteId, draftId: draft.id, sha: draft.payload_sha256, eventId };
}

function signedEventHeaders(rawBody: Buffer, eventId: string, secret: string): { eventId: string; signature: string } {
  return { eventId, signature: createHmac("sha256", secret).update(rawBody).digest("hex") };
}

function bodyObj(res: { readonly body: unknown } | null | undefined): Record<string, unknown> {
  return (res?.body ?? {}) as Record<string, unknown>;
}

test("createPlanDraftLocalTool materializes via MCP without mutating calendar and freezes SHA-256", async () => {
  const { pool, state } = createMockPgPool();
  const goalId = randomUUID();
  const athleteId = randomUUID();
  const { mcp, calledTools } = makeValidatedMcp(goalId, "evt-1");
  const tool = createPlanDraftLocalTool({ pool, mcpSession: mcp, athleteId, sessionId: randomUUID() });
  const res = await tool.execute("call-1", { goal_id: goalId, scope: "daily_adjust", changes: [{ op: "cancel", event_id: "evt-1" }], rationale: "调整放松" });
  expect(calledTools).toEqual(["validate_plan_proposal"]);
  expect(state.drafts.size).toBe(1);
  const draft = [...state.drafts.values()][0]!;
  expect(draft.status).toBe("pending");
  expect(draft.payload_sha256).toBe(createHash("sha256").update(draft.payload_bytes, "utf-8").digest("hex"));
  expect(res.details.uiCard?.hitlDraft?.draft_id).toBe(draft.id);
});

test("confirm validates operation_id/hash, applies receipt cleanly, and replays idempotently", async () => {
  const { pool, state } = createMockPgPool();
  const { athleteId, draftId, sha } = await seedPendingDraft(state, pool);
  const revId = randomUUID();
  const commitDraft = vi.fn<PlanCommitClient["commitDraft"]>().mockResolvedValue({ found: true, status: "applied", revision_id: revId });
  const planClient: PlanCommitClient = { commitDraft, fetchReceipt: vi.fn(), settleDeadline: vi.fn() };
  const resId = randomUUID();
  const headers = { "x-agent-user-token": "u-tok", "x-agent-commit-token": "c-tok" };
  const body = Buffer.from(JSON.stringify({ resolution_id: resId, payload_sha256: sha }));

  await expect(dispatchDraftRoute({ pool, planClient }, { method: "POST", path: `drafts/${draftId}/confirm`, rawBody: body, headers, athleteId, operationId: randomUUID() })).rejects.toBeInstanceOf(StoreConflictError);
  const ok = await dispatchDraftRoute({ pool, planClient }, { method: "POST", path: `drafts/${draftId}/confirm`, rawBody: body, headers, athleteId, operationId: resId });
  expect(ok?.statusCode).toBe(200);
  expect((bodyObj(ok)["draft"] as Record<string, unknown>)["status"]).toBe("applied");

  const replay = await dispatchDraftRoute({ pool, planClient }, { method: "POST", path: `drafts/${draftId}/confirm`, rawBody: body, headers, athleteId, operationId: resId });
  expect(replay?.statusCode).toBe(200);
  expect(bodyObj(replay)["idempotent"]).toBe(true);
  expect(commitDraft).toHaveBeenCalledTimes(1);
});

test("remote commit failure returns 202 committing and enqueues hitl-reconciler to converge or settle deadline", async () => {
  const { pool, state } = createMockPgPool();
  const { athleteId, draftId, sha } = await seedPendingDraft(state, pool);
  const queue = new PgJobQueue(pool);
  const planClient: PlanCommitClient = {
    commitDraft: vi.fn<PlanCommitClient["commitDraft"]>().mockRejectedValue(new Error("timeout")),
    fetchReceipt: vi.fn<PlanCommitClient["fetchReceipt"]>().mockResolvedValue({ found: false, status: "unknown" }),
    settleDeadline: vi.fn<PlanCommitClient["settleDeadline"]>().mockResolvedValue({ found: true, status: "not_applied", reason_code: "DEADLINE" }),
  };
  const resId = randomUUID();
  const res = await dispatchDraftRoute(
    { pool, planClient, jobQueue: queue },
    { method: "POST", path: `drafts/${draftId}/confirm`, rawBody: Buffer.from(JSON.stringify({ resolution_id: resId, payload_sha256: sha })), headers: { "x-agent-user-token": "u", "x-agent-commit-token": "c" }, athleteId, operationId: resId },
  );
  expect(res?.statusCode).toBe(202);
  expect([...state.memory.jobs.values()].some((j) => j.job_name === "hitl-reconciler")).toBe(true);

  const d = state.drafts.get(draftId)!;
  state.drafts.set(draftId, { ...d, commit_deadline: new Date(Date.now() - 5000).toISOString() });
  const settled = await reconcileCommittingDraft({ pool, planClient, jobQueue: queue }, { athleteId, draftId });
  expect(settled).toEqual({ action: "settled", status: "not_applied" });
  expect(state.drafts.get(draftId)?.status).toBe("expired");
  expect(state.drafts.get(draftId)?.resolution_reason).toBe("DEADLINE");
});

test("internal events invalidate pending drafts on calendar changes and enqueue reconciler on plan_committed", async () => {
  const { pool, state } = createMockPgPool();
  const { athleteId, draftId, eventId } = await seedPendingDraft(state, pool);
  const queue = new PgJobQueue(pool);
  const ev1 = randomUUID();
  const body1 = Buffer.from(JSON.stringify({ event_id: ev1, subject_id: athleteId, event_type: "plan_manually_changed", payload: { event_id: eventId } }));
  const r1 = await handleInternalEvent(pool, { eventsSecret: "sec" }, body1, signedEventHeaders(body1, ev1, "sec"), { jobQueue: queue });
  expect(r1.statusCode).toBe(200);
  expect(state.drafts.get(draftId)?.status).toBe("expired");

  const ev2 = randomUUID();
  const body2 = Buffer.from(JSON.stringify({ event_id: ev2, subject_id: athleteId, event_type: "plan_committed", payload: { draft_id: draftId } }));
  const r2 = await handleInternalEvent(pool, { eventsSecret: "sec" }, body2, signedEventHeaders(body2, ev2, "sec"), { jobQueue: queue });
  expect(r2.statusCode).toBe(200);
  expect([...state.memory.jobs.values()].some((j) => j.job_name === "hitl-reconciler" && j.payload_json["draft_id"] === draftId)).toBe(true);
});

test("reject endpoint transitions pending draft to rejected and is idempotent", async () => {
  const { pool, state } = createMockPgPool();
  const { athleteId, draftId } = await seedPendingDraft(state, pool);
  const first = await dispatchDraftRoute({ pool }, { method: "POST", path: `drafts/${draftId}/reject`, rawBody: Buffer.alloc(0), headers: {}, athleteId, operationId: randomUUID() });
  expect(first?.statusCode).toBe(200);
  expect((bodyObj(first)["draft"] as Record<string, unknown>)["status"]).toBe("rejected");
  const again = await dispatchDraftRoute({ pool }, { method: "POST", path: `drafts/${draftId}/reject`, rawBody: Buffer.alloc(0), headers: {}, athleteId, operationId: randomUUID() });
  expect(again?.statusCode).toBe(200);
  expect(bodyObj(again)["idempotent"]).toBe(true);
});
