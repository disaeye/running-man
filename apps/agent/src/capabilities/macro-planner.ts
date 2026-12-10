import type pg from "pg";
import { appendProactiveAssistantMessage } from "../store/proactive.js";
import { isAccountDeleted } from "../store/tombstone.js";
import { createValidatedPlanDraft, type CreateDraftOutcome } from "./hitl-drafts.js";
import type { McpSessionHandle } from "./mcp-client.js";

export interface MacroPlanJobInput {
  readonly athleteId: string;
  readonly goalId: string;
  readonly sessionId: string;
  readonly weeks?: number | undefined;
  readonly startDay?: string | undefined;
  readonly rationale?: string | undefined;
  readonly maxSeconds?: number | undefined;
  readonly maxCostUsd?: number | undefined;
  readonly estimatedCostUsd?: number | undefined;
}

export type MacroPlanOutcome =
  | { readonly status: "aborted_deleted" }
  | { readonly status: "blocked"; readonly reason: string }
  | { readonly status: "rejected"; readonly message: string }
  | { readonly status: "draft_created"; readonly draftId: string };

const MAX_MACRO_WEEKS = 12;
const MAX_CHANGES_PER_DRAFT = 21;
const DEFAULT_MAX_SECONDS = 120;
const DEFAULT_MAX_COST_USD = 0.30;

function addDaysIso(baseIso: string, deltaDays: number): string {
  const dt = new Date(`${baseIso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function buildMacroIntents(weeks: number, startDay: string): Array<Record<string, unknown>> {
  const cappedWeeks = Math.max(1, Math.min(weeks, MAX_MACRO_WEEKS));
  const changes: Array<Record<string, unknown>> = [];
  for (let w = 0; w < cappedWeeks && changes.length < MAX_CHANGES_PER_DRAFT; w += 1) {
    const tuesday = addDaysIso(startDay, w * 7 + 1);
    const sunday = addDaysIso(startDay, w * 7 + 6);
    changes.push({ op: "add", day: tuesday, training_type: "tempo", duration_min: 45 });
    if (changes.length < MAX_CHANGES_PER_DRAFT) {
      const longMin = Math.min(120, 75 + Math.floor(w / 2) * 10);
      changes.push({ op: "add", day: sunday, training_type: "long", duration_min: longMin });
    }
  }
  return changes;
}

async function emitBlockedNotice(pool: pg.Pool, input: MacroPlanJobInput, reason: string): Promise<MacroPlanOutcome> {
  if (!(await isAccountDeleted(pool, input.athleteId))) {
    await appendProactiveAssistantMessage(pool, {
      athleteId: input.athleteId,
      title: "长周期课表规划已中止",
      contentText: `长周期（macro_cycle）异步规划因资源限制中止（status=blocked）：${reason}`,
    }).catch(() => undefined);
  }
  return { status: "blocked", reason };
}

function checkMacroBudget(input: MacroPlanJobInput, startedAtMs: number): string | null {
  const maxSec = input.maxSeconds ?? DEFAULT_MAX_SECONDS;
  const maxCost = input.maxCostUsd ?? DEFAULT_MAX_COST_USD;
  if (maxSec <= 0 || Date.now() - startedAtMs > maxSec * 1000) {
    return `超出长周期排课时间预算上限（${maxSec}s）`;
  }
  if ((input.estimatedCostUsd ?? 0) > maxCost) {
    return `超出长周期排课费用预算上限（$${maxCost.toFixed(2)}）`;
  }
  return null;
}

async function executeDraftCreation(
  deps: { readonly pool: pg.Pool; readonly mcpSession: McpSessionHandle; readonly draftCreator?: (mcp: McpSessionHandle) => Promise<CreateDraftOutcome> },
  input: MacroPlanJobInput,
  startedAtMs: number,
): Promise<CreateDraftOutcome> {
  if (deps.draftCreator) return deps.draftCreator(deps.mcpSession);
  const startDay = input.startDay ?? new Date(startedAtMs + 86_400_000).toISOString().slice(0, 10);
  return createValidatedPlanDraft(deps.pool, deps.mcpSession, {
    callId: `macro-${input.goalId.slice(0, 8)}`,
    athleteId: input.athleteId,
    sessionId: input.sessionId,
    goalId: input.goalId,
    scope: "macro_cycle",
    changes: buildMacroIntents(input.weeks ?? MAX_MACRO_WEEKS, startDay),
    rationale: input.rationale ?? "多周周期规划异步生成草案，待运动员显式确认",
  });
}

export async function runMacroPlannerJob(
  deps: { readonly pool: pg.Pool; readonly mcpSession?: McpSessionHandle | null; readonly draftCreator?: (mcp: McpSessionHandle) => Promise<CreateDraftOutcome> },
  input: MacroPlanJobInput,
): Promise<MacroPlanOutcome> {
  const startedAtMs = Date.now();
  if (await isAccountDeleted(deps.pool, input.athleteId)) return { status: "aborted_deleted" };
  const budgetErr = checkMacroBudget(input, startedAtMs);
  if (budgetErr) return emitBlockedNotice(deps.pool, input, budgetErr);
  if (!deps.mcpSession) return emitBlockedNotice(deps.pool, input, "MCP 数据通道不可用，无法物化长周期课表");
  const outcome = await executeDraftCreation({ ...deps, mcpSession: deps.mcpSession }, input, startedAtMs);
  if (await isAccountDeleted(deps.pool, input.athleteId)) return { status: "aborted_deleted" };
  if (!outcome.created) return { status: "rejected", message: outcome.message };
  await appendProactiveAssistantMessage(deps.pool, {
    athleteId: input.athleteId,
    title: "长周期课表草案已就绪",
    contentText: `多周周期课表草案（ID: ${outcome.draft.id}）已完成确定性物化与规则校验，请打开草案卡片确认后应用。`,
  }).catch(() => undefined);
  return { status: "draft_created", draftId: outcome.draft.id };
}
