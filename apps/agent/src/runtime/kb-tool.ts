import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type pg from "pg";
import { z } from "zod";
import { searchKnowledgeBase, type RagSearchInput, type RagSearchResult } from "../capabilities/rag-search.js";
import {
  KNOWLEDGE_INJURY_TAG,
  KNOWLEDGE_RETRIEVAL,
  KNOWLEDGE_SPORT_TYPE,
  KNOWLEDGE_TOPIC,
} from "../generated/knowledge.js";
import type { KnowledgeSearchHit } from "../store/knowledge-search.js";
import type { UiCardSpec } from "../store/types.js";
import { tryEmbedForChat } from "./embedding-client.js";
import type { ModelRouterCache } from "./model-router.js";
import { withKbSearchSpan } from "./telemetry.js";
import type { ToolResultDetails } from "./tool-gateway.js";

export class RecalledEvidenceCollector {
  private readonly byId = new Map<string, KnowledgeSearchHit>();
  wasCalled = false;
  lastSourcesCard: UiCardSpec | null = null;

  record(result: RagSearchResult): void {
    this.wasCalled = true;
    for (const hit of result.hits) {
      this.byId.set(hit.chunkId, hit);
    }
    if (result.sourcesCard) {
      this.lastSourcesCard = result.sourcesCard;
    }
  }

  recalledHits(): KnowledgeSearchHit[] {
    return [...this.byId.values()];
  }
}

const KbSearchArgsSchema = z.object({
  query: z.string().trim().min(1).max(300),
  sport_type: z.enum(KNOWLEDGE_SPORT_TYPE).optional(),
  topic: z.enum(KNOWLEDGE_TOPIC).optional(),
  injury_tag: z.enum(KNOWLEDGE_INJURY_TAG).optional(),
  max_evidence_level: z.number().int().min(1).max(3).optional(),
  top_k: z.number().int().min(1).max(KNOWLEDGE_RETRIEVAL.maxTopK).optional(),
});

const KB_SEARCH_JSON_SCHEMA = {
  type: "object",
  properties: {
    query: { type: "string", description: "运动科学检索问题或关键术语（如：髂胫束 跑步 外侧膝痛、Zone 2 生理机制）" },
    sport_type: { type: "string", enum: [...KNOWLEDGE_SPORT_TYPE] },
    topic: { type: "string", enum: [...KNOWLEDGE_TOPIC] },
    injury_tag: { type: "string", enum: [...KNOWLEDGE_INJURY_TAG] },
    max_evidence_level: { type: "integer", minimum: 1, maximum: 3, description: "1=同行评审, 2=指南专著, 3=科普" },
    top_k: { type: "integer", minimum: 1, maximum: KNOWLEDGE_RETRIEVAL.maxTopK },
  },
  required: ["query"],
  additionalProperties: false,
} as const;

export function createEmbeddingRunner(
  routerCache: ModelRouterCache,
  fakeModel: boolean,
  fetchFn?: typeof fetch,
): (text: string) => Promise<ReadonlyArray<number> | null> {
  return async (text: string) => {
    if (fakeModel) return null;
    const binding = await routerCache.resolvePurpose("embedding");
    if (!binding || binding.protocol === "anthropic") return null;
    const embedFetch: typeof fetch = fetchFn ?? globalThis.fetch;
    return tryEmbedForChat(binding, text, embedFetch);
  };
}

function parseSearchArgs(rawParams: unknown): RagSearchInput | null {
  const parsed = KbSearchArgsSchema.safeParse(rawParams);
  if (!parsed.success) return null;
  const d = parsed.data;
  return {
    query: d.query,
    ...(d.sport_type ? { sportType: d.sport_type } : {}),
    ...(d.topic ? { topic: d.topic } : {}),
    ...(d.injury_tag ? { injuryTag: d.injury_tag } : {}),
    ...(d.max_evidence_level !== undefined ? { maxEvidenceLevel: d.max_evidence_level } : {}),
    ...(d.top_k !== undefined ? { topK: d.top_k } : {}),
  };
}

export interface SearchSportsKbToolInput {
  readonly pool: pg.Pool;
  readonly routerCache: ModelRouterCache;
  readonly fakeModel: boolean;
  readonly collector: RecalledEvidenceCollector;
  readonly fetchFn?: typeof fetch;
  readonly searchOverride?: (input: RagSearchInput) => Promise<RagSearchResult>;
}

async function runKbQuery(
  input: SearchSportsKbToolInput,
  searchInput: RagSearchInput,
): Promise<RagSearchResult> {
  const embedText = createEmbeddingRunner(input.routerCache, input.fakeModel, input.fetchFn);
  return withKbSearchSpan(async () => {
    const result = input.searchOverride
      ? await input.searchOverride(searchInput)
      : await searchKnowledgeBase({ pool: input.pool, embedText }, searchInput);
    const topScore = result.hits[0]?.fusedScore ?? 0;
    return {
      result,
      meta: {
        mode: result.mode,
        hitCount: result.hits.length,
        topScore,
        chunkIds: result.hits.map((h) => h.chunkId),
      },
    };
  });
}

export function createSearchSportsKbTool(
  input: SearchSportsKbToolInput,
): AgentTool<Record<string, unknown>, ToolResultDetails> {
  return {
    name: "search_sports_kb",
    label: "检索运动科学知识库",
    description: "检索已导入的公共运动科学、伤病与恢复知识库，返回带出处标识的片段。",
    parameters: KB_SEARCH_JSON_SCHEMA,
    execute: async (_callId, rawParams): Promise<AgentToolResult<ToolResultDetails>> => {
      const parsed = parseSearchArgs(rawParams);
      if (!parsed) {
        return { content: [{ type: "text", text: "检索参数无效，请提供非空 query。" }], details: {}, isError: true };
      }
      const result = await runKbQuery(input, parsed);
      input.collector.record(result);
      return {
        content: [{ type: "text", text: result.formattedContext }],
        details: result.sourcesCard ? { uiCard: result.sourcesCard } : {},
      };
    },
  };
}
