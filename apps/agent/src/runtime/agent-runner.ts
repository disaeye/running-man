import { Agent, type AgentEvent, type AgentOptions, type AgentTool } from "@earendil-works/pi-agent-core";
import type { Api, AssistantMessage, Model } from "@earendil-works/pi-ai";
import { convertAgentMessagesToLlm } from "./context-assembler.js";
import { createFauxRuntime } from "./faux-runtime.js";
import { createProtocolStreamFn, type RoutedChatModel } from "./model-router.js";
import { ALWAYS_ON_TOOL_NAMES, RunBudgetTracker } from "./run-budget.js";
import type { ActiveRunRegistry, AgentRunCallbacks, AgentRunOutcome, AgentRunRequest } from "./run-types.js";
import { createLoadSkillTool } from "./skill-tool.js";
import { recordLlmGenerationSpan } from "./telemetry.js";
import { getToolDisplayLabel, inspectToolCallPolicy, type ToolResultDetails } from "./tool-gateway.js";
import type { UiCardSpec } from "../store/types.js";

export { ActiveRunRegistry } from "./run-types.js";
export type { AgentRunCallbacks, AgentRunOutcome, AgentRunRequest, ToolStatusPayload } from "./run-types.js";

interface RunAccumulator {
  assistantText: string;
  readonly uiCards: UiCardSpec[];
  pendingSourcesCard: UiCardSpec | null;
  bufferingForGrounding: boolean;
  activeSkillName: string | null;
  activeSkillVersion: number | null;
  activeTools: AgentTool<Record<string, unknown>>[];
  toolsDirty: boolean;
  thinkingLevel: "off" | "low";
  budgetBlockedReason: string | null;
  stopReason: AssistantMessage["stopReason"] | undefined;
  errorMessage: string | undefined;
}

function pushToolCard(toolName: string, card: UiCardSpec, acc: RunAccumulator, callbacks: AgentRunCallbacks): void {
  if (toolName === "search_sports_kb" && acc.bufferingForGrounding) {
    acc.pendingSourcesCard = card;
    return;
  }
  acc.uiCards.push(card);
  callbacks.onUiCard(card);
}

function extractToolDetails(result: unknown): ToolResultDetails | undefined {
  if (typeof result !== "object" || result === null || !("details" in result)) return undefined;
  return (result as { details?: ToolResultDetails }).details;
}

function recordToolEnd(event: Extract<AgentEvent, { type: "tool_execution_end" }>, acc: RunAccumulator, callbacks: AgentRunCallbacks): void {
  const details = extractToolDetails(event.result);
  if (details?.uiCard) pushToolCard(event.toolName, details.uiCard, acc, callbacks);
  if (details?.hitlRequest) callbacks.onHitlRequest?.(details.hitlRequest);
  callbacks.onToolStatus({
    call_id: event.toolCallId, label: getToolDisplayLabel(event.toolName),
    status: event.isError ? "error" : "done", duration_ms: Math.max(0, Math.round(event.durationMs ?? 0)),
  });
}

function recordCompletedMessage(msg: AssistantMessage, req: AgentRunRequest, acc: RunAccumulator, budget: RunBudgetTracker): void {
  acc.stopReason = msg.stopReason;
  acc.errorMessage = msg.errorMessage;
  const costUsd = budget.recordAssistantUsage(
    { input: msg.usage.input, output: msg.usage.output, cacheRead: msg.usage.cacheRead, costTotal: msg.usage.cost.total },
    { protocol: req.route.binding.protocol, modelId: msg.model || req.route.binding.model_id, input_cost_per_mtok: req.route.binding.input_cost_per_mtok, output_cost_per_mtok: req.route.binding.output_cost_per_mtok, cache_read_cost_per_mtok: req.route.binding.cache_read_cost_per_mtok },
  );
  recordLlmGenerationSpan({
    sessionId: req.sessionId, modelId: msg.model || req.route.binding.model_id, thinkingLevel: acc.thinkingLevel,
    inputTokens: msg.usage.input, outputTokens: msg.usage.output, cacheReadTokens: msg.usage.cacheRead, costUsd,
  });
}

function recordToolStart(event: Extract<AgentEvent, { type: "tool_execution_start" }>, req: AgentRunRequest, acc: RunAccumulator): void {
  if (event.toolName === "search_sports_kb" && req.requireCitationGrounding && req.verifyCitationGrounding) acc.bufferingForGrounding = true;
  req.callbacks.onToolStatus({ call_id: event.toolCallId, label: getToolDisplayLabel(event.toolName), status: "running" });
}

function handleAgentEvent(event: AgentEvent, req: AgentRunRequest, acc: RunAccumulator, budget: RunBudgetTracker): void {
  if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
    acc.assistantText += event.assistantMessageEvent.delta;
    if (!acc.bufferingForGrounding) req.callbacks.onTextDelta(event.assistantMessageEvent.delta);
  } else if (event.type === "tool_execution_start") {
    recordToolStart(event, req, acc);
  } else if (event.type === "tool_execution_end") {
    recordToolEnd(event, acc, req.callbacks);
  } else if (event.type === "message_end" && event.message.role === "assistant") {
    recordCompletedMessage(event.message, req, acc, budget);
  }
}

function filterInitialTools(req: AgentRunRequest): AgentTool<Record<string, unknown>, ToolResultDetails>[] {
  if (req.initialAllowedTools === undefined) return req.tools;
  const allowed = new Set(req.initialAllowedTools);
  return req.tools.filter((t) => allowed.has(t.name));
}

function buildSkillTools(
  req: AgentRunRequest,
  baseMcpTools: AgentTool<Record<string, unknown>, ToolResultDetails>[],
  acc: RunAccumulator,
  budget: RunBudgetTracker,
  agentHolder: { current: Agent | null },
): AgentTool<Record<string, unknown>>[] {
  if (!req.skills || req.skills.length === 0) return [];
  return [createLoadSkillTool({
    sessionId: req.sessionId,
    skills: req.skills,
    baseMcpTools,
    ...(req.hitlTool ? { hitlTool: req.hitlTool } : {}),
    getAgent: () => {
      if (!agentHolder.current) throw new Error("Agent not initialized");
      return agentHolder.current;
    },
    onActivate: (skill, narrowedTools) => {
      acc.activeSkillName = skill.name;
      acc.activeSkillVersion = skill.version;
      if (skill.sourcingRequired && req.verifyCitationGrounding) acc.bufferingForGrounding = true;
      acc.activeTools = narrowedTools;
      acc.toolsDirty = true;
      budget.setAllowedTools(skill.allowedTools);
      budget.updateFromSkill(req.resolveBudgetForSkill ? req.resolveBudgetForSkill(skill) : skill.budget);
    },
  }) as AgentTool<Record<string, unknown>>];
}

function buildPrepareNextTurnHook(acc: RunAccumulator): NonNullable<AgentOptions["prepareNextTurnWithContext"]> {
  return (turnCtx) => {
    if (!acc.toolsDirty) return undefined;
    acc.toolsDirty = false;
    return { context: { ...turnCtx.context, tools: acc.activeTools } };
  };
}

function takeDirtyContext(
  acc: RunAccumulator,
  ctx: Parameters<NonNullable<AgentOptions["prepareRequest"]>>[0],
): { context?: typeof ctx.context } {
  if (!acc.toolsDirty) return {};
  acc.toolsDirty = false;
  return { context: { ...ctx.context, tools: acc.activeTools } };
}

function buildPrepareRequestHook(req: AgentRunRequest, acc: RunAccumulator, routedRef: { current: RoutedChatModel }): NonNullable<AgentOptions["prepareRequest"]> {
  return async (ctx) => {
    const contextUpdate = takeDirtyContext(acc, ctx);
    const next = !req.fakeModel && req.resolveRouteForSkill ? await req.resolveRouteForSkill(acc.activeSkillName) : null;
    if (!next) {
      return contextUpdate.context ? contextUpdate : undefined;
    }
    routedRef.current = next;
    const level = next.model.reasoning && acc.activeSkillName ? "low" : "off";
    acc.thinkingLevel = level;
    return {
      ...contextUpdate,
      ...(ctx.model.id === next.model.id ? {} : { model: next.model }),
      ...(ctx.thinkingLevel === level ? {} : { thinkingLevel: level }),
    };
  };
}

function resolveTransport(req: AgentRunRequest, routedRef: { current: RoutedChatModel }): { model: Model<Api>; streamFn: AgentOptions["streamFn"] } {
  if (req.streamFn && req.modelOverride) return { model: req.modelOverride, streamFn: req.streamFn };
  if (req.fakeModel) return createFauxRuntime(req.tools.length > 0);
  return { model: routedRef.current.model, streamFn: createProtocolStreamFn() };
}

function resolveInitialTools(
  req: AgentRunRequest,
  acc: RunAccumulator,
  budget: RunBudgetTracker,
  agentHolder: { current: Agent | null },
): AgentTool<Record<string, unknown>>[] {
  const initialMcpTools = filterInitialTools(req);
  const localTools = (req.localTools ?? []) as AgentTool<Record<string, unknown>>[];
  const hitlEnabled = req.hitlTool && (req.initialAllowedTools?.includes("validate_plan_proposal") ?? false);
  const hitlTools = hitlEnabled ? [req.hitlTool as AgentTool<Record<string, unknown>>] : [];
  return [
    ...(initialMcpTools as AgentTool<Record<string, unknown>>[]),
    ...localTools,
    ...hitlTools,
    ...buildSkillTools(req, initialMcpTools, acc, budget, agentHolder),
  ];
}

function createTurnAgent(req: AgentRunRequest, acc: RunAccumulator, budget: RunBudgetTracker, routedRef: { current: RoutedChatModel }): Agent {
  const { model, streamFn } = resolveTransport(req, routedRef);
  const agentHolder: { current: Agent | null } = { current: null };
  const initialTools = resolveInitialTools(req, acc, budget, agentHolder);
  acc.activeTools = initialTools;
  const agent = new Agent({
    initialState: { systemPrompt: req.systemPrompt, model, thinkingLevel: acc.thinkingLevel, tools: initialTools, messages: req.historyMessages },
    streamFn, getApiKey: () => routedRef.current.binding.api_key, toolExecution: "sequential", transport: "sse", convertToLlm: convertAgentMessagesToLlm,
    beforeToolCall: ({ toolCall, args }) => {
      const denied = inspectToolCallPolicy(toolCall.name, args, ALWAYS_ON_TOOL_NAMES);
      if (denied) return Promise.resolve(denied);
      const v = budget.tryConsumeToolCall(toolCall.name);
      return Promise.resolve(v.allowed ? undefined : { block: true, reason: v.reason });
    },
    finishTurn: (turn) => {
      // A final text-only reply completes the turn naturally: never discard it
      // just because this turn used the Nth (last allowed) model call.
      const hasToolCalls = turn.message.content.some((block) => block.type === "toolCall");
      if (!hasToolCalls) return undefined;
      const reason = budget.exceededReason();
      if (!reason) return undefined;
      acc.budgetBlockedReason = reason;
      return { action: "end" };
    },
    prepareNextTurnWithContext: buildPrepareNextTurnHook(acc),
    prepareRequest: buildPrepareRequestHook(req, acc, routedRef),
  });
  agentHolder.current = agent;
  return agent;
}

async function settleCitationGrounding(req: AgentRunRequest, acc: RunAccumulator): Promise<void> {
  if (!acc.bufferingForGrounding || !req.verifyCitationGrounding) return;
  if (acc.stopReason === "error" || acc.stopReason === "aborted" || acc.budgetBlockedReason) return;
  const verdict = await req.verifyCitationGrounding(acc.assistantText);
  if (verdict.ok) {
    const card = verdict.sourcesCard ?? acc.pendingSourcesCard;
    if (card) { acc.uiCards.push(card); req.callbacks.onUiCard(card); }
    if (acc.assistantText) req.callbacks.onTextDelta(acc.assistantText);
    return;
  }
  acc.pendingSourcesCard = null;
  acc.assistantText = verdict.degradedText;
  req.callbacks.onTextDelta(verdict.degradedText);
}

export async function runAgentTurn(req: AgentRunRequest, registry: ActiveRunRegistry): Promise<AgentRunOutcome> {
  const budget = new RunBudgetTracker(req.budgetLimits, req.initialAllowedTools);
  const acc: RunAccumulator = {
    assistantText: "", uiCards: [], pendingSourcesCard: null,
    bufferingForGrounding: Boolean(req.requireCitationGrounding && req.verifyCitationGrounding),
    activeSkillName: req.initialSkillName, activeSkillVersion: req.initialSkillVersion,
    activeTools: [], toolsDirty: false, thinkingLevel: req.route.model.reasoning && req.initialSkillName ? "low" : "off",
    budgetBlockedReason: null, stopReason: undefined, errorMessage: undefined,
  };
  const agent = createTurnAgent(req, acc, budget, { current: req.route });
  const unsubscribe = agent.subscribe((event) => { handleAgentEvent(event, req, acc, budget); });
  const unregisterAbort = registry.register(req.sessionId, {
    abort: () => { agent.abort(); },
    steer: (message: string) => {
      agent.steer({ role: "user", content: message, timestamp: Date.now() });
    },
  });
  try {
    await agent.prompt(req.userText);
    await agent.waitForIdle();
    await settleCitationGrounding(req, acc);
  } finally {
    unregisterAbort();
    unsubscribe();
  }
  return finalizeRunOutcome(acc, budget);
}

function finalizeRunOutcome(acc: RunAccumulator, budget: RunBudgetTracker): AgentRunOutcome {
  const spent = budget.spentSummary;
  const status: AgentRunOutcome["status"] =
    acc.stopReason === "error" ? "failed"
    : acc.stopReason === "aborted" ? "aborted"
    : acc.budgetBlockedReason ? "blocked" : "completed";
  return {
    assistantText: acc.assistantText, uiCards: acc.uiCards, toolNames: budget.invokedTools,
    toolCallsCount: spent.toolCalls, inputTokens: spent.inputTokens, outputTokens: spent.outputTokens,
    cacheReadTokens: spent.cacheReadTokens, costUsd: spent.costUsd,
    activeSkillName: acc.activeSkillName, activeSkillVersion: acc.activeSkillVersion,
    budgetJson: budget.toBudgetJson(), spentJson: budget.toSpentJson(), status,
    ...(status === "failed"
      ? { errorCode: "TRANSIENT", errorMessage: acc.errorMessage ?? "Model request failed" }
      : status === "blocked" ? { errorCode: "BUDGET_EXCEEDED", errorMessage: `预算超限（${acc.budgetBlockedReason}）` } : {}),
  };
}
