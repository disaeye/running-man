import type { IncomingHttpHeaders } from "node:http";
import type pg from "pg";
import { z } from "zod";
import type { PlanCommitClient, RemoteResolutionReceipt } from "../capabilities/plan-commit-client.js";
import { getPlanDraft, rejectPlanDraft, resolvePlanDraft, transitionDraftToCommitting } from "../store/plan-drafts.js";
import type { PgJobQueue } from "../store/queue.js";
import { assertNotDeleted } from "../store/tombstone.js";
import { StoreConflictError, StoreNotFoundError, StoreValidationError, type PlanDraftRecord } from "../store/types.js";
import type { HttpJsonResponse } from "./admin.js";

const COMMIT_DEADLINE_WINDOW_MS = 90_000;

const ConfirmSchema = z.object({
  resolution_id: z.uuid(),
  payload_sha256: z.string().regex(/^[0-9a-f]{64}$/i, "payload_sha256 必须是 64 位十六进制哈希"),
});

export interface DraftRouteDeps {
  readonly pool: pg.Pool;
  readonly planClient?: PlanCommitClient;
  readonly jobQueue?: PgJobQueue;
}

function headerStr(headers: IncomingHttpHeaders, key: string): string {
  const val = headers[key.toLowerCase()];
  return Array.isArray(val) ? (val[0] ?? "") : (val ?? "");
}

function toPublicDraft(draft: PlanDraftRecord): Record<string, unknown> {
  return {
    draft_id: draft.id,
    session_id: draft.session_id,
    goal_id: draft.goal_id,
    scope: draft.scope,
    status: draft.status,
    payload_sha256: draft.payload_sha256,
    diff_summary: draft.diff_summary,
    warnings: draft.warnings_json,
    notes: draft.notes_json,
    affected_event_ids: draft.affected_event_ids,
    rationale: draft.rationale,
    resolution_id: draft.resolution_id,
    commit_deadline: draft.commit_deadline,
    revision_id: draft.revision_id,
    resolution_reason: draft.resolution_reason,
    violations: draft.violations_json,
    expires_at: draft.expires_at,
    resolved_at: draft.resolved_at,
    created_at: draft.created_at,
  };
}

function parseConfirmBody(rawBody: Buffer): z.infer<typeof ConfirmSchema> {
  let raw: unknown;
  try {
    raw = JSON.parse(rawBody.toString("utf-8"));
  } catch {
    throw new StoreValidationError("Malformed JSON body");
  }
  const parsed = ConfirmSchema.safeParse(raw);
  if (!parsed.success) throw new StoreValidationError(parsed.error.issues[0]?.message ?? "Invalid confirm payload");
  return parsed.data;
}

function resolveTokens(headers: IncomingHttpHeaders): { readonly userToken: string; readonly commitToken: string } {
  const userToken = headerStr(headers, "x-agent-user-token").trim();
  const commitToken = headerStr(headers, "x-agent-commit-token").trim();
  if (!userToken || !commitToken) throw new StoreValidationError("缺少受控提交授权凭据");
  return { userToken, commitToken };
}

async function applyRemoteReceipt(
  pool: pg.Pool,
  athleteId: string,
  draftId: string,
  resolutionId: string | null,
  receipt: RemoteResolutionReceipt,
): Promise<PlanDraftRecord | null> {
  const nextStatus = receipt.status === "applied" ? "applied" : "expired";
  return resolvePlanDraft(pool, {
    athleteId,
    draftId,
    resolutionId,
    nextStatus,
    revisionId: receipt.revision_id ?? null,
    reason: receipt.reason_code ?? receipt.message ?? null,
    ...(receipt.warnings ? { warnings: receipt.warnings } : {}),
    ...(receipt.violations ? { violations: receipt.violations } : {}),
  });
}

async function handleNonPendingConfirm(
  deps: DraftRouteDeps,
  current: PlanDraftRecord,
  input: z.infer<typeof ConfirmSchema>,
): Promise<HttpJsonResponse> {
  if (current.status === "applied" || current.status === "rejected" || current.status === "expired") {
    return { statusCode: 200, body: { draft: toPublicDraft(current), idempotent: true } };
  }
  if (current.resolution_id && current.resolution_id !== input.resolution_id) {
    throw new StoreConflictError("草案已由另一确认请求处理中");
  }
  if (deps.jobQueue) {
    await deps.jobQueue.enqueue("hitl-reconciler", { draft_id: current.id, athlete_id: current.athlete_id }, { athleteId: current.athlete_id }).catch(() => undefined);
  }
  return { statusCode: 202, body: { draft: toPublicDraft(current) } };
}

async function enqueueReconcilerDelay(deps: DraftRouteDeps, draft: PlanDraftRecord): Promise<void> {
  if (!deps.jobQueue) return;
  await deps.jobQueue.enqueue(
    "hitl-reconciler",
    { draft_id: draft.id, athlete_id: draft.athlete_id },
    { athleteId: draft.athlete_id, runAfter: new Date(Date.now() + 2000) },
  ).catch(() => undefined);
}

async function invokeCommitOrEnqueueReconcile(
  deps: DraftRouteDeps,
  draft: PlanDraftRecord,
  rawBody: Buffer,
  tokens: { readonly userToken: string; readonly commitToken: string },
): Promise<HttpJsonResponse> {
  if (!deps.planClient) throw new StoreConflictError("受控提交客户端未配置");
  try {
    const receipt = await deps.planClient.commitDraft({
      userToken: tokens.userToken,
      commitToken: tokens.commitToken,
      draftId: draft.id,
      resolutionId: draft.resolution_id ?? "",
      payloadSha256: draft.payload_sha256,
      payloadBytes: draft.payload_bytes,
      commitDeadline: draft.commit_deadline ?? new Date(Date.now() + COMMIT_DEADLINE_WINDOW_MS).toISOString(),
      confirmBodyBase64: rawBody.toString("base64"),
    });
    if (receipt.status === "applied" || receipt.status === "not_applied") {
      const resolved = await applyRemoteReceipt(deps.pool, draft.athlete_id, draft.id, draft.resolution_id, receipt);
      return { statusCode: 200, body: { draft: toPublicDraft(resolved ?? draft) } };
    }
  } catch {
    // Keep committing state and let hitl-reconciler resolve authoritatively.
  }
  await enqueueReconcilerDelay(deps, draft);
  return { statusCode: 202, body: { draft: toPublicDraft(draft) } };
}

async function handleConfirmDraft(
  deps: DraftRouteDeps,
  draftId: string,
  req: { readonly rawBody: Buffer; readonly headers: IncomingHttpHeaders; readonly athleteId: string; readonly operationId: string },
): Promise<HttpJsonResponse> {
  const input = parseConfirmBody(req.rawBody);
  if (req.operationId !== input.resolution_id) throw new StoreConflictError("operation_id does not match resolution_id");
  const tokens = resolveTokens(req.headers);
  const commitDeadline = new Date(Date.now() + COMMIT_DEADLINE_WINDOW_MS).toISOString();
  const claimed = await transitionDraftToCommitting(deps.pool, {
    athleteId: req.athleteId, draftId, payloadSha256: input.payload_sha256, resolutionId: input.resolution_id, commitDeadline,
  });
  if (!claimed) {
    const current = await getPlanDraft(deps.pool, req.athleteId, draftId);
    if (!current) throw new StoreNotFoundError(`Draft ${draftId} not found`);
    if (current.payload_sha256 !== input.payload_sha256) throw new StoreConflictError("草案哈希校验不匹配，请刷新页面后重试");
    if (current.status === "pending") throw new StoreConflictError("草案已过有效期，请重新生成");
    return handleNonPendingConfirm(deps, current, input);
  }
  return invokeCommitOrEnqueueReconcile(deps, claimed, req.rawBody, tokens);
}

async function handleRejectDraft(pool: pg.Pool, athleteId: string, draftId: string): Promise<HttpJsonResponse> {
  const rejected = await rejectPlanDraft(pool, athleteId, draftId);
  if (rejected) return { statusCode: 200, body: { draft: toPublicDraft(rejected) } };
  const current = await getPlanDraft(pool, athleteId, draftId);
  if (!current) throw new StoreNotFoundError(`Draft ${draftId} not found`);
  if (current.status === "rejected") return { statusCode: 200, body: { draft: toPublicDraft(current), idempotent: true } };
  throw new StoreConflictError(`草案当前状态为 ${current.status}，无法拒绝`);
}

async function handleGetDraft(pool: pg.Pool, athleteId: string, draftId: string): Promise<HttpJsonResponse> {
  const draft = await getPlanDraft(pool, athleteId, draftId);
  if (!draft) throw new StoreNotFoundError(`Draft ${draftId} not found`);
  return { statusCode: 200, body: { draft: toPublicDraft(draft) } };
}

async function dispatchDraftAction(
  deps: DraftRouteDeps,
  draftId: string,
  req: {
    readonly method: string;
    readonly action?: string;
    readonly rawBody: Buffer;
    readonly headers: IncomingHttpHeaders;
    readonly athleteId: string;
    readonly operationId: string;
  },
): Promise<HttpJsonResponse | null> {
  if (!req.action) return req.method === "GET" ? handleGetDraft(deps.pool, req.athleteId, draftId) : null;
  if (req.method !== "POST") return null;
  if (req.action === "confirm") return handleConfirmDraft(deps, draftId, req);
  if (req.action === "reject") return handleRejectDraft(deps.pool, req.athleteId, draftId);
  return null;
}

export async function dispatchDraftRoute(
  deps: DraftRouteDeps,
  req: {
    readonly method: string;
    readonly path: string;
    readonly rawBody: Buffer;
    readonly headers: IncomingHttpHeaders;
    readonly athleteId: string;
    readonly operationId: string;
  },
): Promise<HttpJsonResponse | null> {
  await assertNotDeleted(deps.pool, req.athleteId);
  const parts = req.path.split("/");
  const draftId = parts[1];
  if (parts[0] !== "drafts" || parts.length > 3 || !draftId || !/^[0-9a-f-]{36}$/i.test(draftId)) return null;
  return dispatchDraftAction(deps, draftId, { ...req, ...(parts[2] !== undefined ? { action: parts[2] } : {}) });
}
