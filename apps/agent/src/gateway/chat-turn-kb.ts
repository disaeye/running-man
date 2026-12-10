import type { AgentTool } from "@earendil-works/pi-agent-core";
import type pg from "pg";
import {
  createFastModelClaimVerifier,
  isKnowledgeQuery,
  verifyTurnCitations,
} from "../runtime/citation-grounding.js";
import {
  createEmbeddingRunner,
  createSearchSportsKbTool,
  RecalledEvidenceCollector,
} from "../runtime/kb-tool.js";
import type { ModelRouterCache } from "../runtime/model-router.js";
import type { CitationGroundingOutcome } from "../runtime/run-types.js";
import { withMemoryRetrieveSpan } from "../runtime/telemetry.js";
import type { McpConnector, McpSessionHandle } from "../capabilities/mcp-client.js";
import type { SkillBudget } from "../capabilities/skill-loader.js";
import { adaptMcpToolsToAgent, type ToolResultDetails } from "../runtime/tool-gateway.js";
import { retrieveRelevantMemories, type RetrievedMemoryHit } from "../store/memories.js";
import { getUserPreferences, type UserPreferencesRecord } from "../store/preferences.js";
import { getSession } from "../store/sessions.js";
import type { RuntimeConfigRecord } from "../store/types.js";

export interface TurnKnowledgeWiring {
  readonly localTools: ReadonlyArray<AgentTool<Record<string, unknown>, ToolResultDetails>>;
  readonly requireCitationGrounding: boolean;
  readonly verifyCitationGrounding: (draftAnswer: string) => Promise<CitationGroundingOutcome>;
}

export interface TurnMemoryContext {
  readonly contextSummary: string | null;
  readonly preferences: UserPreferencesRecord;
  readonly memories: ReadonlyArray<RetrievedMemoryHit>;
}

async function resolveOptionalMemoryEmbedding(
  routerCache: ModelRouterCache,
  fakeModel: boolean,
  userText: string,
): Promise<{ readonly modelId?: string; readonly queryEmbedding: ReadonlyArray<number> | null }> {
  if (fakeModel) return { queryEmbedding: null };
  const binding = await routerCache.resolvePurpose("embedding").catch(() => null);
  if (!binding || binding.protocol === "anthropic") return { queryEmbedding: null };
  const vec = await createEmbeddingRunner(routerCache, fakeModel)(userText).catch(() => null);
  return { modelId: binding.model_id, queryEmbedding: vec };
}

export async function loadTurnMemoryContext(input: {
  readonly pool: pg.Pool;
  readonly routerCache: ModelRouterCache;
  readonly fakeModel: boolean;
  readonly sessionId: string;
  readonly athleteId: string;
  readonly userText: string;
}): Promise<TurnMemoryContext> {
  return withMemoryRetrieveSpan(async () => {
    const [session, preferences, embed] = await Promise.all([
      getSession(input.pool, input.sessionId, input.athleteId),
      getUserPreferences(input.pool, input.athleteId),
      resolveOptionalMemoryEmbedding(input.routerCache, input.fakeModel, input.userText),
    ]);
    const memories = await retrieveRelevantMemories(input.pool, input.athleteId, input.userText, {
      queryEmbedding: embed.queryEmbedding,
      ...(embed.modelId ? { modelId: embed.modelId } : {}),
      topK: 5,
    });
    const hasPreferences = preferences.agent_tone !== "analytical" || preferences.extra_constraints.length > 0;
    return {
      result: { contextSummary: session.context_summary, preferences, memories },
      meta: { memoryCount: memories.length, hasSummary: Boolean(session.context_summary?.trim()), hasPreferences },
    };
  });
}

export function prepareTurnKnowledge(input: {
  readonly pool: pg.Pool;
  readonly routerCache: ModelRouterCache;
  readonly fakeModel: boolean;
  readonly sourcingRequired: boolean;
  readonly userText: string;
}): TurnKnowledgeWiring {
  const collector = new RecalledEvidenceCollector();
  const claimVerifier = createFastModelClaimVerifier(input.routerCache, input.fakeModel);
  const kbTool = createSearchSportsKbTool({
    pool: input.pool,
    routerCache: input.routerCache,
    fakeModel: input.fakeModel,
    collector,
  });
  return {
    localTools: [kbTool],
    requireCitationGrounding: input.sourcingRequired || isKnowledgeQuery(input.userText),
    verifyCitationGrounding: async (draftAnswer: string): Promise<CitationGroundingOutcome> => {
      const verdict = await verifyTurnCitations(
        { pool: input.pool, claimVerifier },
        { question: input.userText, draftAnswer, recalledHits: collector.recalledHits() },
      );
      return verdict.ok
        ? { ok: true, sourcesCard: verdict.sourcesCard }
        : { ok: false, degradedText: verdict.degradedText };
    },
  };
}

export function resolveEffectiveBudget(config: RuntimeConfigRecord, skillKey: string, base: SkillBudget): SkillBudget {
  const o = config.budgets_json[skillKey] ?? config.budgets_json["default"];
  return {
    maxTurns: o?.maxTurns ?? base.maxTurns,
    maxToolCalls: Math.min(o?.maxToolCalls ?? base.maxToolCalls, config.max_tool_calls_per_turn),
    maxSeconds: o?.maxSeconds ?? base.maxSeconds,
    maxCostUsd: o?.maxCostUsd ?? base.maxCostUsd,
  };
}

export async function connectTurnMcpTools(
  mcpConnector: McpConnector | null,
  userToken: string,
  mcpToken: string,
): Promise<{
  readonly tools: AgentTool<Record<string, unknown>, ToolResultDetails>[];
  readonly mcpSession: McpSessionHandle | null;
  readonly close: () => Promise<void>;
}> {
  if (!mcpConnector || !userToken || !mcpToken) {
    return { tools: [], mcpSession: null, close: () => Promise.resolve() };
  }
  let handle: McpSessionHandle | null = null;
  try {
    handle = await mcpConnector({ userToken, mcpToken });
    const defs = await handle.listTools();
    const session = handle;
    return { tools: adaptMcpToolsToAgent(defs, session, []), mcpSession: session, close: () => session.close() };
  } catch {
    if (handle) await handle.close().catch(() => undefined);
    return { tools: [], mcpSession: null, close: () => Promise.resolve() };
  }
}
