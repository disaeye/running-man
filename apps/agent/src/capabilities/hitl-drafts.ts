import { createHash, randomUUID } from "node:crypto";
import type pg from "pg";
import { createPlanDraft } from "../store/plan-drafts.js";
import type { DraftRuleIssue, PlanDraftRecord, PlanDraftScope, UiCardSpec } from "../store/types.js";
import type { McpSessionHandle } from "./mcp-client.js";

export interface HitlRequestPayload {
  readonly call_id: string;
  readonly draft_id: string;
  readonly scope: string;
  readonly diff: Record<string, unknown>;
  readonly expires_at: string;
  readonly actions: ReadonlyArray<string>;
}

export interface CreateDraftRequest {
  readonly callId: string;
  readonly athleteId: string;
  readonly sessionId: string;
  readonly goalId: string;
  readonly scope: PlanDraftScope;
  readonly changes: ReadonlyArray<Record<string, unknown>>;
  readonly rationale: string;
  readonly userRequestedEventIds?: ReadonlyArray<string>;
}

export type CreateDraftOutcome =
  | {
      readonly created: true;
      readonly draft: PlanDraftRecord;
      readonly uiCard: UiCardSpec;
      readonly hitlRequest: HitlRequestPayload;
    }
  | {
      readonly created: false;
      readonly message: string;
      readonly validation?: Record<string, unknown>;
    };

function readStringArray(val: unknown): string[] {
  return Array.isArray(val) ? val.filter((x): x is string => typeof x === "string") : [];
}

function readIssueArray(val: unknown): DraftRuleIssue[] {
  return Array.isArray(val) ? (val as DraftRuleIssue[]) : [];
}

function freezeDraftPayload(input: {
  readonly athleteId: string;
  readonly draftId: string;
  readonly goalId: string;
  readonly scope: PlanDraftScope;
  readonly planVersion: number | null;
  readonly changes: unknown;
  readonly baseline: unknown;
  readonly userRequestedEventIds: ReadonlyArray<string>;
  readonly expiresAt: string;
}): { readonly payloadBytes: string; readonly payloadSha256: string } {
  const payloadBytes = JSON.stringify({
    user_id: input.athleteId,
    draft_id: input.draftId,
    goal_id: input.goalId,
    scope: input.scope,
    plan_version: input.planVersion,
    changes: input.changes,
    baseline: input.baseline,
    user_requested_event_ids: [...input.userRequestedEventIds],
    expires_at: input.expiresAt,
  });
  const payloadSha256 = createHash("sha256").update(payloadBytes, "utf-8").digest("hex");
  return { payloadBytes, payloadSha256 };
}

function buildHitlDiff(draft: PlanDraftRecord): Record<string, unknown> {
  return {
    summary: draft.diff_summary,
    warnings: draft.warnings_json,
    notes: draft.notes_json,
    payload_sha256: draft.payload_sha256,
    rationale: draft.rationale,
  };
}

function buildHitlUiSpec(draft: PlanDraftRecord, callId: string): { readonly uiCard: UiCardSpec; readonly hitlRequest: HitlRequestPayload } {
  const hitlRequest: HitlRequestPayload = {
    call_id: callId, draft_id: draft.id, scope: draft.scope, diff: buildHitlDiff(draft), expires_at: draft.expires_at, actions: ["confirm", "reject"],
  };
  const uiCard: UiCardSpec = {
    card_id: callId,
    kind: "hitl_draft",
    title: "课表调整草案（待确认）",
    summary: draft.diff_summary.join("；") || draft.rationale,
    hitlDraft: {
      draft_id: draft.id, scope: draft.scope, status: draft.status, payload_sha256: draft.payload_sha256,
      diff_summary: draft.diff_summary, warnings: draft.warnings_json, notes: draft.notes_json,
      expires_at: draft.expires_at, rationale: draft.rationale,
    },
  };
  return { uiCard, hitlRequest };
}

async function runProposalValidation(
  mcpSession: McpSessionHandle,
  req: CreateDraftRequest,
): Promise<{ readonly ok: true; readonly data: Record<string, unknown> } | { readonly ok: false; readonly outcome: CreateDraftOutcome }> {
  const validated = await mcpSession.callTool("validate_plan_proposal", {
    goal_id: req.goalId,
    changes: req.changes,
    ...(req.userRequestedEventIds ? { user_requested_event_ids: req.userRequestedEventIds } : {}),
  });
  if (validated.isError || !validated.structuredContent) {
    return { ok: false, outcome: { created: false, message: validated.text || "规则校验调用失败" } };
  }
  const data = validated.structuredContent;
  if (data["ok"] !== true) {
    return {
      ok: false,
      outcome: { created: false, message: "方案存在硬规则冲突或证据不足，请调整变更意图", validation: data },
    };
  }
  return { ok: true, data };
}

async function persistValidatedDraft(pool: pg.Pool, req: CreateDraftRequest, data: Record<string, unknown>): Promise<PlanDraftRecord> {
  const draftId = randomUUID();
  const expiresAt = new Date(Date.now() + (req.scope === "macro_cycle" ? 72 : 24) * 3600 * 1000).toISOString();
  const goalId = typeof data["goal_id"] === "string" ? data["goal_id"] : req.goalId;
  const planVersion = typeof data["plan_version"] === "number" ? data["plan_version"] : null;
  const { payloadBytes, payloadSha256 } = freezeDraftPayload({
    athleteId: req.athleteId, draftId, goalId, scope: req.scope, planVersion,
    changes: data["changes"] ?? [], baseline: data["baseline"] ?? [],
    userRequestedEventIds: req.userRequestedEventIds ?? [], expiresAt,
  });
  return createPlanDraft(pool, {
    id: draftId, athleteId: req.athleteId, sessionId: req.sessionId, goalId, scope: req.scope,
    payloadBytes, payloadSha256, diffSummary: readStringArray(data["diff_summary"]),
    warnings: readIssueArray(data["warnings"]), notes: readStringArray(data["notes"]),
    affectedEventIds: readStringArray(data["affected_event_ids"]), rationale: req.rationale, expiresAt,
  });
}

export async function createValidatedPlanDraft(
  pool: pg.Pool,
  mcpSession: McpSessionHandle,
  req: CreateDraftRequest,
): Promise<CreateDraftOutcome> {
  const check = await runProposalValidation(mcpSession, req);
  if (!check.ok) return check.outcome;
  const draft = await persistValidatedDraft(pool, req, check.data);
  const { uiCard, hitlRequest } = buildHitlUiSpec(draft, req.callId);
  return { created: true, draft, uiCard, hitlRequest };
}
