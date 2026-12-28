import { randomUUID } from "node:crypto";
import type { IncomingHttpHeaders, ServerResponse } from "node:http";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type pg from "pg";
import type { McpConnector, McpSessionHandle } from "../capabilities/mcp-client.js";
import type { LoadedSkill } from "../capabilities/skill-loader.js";
import { enqueuePostTurnJobs } from "../jobs/worker-runtime.js";
import { createPlanDraftLocalTool } from "../runtime/hitl-tool.js";
import { type ActiveRunRegistry, type AgentRunOutcome, runAgentTurn } from "../runtime/agent-runner.js";
import { assembleTurnContext } from "../runtime/context-assembler.js";
import type { ModelRouterCache, RoutedChatModel } from "../runtime/model-router.js";
import { recordGuardrailSpan, recordSkillLoadSpan, withRunSpan } from "../runtime/telemetry.js";
import type { ToolResultDetails } from "../runtime/tool-gateway.js";
import { commitAssistantTurnWithFence, markRunTerminalFallback, prepareUserMessageAndRun } from "../store/messages.js";
import type { PgJobQueue } from "../store/queue.js";
import { acquireSessionLease, getSessionMessages, releaseSessionLease, renewSessionLease } from "../store/sessions.js";
import { SessionLockError, type MessageRecord, type RunRecord, type RuntimeConfigRecord } from "../store/types.js";
import { createFastModelReviewer } from "./guardrail-reviewer.js";
import type { GuardrailEngine, GuardrailVerdict } from "./guardrails.js";
import { SseResponseWriter, streamReplaySse } from "./sse-adapter.js";
import {
  connectTurnMcpTools,
  loadTurnMemoryContext,
  prepareTurnKnowledge,
  resolveEffectiveBudget,
} from "./chat-turn-kb.js";

export interface ChatTurnDeps {
  readonly pool: pg.Pool;
  readonly routerCache: ModelRouterCache;
  readonly guardrails: GuardrailEngine;
  readonly activeRuns: ActiveRunRegistry;
  readonly mcpConnector: McpConnector | null;
  readonly skills: ReadonlyArray<LoadedSkill>;
  readonly jobQueue?: PgJobQueue;
  readonly lockLeaseMs: number;
  readonly sseRetryMs: number;
  readonly fakeModel: boolean;
}

export interface TurnExecutionCtx {
  readonly sessionId: string;
  readonly athleteId: string;
  readonly clientMessageId: string;
  readonly digest: string;
  readonly message: string;
  readonly headers: IncomingHttpHeaders;
  readonly requestId: string;
  readonly config: RuntimeConfigRecord;
  readonly route: RoutedChatModel;
}

interface TurnMeta {
  readonly lockOwner: string;
  readonly lockEpoch: number;
  readonly userMessage: MessageRecord;
  readonly assistantMessageId: string;
  readonly run: RunRecord;
  readonly startedAt: number;
}

export function headerValue(headers: IncomingHttpHeaders, key: string): string {
  const raw = headers[key.toLowerCase()];
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

function buildCallbacks(writer: SseResponseWriter, assistantMessageId: string): Parameters<typeof runAgentTurn>[0]["callbacks"] {
  return {
    onTextDelta: (delta) => { writer.send({ event: "text_delta", data: { message_id: assistantMessageId, delta } }); },
    onToolStatus: (status) => { writer.send({ event: "tool_status", data: status }); },
    onUiCard: (card) => { writer.send({ event: "ui_card", data: { call_id: card.card_id, card } }); },
    onHitlRequest: (req) => { writer.send({ event: "hitl_request", data: req }); },
  };
}

async function executeGuardrailShortCircuit(
  deps: ChatTurnDeps,
  writer: SseResponseWriter,
  ctx: TurnExecutionCtx,
  meta: TurnMeta,
  verdict: GuardrailVerdict,
): Promise<void> {
  const runStatus = verdict.mode === "conservative_degrade" ? "blocked" : "short_circuited";
  writer.send({ event: "text_delta", data: { message_id: meta.assistantMessageId, delta: verdict.notice } });
  const saved = await commitAssistantTurnWithFence(deps.pool, {
    sessionId: ctx.sessionId, athleteId: ctx.athleteId, lockOwner: meta.lockOwner, lockEpoch: meta.lockEpoch,
    userMessageId: meta.userMessage.id, assistantMessageId: meta.assistantMessageId, runId: meta.run.id,
    assistantText: verdict.notice, uiCards: [], status: runStatus, providerName: null, modelId: null,
    routeKind: verdict.mode, traceId: null, toolNames: [], inputTokens: 0, outputTokens: 0, toolCallsCount: 0,
    latencyMs: Date.now() - meta.startedAt, guardrailAction: verdict.mode, guardrailCategory: verdict.categoryKey,
  });
  writer.send({
    event: "done",
    data: { usage: { input: 0, output: 0, cache_read: 0, cost: 0 }, message_ids: [meta.userMessage.id, ...(saved ? [saved.id] : [])] },
  });
}

async function finalizeAndEmitOutcome(
  deps: ChatTurnDeps,
  writer: SseResponseWriter,
  ctx: TurnExecutionCtx,
  meta: TurnMeta,
  outcome: AgentRunOutcome,
  traceId: string | null,
): Promise<void> {
  const saved = await commitAssistantTurnWithFence(deps.pool, {
    sessionId: ctx.sessionId, athleteId: ctx.athleteId, lockOwner: meta.lockOwner, lockEpoch: meta.lockEpoch,
    userMessageId: meta.userMessage.id, assistantMessageId: meta.assistantMessageId, runId: meta.run.id,
    assistantText: outcome.assistantText, uiCards: outcome.uiCards, status: outcome.status,
    providerName: ctx.route.binding.provider_name, modelId: ctx.route.binding.model_id,
    routeKind: ctx.route.routeKind, traceId, toolNames: outcome.toolNames, inputTokens: outcome.inputTokens,
    outputTokens: outcome.outputTokens, cacheReadTokens: outcome.cacheReadTokens, costUsd: outcome.costUsd,
    toolCallsCount: outcome.toolCallsCount, latencyMs: Date.now() - meta.startedAt,
    skillName: outcome.activeSkillName, skillVersion: outcome.activeSkillVersion,
    guardrailAction: "allow", budgetJson: outcome.budgetJson, spentJson: outcome.spentJson,
    ...(outcome.errorCode ? { errorCode: outcome.errorCode } : {}),
    ...(outcome.errorMessage ? { errorSummary: outcome.errorMessage } : {}),
  });
  if (outcome.status === "completed") {
    void enqueuePostTurnJobs(deps.jobQueue, { sessionId: ctx.sessionId, athleteId: ctx.athleteId }).catch(() => undefined);
  }
  emitDoneAndErrors(writer, ctx, meta, outcome, saved?.id ?? null);
}

function emitDoneAndErrors(writer: SseResponseWriter, ctx: TurnExecutionCtx, meta: TurnMeta, outcome: AgentRunOutcome, savedId: string | null): void {
  if (outcome.status === "failed") {
    writer.send({ event: "error", data: { message_id: meta.userMessage.id, code: "TRANSIENT", message: outcome.errorMessage ?? "模型调用失败，请稍后重试", request_id: ctx.requestId } });
  } else if (outcome.status === "blocked") {
    if (outcome.assistantText) {
      writer.send({ event: "text_delta", data: { message_id: meta.assistantMessageId, delta: outcome.assistantText } });
    }
    writer.send({
      event: "error",
      data: { message_id: meta.userMessage.id, code: "BUDGET_EXCEEDED", message: outcome.errorMessage ?? "已达本轮预算上限，回答可能未完整", request_id: ctx.requestId },
    });
  }
  writer.send({
    event: "done",
    data: { usage: { input: outcome.inputTokens, output: outcome.outputTokens, cache_read: outcome.cacheReadTokens, cost: outcome.costUsd }, message_ids: [meta.userMessage.id, ...(savedId ? [savedId] : [])] },
  });
}

function runTurnWithTools(
  deps: ChatTurnDeps,
  writer: SseResponseWriter,
  ctx: TurnExecutionCtx,
  meta: TurnMeta,
  assembled: ReturnType<typeof assembleTurnContext>,
  mcp: { readonly tools: AgentTool<Record<string, unknown>, ToolResultDetails>[]; readonly mcpSession: McpSessionHandle | null },
): Promise<{ outcome: AgentRunOutcome; traceId: string | null }> {
  const fakeModel = deps.fakeModel && ctx.route.binding.provider_id === "faux";
  const kb = prepareTurnKnowledge({ pool: deps.pool, routerCache: deps.routerCache, fakeModel, sourcingRequired: assembled.sourcingRequired, userText: ctx.message });
  const hitlTool = createPlanDraftLocalTool({ pool: deps.pool, mcpSession: mcp.mcpSession, athleteId: ctx.athleteId, sessionId: ctx.sessionId });
  const spanCtx = { runId: meta.run.id, sessionId: ctx.sessionId, athleteId: ctx.athleteId, routeKind: ctx.route.routeKind, skillName: assembled.activeSkillName };
  return withRunSpan(spanCtx, async (traceId) => {
    const outcome = await runAgentTurn({
      sessionId: ctx.sessionId, route: ctx.route, systemPrompt: assembled.systemPrompt, historyMessages: assembled.historyMessages,
      userText: ctx.message, tools: mcp.tools, ...kb, hitlTool, skills: deps.skills, initialSkillName: assembled.activeSkillName,
      initialSkillVersion: assembled.activeSkillVersion, initialAllowedTools: assembled.allowedTools,
      resolveBudgetForSkill: (skill) => resolveEffectiveBudget(ctx.config, skill.name, skill.budget),
      budgetLimits: resolveEffectiveBudget(ctx.config, assembled.activeSkillName ?? "agent_base", assembled.budget),
      resolveRouteForSkill: (skillName) => deps.routerCache.resolveChatRoute(!skillName),
      fakeModel, callbacks: buildCallbacks(writer, meta.assistantMessageId),
    }, deps.activeRuns);
    return { outcome, traceId };
  });
}

async function invokeRunner(deps: ChatTurnDeps, writer: SseResponseWriter, ctx: TurnExecutionCtx, meta: TurnMeta): Promise<{ outcome: AgentRunOutcome; traceId: string | null }> {
  const [history, mem] = await Promise.all([
    getSessionMessages(deps.pool, ctx.sessionId, ctx.athleteId),
    loadTurnMemoryContext({ pool: deps.pool, routerCache: deps.routerCache, fakeModel: deps.fakeModel, sessionId: ctx.sessionId, athleteId: ctx.athleteId, userText: ctx.message }),
  ]);
  const assembled = assembleTurnContext({
    skills: deps.skills, history, currentMessageId: meta.userMessage.id, userText: ctx.message, runtimeConfig: ctx.config, ...mem,
  });
  if (assembled.activeSkillName && assembled.activeSkillVersion) {
    recordSkillLoadSpan({ sessionId: ctx.sessionId, skillName: assembled.activeSkillName, skillVersion: assembled.activeSkillVersion, source: "initial" });
  }
  const mcp = await connectTurnMcpTools(deps.mcpConnector, headerValue(ctx.headers, "x-agent-user-token"), headerValue(ctx.headers, "x-agent-mcp-token"));
  try {
    return await runTurnWithTools(deps, writer, ctx, meta, assembled, mcp);
  } finally {
    await mcp.close();
  }
}

async function persistTerminalError(deps: ChatTurnDeps, ctx: TurnExecutionCtx, meta: TurnMeta, error: unknown): Promise<{ code: "STALE" | "TRANSIENT"; message: string }> {
  const code = error instanceof SessionLockError ? "STALE" : "TRANSIENT";
  const message = error instanceof Error ? error.message : "会话执行失败";
  try {
    await commitAssistantTurnWithFence(deps.pool, {
      sessionId: ctx.sessionId, athleteId: ctx.athleteId, lockOwner: meta.lockOwner, lockEpoch: meta.lockEpoch,
      userMessageId: meta.userMessage.id, runId: meta.run.id, assistantText: "", uiCards: [],
      status: "failed", providerName: ctx.route.binding.provider_name, modelId: ctx.route.binding.model_id,
      routeKind: ctx.route.routeKind, traceId: null, toolNames: [], inputTokens: 0, outputTokens: 0,
      toolCallsCount: 0, latencyMs: Date.now() - meta.startedAt, errorCode: code, errorSummary: message,
    });
  } catch {
    await markRunTerminalFallback(deps.pool, {
      runId: meta.run.id, userMessageId: meta.userMessage.id, status: "failed",
      errorCode: code, errorSummary: message, latencyMs: Date.now() - meta.startedAt,
    }).catch(() => undefined);
  }
  return { code, message };
}

async function streamTurnInsideLease(deps: ChatTurnDeps, writer: SseResponseWriter, ctx: TurnExecutionCtx, meta: TurnMeta): Promise<void> {
  try {
    const reviewer = await createFastModelReviewer(deps.routerCache, deps.fakeModel);
    const verdict = await deps.guardrails.evaluate(ctx.message, { customTerms: ctx.config.custom_redline_terms, reviewer });
    recordGuardrailSpan({ sessionId: ctx.sessionId, athleteId: ctx.athleteId, mode: verdict.mode, categoryKey: verdict.categoryKey, reviewOutcome: verdict.reviewOutcome });
    if (verdict.mode !== "allow") {
      await executeGuardrailShortCircuit(deps, writer, ctx, meta, verdict);
      return;
    }
    const { outcome, traceId } = await invokeRunner(deps, writer, ctx, meta);
    await finalizeAndEmitOutcome(deps, writer, ctx, meta, outcome, traceId);
  } catch (error) {
    const { code, message } = await persistTerminalError(deps, ctx, meta, error);
    writer.send({ event: "error", data: { message_id: meta.userMessage.id, code, message, request_id: ctx.requestId } });
  }
}

export async function runLeasedChatTurn(deps: ChatTurnDeps, res: ServerResponse, ctx: TurnExecutionCtx): Promise<void> {
  const lockOwner = randomUUID();
  const lease = await acquireSessionLease(deps.pool, ctx.sessionId, ctx.athleteId, lockOwner, deps.lockLeaseMs);
  const startedAt = Date.now();
  const heartbeat = setInterval(() => {
    void renewSessionLease(deps.pool, ctx.sessionId, lease.lockEpoch, lockOwner, deps.lockLeaseMs).catch(() => { deps.activeRuns.abort(ctx.sessionId); });
  }, Math.max(1000, Math.floor(deps.lockLeaseMs / 3)));
  heartbeat.unref();
  try {
    const prep = await prepareUserMessageAndRun(deps.pool, {
      sessionId: ctx.sessionId, athleteId: ctx.athleteId, clientMessageId: ctx.clientMessageId, requestDigest: ctx.digest, contentText: ctx.message,
    });
    if (prep.kind === "replay") { streamReplaySse(res, deps.sseRetryMs, prep, ctx.requestId); return; }
    const writer = new SseResponseWriter(res, deps.sseRetryMs);
    writer.send({ event: "session", data: { session_id: ctx.sessionId, run_id: prep.run.id, message_id: prep.userMessage.id } });
    await streamTurnInsideLease(deps, writer, ctx, { lockOwner, lockEpoch: lease.lockEpoch, userMessage: prep.userMessage, assistantMessageId: randomUUID(), run: prep.run, startedAt });
    writer.end();
  } finally {
    clearInterval(heartbeat);
    await releaseSessionLease(deps.pool, ctx.sessionId, lease.lockEpoch, lockOwner).catch(() => undefined);
  }
}
