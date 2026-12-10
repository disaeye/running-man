import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type pg from "pg";
import { z } from "zod";
import { createValidatedPlanDraft } from "../capabilities/hitl-drafts.js";
import type { McpSessionHandle } from "../capabilities/mcp-client.js";
import type { ToolResultDetails } from "./tool-gateway.js";

const DraftIntentSchema = z.object({
  op: z.enum(["replace", "reschedule", "cancel", "add"]),
  event_id: z.string().min(1).optional(),
  day: z.string().min(8).optional(),
  start_time: z.string().min(10).optional(),
  training_type: z.enum(["easy", "recovery", "long", "tempo", "intervals"]).optional(),
  duration_min: z.number().int().positive().max(360).optional(),
  sport_type: z.string().min(1).optional(),
});

const CreatePlanDraftArgsSchema = z.object({
  goal_id: z.uuid(),
  scope: z.enum(["daily_adjust", "weekly_replan", "macro_cycle"]),
  changes: z.array(DraftIntentSchema).min(1).max(21),
  rationale: z.string().trim().min(1).max(800),
  user_requested_event_ids: z.array(z.string().min(1)).optional(),
});

const CREATE_PLAN_DRAFT_SCHEMA = {
  type: "object",
  properties: {
    goal_id: { type: "string", description: "Target goal UUID from get_active_plan" },
    scope: { type: "string", enum: ["daily_adjust", "weekly_replan", "macro_cycle"] },
    changes: {
      type: "array",
      items: { type: "object" },
      description: "Structured change intents (op, event_id/day/training_type/duration_min) without inventing paces or distances",
    },
    rationale: { type: "string", description: "Brief explanation shown to the athlete" },
    user_requested_event_ids: {
      type: "array",
      items: { type: "string" },
      description: "Event IDs explicitly requested by the user to overwrite",
    },
  },
  required: ["goal_id", "scope", "changes", "rationale"],
  additionalProperties: false,
} as const;

interface HitlToolDeps {
  readonly pool: pg.Pool;
  readonly mcpSession: McpSessionHandle | null;
  readonly athleteId: string;
  readonly sessionId: string;
}

async function executeCreatePlanDraft(
  deps: HitlToolDeps,
  callId: string,
  rawParams: unknown,
): Promise<AgentToolResult<ToolResultDetails>> {
  if (!deps.mcpSession) {
    return { content: [{ type: "text", text: "MCP 数据通道未连接，无法生成待确认课表草案。" }], details: {}, isError: true };
  }
  const parsed = CreatePlanDraftArgsSchema.safeParse(rawParams);
  if (!parsed.success) {
    return { content: [{ type: "text", text: parsed.error.issues[0]?.message ?? "草案参数无效" }], details: {}, isError: true };
  }
  const out = await createValidatedPlanDraft(deps.pool, deps.mcpSession, {
    callId, athleteId: deps.athleteId, sessionId: deps.sessionId,
    goalId: parsed.data.goal_id, scope: parsed.data.scope, changes: parsed.data.changes, rationale: parsed.data.rationale,
    ...(parsed.data.user_requested_event_ids ? { userRequestedEventIds: parsed.data.user_requested_event_ids } : {}),
  });
  if (!out.created) {
    return { content: [{ type: "text", text: out.validation ? JSON.stringify(out.validation) : out.message }], details: {} };
  }
  const summary = JSON.stringify({
    draft_id: out.draft.id, status: out.draft.status, diff_summary: out.draft.diff_summary,
    warnings: out.draft.warnings_json, notes: out.draft.notes_json, expires_at: out.draft.expires_at,
  });
  return { content: [{ type: "text", text: summary }], details: { uiCard: out.uiCard, hitlRequest: out.hitlRequest } };
}

export function createPlanDraftLocalTool(deps: HitlToolDeps): AgentTool<Record<string, unknown>, ToolResultDetails> {
  return {
    name: "create_plan_draft",
    label: "生成待确认课表草案",
    description: "通过数据服务确定性物化并校验课表调整意图，生成需运动员显式点击确认的待定草案，绝不直接写入线上课表。",
    parameters: CREATE_PLAN_DRAFT_SCHEMA,
    execute: (callId, rawParams) => executeCreatePlanDraft(deps, callId, rawParams),
  };
}
