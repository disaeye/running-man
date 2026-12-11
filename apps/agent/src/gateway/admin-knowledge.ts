import type pg from "pg";
import { z } from "zod";
import { ingestMarkdownSource, reindexAllActiveChunks } from "../capabilities/knowledge-ingest.js";
import { searchKnowledgeBase } from "../capabilities/rag-search.js";
import {
  EVIDENCE_LEVELS,
  KNOWLEDGE_FACETS,
  KNOWLEDGE_INJURY_TAG,
  KNOWLEDGE_RETRIEVAL,
  KNOWLEDGE_SPORT_TYPE,
  KNOWLEDGE_TOPIC,
} from "../generated/knowledge.js";
import { generateEmbedding } from "../runtime/embedding-client.js";
import type { ModelRouterCache } from "../runtime/model-router.js";
import { getSourceById, listChunksBySource, listSources, withdrawSource } from "../store/knowledge.js";
import { getActiveEmbeddingProfile, listEmbeddingProfiles } from "../store/knowledge-vectors.js";
import { StoreNotFoundError, type ResolvedModelBinding } from "../store/types.js";
import { parseAdminBody } from "./admin-schemas.js";
import { parseKnowledgeSource } from "../capabilities/knowledge-source-parser.js";

export interface AdminKnowledgeDeps {
  readonly pool: pg.Pool;
  readonly routerCache: ModelRouterCache;
  readonly fetchFn?: typeof fetch;
}

interface HttpJsonResponse {
  readonly statusCode: number;
  readonly body: unknown;
}

const ParseSourceSchema = z.object({
  source: z.string().trim().min(1).max(500_000),
  source_type: z.enum(["auto", "url", "doi", "pubmed", "text"]).default("auto"),
});
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,79}$/;

const ImportSourceSchema = z.object({
  slug: z.string().trim().regex(SLUG_RE, "slug 须为 2–80 位小写字母、数字、下划线或连字符"),
  title: z.string().trim().min(1).max(200),
  markdown: z.string().trim().min(20).max(500_000),
  url: z.string().trim().max(500).optional(),
  doi: z.string().trim().max(200).optional(),
  license_note: z.string().trim().max(200).optional(),
  evidence_level: z.coerce.number().int().min(1).max(3),
  sport_type: z.enum(KNOWLEDGE_SPORT_TYPE),
  topic: z.enum(KNOWLEDGE_TOPIC),
  injury_tag: z.enum(KNOWLEDGE_INJURY_TAG),
});

const DebugRecallSchema = z.object({
  query: z.string().trim().min(1).max(300),
  sport_type: z.enum(KNOWLEDGE_SPORT_TYPE).optional(),
  topic: z.enum(KNOWLEDGE_TOPIC).optional(),
  injury_tag: z.enum(KNOWLEDGE_INJURY_TAG).optional(),
  max_evidence_level: z.coerce.number().int().min(1).max(3).optional(),
  top_k: z.coerce.number().int().min(1).max(KNOWLEDGE_RETRIEVAL.maxTopK).optional(),
});

async function resolveEmbedder(deps: AdminKnowledgeDeps): Promise<{
  readonly binding: ResolvedModelBinding | null;
  readonly embedText?: (text: string) => Promise<ReadonlyArray<number>>;
}> {
  const binding = await deps.routerCache.resolvePurpose("embedding");
  if (!binding || binding.protocol === "anthropic") return { binding: null };
  return { binding, embedText: (text: string) => generateEmbedding(binding, text, deps.fetchFn) };
}

async function handleParseSource(deps: AdminKnowledgeDeps, rawBody: Buffer): Promise<HttpJsonResponse> {
  const input = parseAdminBody(ParseSourceSchema, rawBody);
  const parsed = await parseKnowledgeSource(input.source, input.source_type, deps.fetchFn);
  return { statusCode: 200, body: parsed };
}

async function handleImportSource(deps: AdminKnowledgeDeps, rawBody: Buffer, actor: string): Promise<HttpJsonResponse> {
  const input = parseAdminBody(ImportSourceSchema, rawBody);
  const embedder = await resolveEmbedder(deps);
  const result = await ingestMarkdownSource(
    { pool: deps.pool, embeddingBinding: embedder.binding, ...(embedder.embedText ? { embedText: embedder.embedText } : {}) },
    {
      slug: input.slug, title: input.title, markdown: input.markdown,
      ...(input.url ? { url: input.url } : {}),
      ...(input.doi ? { doi: input.doi } : {}),
      ...(input.license_note ? { licenseNote: input.license_note } : {}),
      evidenceLevel: input.evidence_level, sportType: input.sport_type,
      topic: input.topic, injuryTag: input.injury_tag, importedBy: actor,
    },
  );
  return { statusCode: 201, body: result };
}

async function handleDebugRecall(deps: AdminKnowledgeDeps, rawBody: Buffer): Promise<HttpJsonResponse> {
  const input = parseAdminBody(DebugRecallSchema, rawBody);
  const embedder = await resolveEmbedder(deps);
  const out = await searchKnowledgeBase(
    { pool: deps.pool, ...(embedder.embedText ? { embedText: embedder.embedText } : {}) },
    {
      query: input.query,
      ...(input.sport_type ? { sportType: input.sport_type } : {}),
      ...(input.topic ? { topic: input.topic } : {}),
      ...(input.injury_tag ? { injuryTag: input.injury_tag } : {}),
      ...(input.max_evidence_level !== undefined ? { maxEvidenceLevel: input.max_evidence_level } : {}),
      ...(input.top_k !== undefined ? { topK: input.top_k } : {}),
    },
  );
  return {
    statusCode: 200,
    body: { query: out.query, rewrittenQuery: out.rewrittenQuery, mode: out.mode, activeProfile: out.activeProfile, hits: out.hits },
  };
}

async function handleSourceItemRoute(
  deps: AdminKnowledgeDeps,
  method: string,
  segments: ReadonlyArray<string>,
): Promise<HttpJsonResponse | null> {
  const sourceId = segments[3];
  const action = segments[4];
  if (!sourceId || !UUID_RE.test(sourceId)) return null;
  if (method === "GET" && action === "chunks") {
    const source = await getSourceById(deps.pool, sourceId);
    if (!source) throw new StoreNotFoundError("Knowledge source not found");
    return { statusCode: 200, body: { source, chunks: await listChunksBySource(deps.pool, sourceId) } };
  }
  if (method === "POST" && action === "withdraw") {
    const source = await getSourceById(deps.pool, sourceId);
    if (!source) throw new StoreNotFoundError("Knowledge source not found");
    const withdrawn = await withdrawSource(deps.pool, sourceId);
    return { statusCode: 200, body: { source_id: sourceId, withdrawn } };
  }
  return null;
}

async function handleCollectionRoute(
  deps: AdminKnowledgeDeps,
  method: string,
  action: string,
  rawBody: Buffer,
  actorSubject: string,
): Promise<HttpJsonResponse | null> {
  if (action === "sources" && method === "GET") {
    const [sources, activeProfile, profiles] = await Promise.all([
      listSources(deps.pool),
      getActiveEmbeddingProfile(deps.pool),
      listEmbeddingProfiles(deps.pool),
    ]);
    return { statusCode: 200, body: { sources, activeProfile, profiles, facets: KNOWLEDGE_FACETS, evidenceLevels: EVIDENCE_LEVELS } };
  }
  if (action === "parse" && method === "POST") return handleParseSource(deps, rawBody);
  if (method !== "POST") return null;
  if (action === "sources") return handleImportSource(deps, rawBody, actorSubject);
  if (action === "debug") return handleDebugRecall(deps, rawBody);
  if (action === "reindex") {
    const embedder = await resolveEmbedder(deps);
    const out = await reindexAllActiveChunks(
      { pool: deps.pool, embeddingBinding: embedder.binding, ...(embedder.embedText ? { embedText: embedder.embedText } : {}) },
      actorSubject,
    );
    return { statusCode: 200, body: out };
  }
  return null;
}

export async function dispatchAdminKnowledgeRoute(
  deps: AdminKnowledgeDeps,
  method: string,
  segments: ReadonlyArray<string>,
  rawBody: Buffer,
  actorSubject: string,
): Promise<HttpJsonResponse | null> {
  const action = segments[2] ?? "";
  if (segments.length === 3) {
    return handleCollectionRoute(deps, method, action, rawBody, actorSubject);
  }
  if (segments.length === 5 && action === "sources") {
    return handleSourceItemRoute(deps, method, segments);
  }
  return null;
}
