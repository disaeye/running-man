import type pg from "pg";
import { EVIDENCE_LEVELS, KNOWLEDGE_FUSION, KNOWLEDGE_RETRIEVAL } from "../generated/knowledge.js";
import { hybridSearchKnowledge, type KnowledgeSearchHit } from "../store/knowledge-search.js";
import { getActiveEmbeddingProfile, type EmbeddingProfileRecord } from "../store/knowledge-vectors.js";
import type { UiCardSourceItem, UiCardSpec } from "../store/types.js";

export interface RagSearchDeps {
  readonly pool: pg.Pool;
  readonly embedText?: (text: string) => Promise<ReadonlyArray<number> | null>;
  readonly rewriteQuery?: (query: string) => Promise<string>;
  readonly rerankHits?: (
    query: string,
    hits: ReadonlyArray<KnowledgeSearchHit>,
    topK: number,
  ) => Promise<ReadonlyArray<KnowledgeSearchHit>>;
}

export interface RagSearchInput {
  readonly query: string;
  readonly sportType?: string;
  readonly topic?: string;
  readonly injuryTag?: string;
  readonly maxEvidenceLevel?: number;
  readonly topK?: number;
}

export interface RagSearchResult {
  readonly query: string;
  readonly rewrittenQuery: string;
  readonly mode: "hybrid" | "keyword_only";
  readonly activeProfile: EmbeddingProfileRecord | null;
  readonly hits: ReadonlyArray<KnowledgeSearchHit>;
  readonly formattedContext: string;
  readonly sourcesCard: UiCardSpec | null;
}

function clampTopK(raw?: number): number {
  const n = typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : KNOWLEDGE_RETRIEVAL.defaultTopK;
  return Math.max(1, Math.min(KNOWLEDGE_RETRIEVAL.maxTopK, n));
}

async function tryRewriteQuery(query: string, rewrite?: (q: string) => Promise<string>): Promise<string> {
  if (!rewrite) return query;
  try {
    const next = (await rewrite(query)).trim();
    return next.length > 0 ? next : query;
  } catch {
    return query;
  }
}

async function tryEmbedQuery(
  text: string,
  profile: EmbeddingProfileRecord | null,
  embedText?: (q: string) => Promise<ReadonlyArray<number> | null>,
): Promise<ReadonlyArray<number> | null> {
  if (!profile || !embedText) return null;
  try {
    const vec = await embedText(text);
    return vec && vec.length === profile.dimensions ? vec : null;
  } catch {
    return null;
  }
}

async function tryRerankHits(
  query: string,
  hits: ReadonlyArray<KnowledgeSearchHit>,
  topK: number,
  rerank?: RagSearchDeps["rerankHits"],
): Promise<ReadonlyArray<KnowledgeSearchHit>> {
  if (!rerank || hits.length <= topK) return hits.slice(0, topK);
  try {
    const ranked = await rerank(query, hits, topK);
    return ranked.length > 0 ? ranked.slice(0, topK) : hits.slice(0, topK);
  } catch {
    return hits.slice(0, topK);
  }
}

export function evidenceLevelLabel(level: number): string {
  const matched = EVIDENCE_LEVELS.find((entry) => entry.level === level);
  return matched ? `L${level} ${matched.description}` : `L${level}`;
}

export function formatKnowledgeContext(hits: ReadonlyArray<KnowledgeSearchHit>): string {
  if (hits.length === 0) return "未检索到匹配的活跃运动科学知识片段。";
  return hits
    .map((hit, idx) => {
      const refUrl = hit.doi ? `DOI: ${hit.doi}` : hit.url;
      const head = `[${idx + 1}] [kb:${hit.chunkId}] ${hit.sourceTitle}｜${hit.sectionPath || "概要"}（${evidenceLevelLabel(hit.evidenceLevel)}）`;
      return [head, refUrl ? `来源: ${refUrl}` : "", hit.content].filter(Boolean).join("\n");
    })
    .join("\n\n---\n\n");
}

export function toSourceCardItems(hits: ReadonlyArray<KnowledgeSearchHit>): UiCardSourceItem[] {
  return hits.map((hit) => ({
    title: hit.sourceTitle,
    source: hit.sectionPath ? `${hit.sectionPath} · ${evidenceLevelLabel(hit.evidenceLevel)}` : evidenceLevelLabel(hit.evidenceLevel),
    chunk_id: hit.chunkId,
    section_path: hit.sectionPath,
    evidence_level: hit.evidenceLevel,
    ...(hit.doi ? { doi: hit.doi } : {}),
    ...(hit.url ? { url: hit.url } : {}),
  }));
}

export function buildSourcesCard(hits: ReadonlyArray<KnowledgeSearchHit>, cardId: string): UiCardSpec | null {
  if (hits.length === 0) return null;
  return {
    card_id: cardId,
    kind: "sources",
    title: "参考运动科学文献与依据",
    summary: `已核验并引用 ${hits.length} 条活跃知识库片段。`,
    sources: toSourceCardItems(hits),
  };
}

function optionalFacetFilters(input: RagSearchInput) {
  return {
    ...(input.sportType ? { sportType: input.sportType } : {}),
    ...(input.topic ? { topic: input.topic } : {}),
    ...(input.injuryTag ? { injuryTag: input.injuryTag } : {}),
    ...(input.maxEvidenceLevel !== undefined ? { maxEvidenceLevel: input.maxEvidenceLevel } : {}),
  };
}

function emptySearchResult(): RagSearchResult {
  return {
    query: "",
    rewrittenQuery: "",
    mode: "keyword_only",
    activeProfile: null,
    hits: [],
    formattedContext: "未提供检索词。",
    sourcesCard: null,
  };
}

export async function searchKnowledgeBase(deps: RagSearchDeps, input: RagSearchInput): Promise<RagSearchResult> {
  const cleanQuery = input.query.trim();
  if (!cleanQuery) return emptySearchResult();
  const topK = clampTopK(input.topK);
  const rewrittenQuery = await tryRewriteQuery(cleanQuery, deps.rewriteQuery);
  const activeProfile = await getActiveEmbeddingProfile(deps.pool);
  const queryEmbedding = await tryEmbedQuery(rewrittenQuery, activeProfile, deps.embedText);
  const raw = await hybridSearchKnowledge(deps.pool, {
    queryText: rewrittenQuery,
    queryEmbedding,
    activeVectorTable: activeProfile?.vector_table ?? null,
    ...optionalFacetFilters(input),
    topK: deps.rerankHits ? KNOWLEDGE_RETRIEVAL.recallLimit : topK,
    recallLimit: KNOWLEDGE_RETRIEVAL.recallLimit,
    minScore: KNOWLEDGE_RETRIEVAL.minScore,
    vectorWeight: KNOWLEDGE_FUSION.vectorWeight,
    keywordWeight: KNOWLEDGE_FUSION.keywordWeight,
  });
  const hits = await tryRerankHits(cleanQuery, raw.hits, topK, deps.rerankHits);
  return {
    query: cleanQuery,
    rewrittenQuery,
    mode: raw.mode,
    activeProfile,
    hits,
    formattedContext: formatKnowledgeContext(hits),
    sourcesCard: buildSourcesCard(hits, `kb-sources-${Date.now()}`),
  };
}
