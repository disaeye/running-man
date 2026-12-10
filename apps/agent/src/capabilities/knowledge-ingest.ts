import type pg from "pg";
import { EVIDENCE_LEVELS, KNOWLEDGE_FACETS } from "../generated/knowledge.js";
import {
  ingestDocument,
  listActiveChunks,
  listChunksBySource,
  toChunkInputs,
  type IngestResult,
  type KnowledgeChunkRecord,
} from "../store/knowledge.js";
import {
  activateEmbeddingProfile,
  createShadowProfile,
  getActiveEmbeddingProfile,
  upsertChunkVectors,
  type EmbeddingProfileRecord,
} from "../store/knowledge-vectors.js";
import { StoreValidationError, type ResolvedModelBinding } from "../store/types.js";
import { chunkMarkdown } from "./knowledge-chunker.js";

export interface KnowledgeIngestDeps {
  readonly pool: pg.Pool;
  readonly embeddingBinding?: ResolvedModelBinding | null;
  readonly embedText?: (text: string) => Promise<ReadonlyArray<number>>;
}

export interface IngestMarkdownInput {
  readonly slug: string;
  readonly title: string;
  readonly markdown: string;
  readonly url?: string;
  readonly doi?: string;
  readonly licenseNote?: string;
  readonly evidenceLevel: number;
  readonly sportType: string;
  readonly topic: string;
  readonly injuryTag: string;
  readonly importedBy: string;
}

export interface IngestMarkdownResult {
  readonly ingest: IngestResult;
  readonly chunkCount: number;
  readonly vectorCount: number;
  readonly activeProfile: EmbeddingProfileRecord | null;
  readonly reindexRequired: boolean;
}

export interface ReindexResult {
  readonly profile: EmbeddingProfileRecord;
  readonly chunkCount: number;
}

const VALID_SPORT_TYPES: ReadonlySet<string> = new Set(KNOWLEDGE_FACETS.sport_type);
const VALID_TOPICS: ReadonlySet<string> = new Set(KNOWLEDGE_FACETS.topic);
const VALID_INJURY_TAGS: ReadonlySet<string> = new Set(KNOWLEDGE_FACETS.injury_tag);
const VALID_LEVELS: ReadonlySet<number> = new Set(EVIDENCE_LEVELS.map((item) => item.level));

function validateIngestFacets(input: IngestMarkdownInput): void {
  if (!VALID_SPORT_TYPES.has(input.sportType)) throw new StoreValidationError(`Invalid sport_type: ${input.sportType}`);
  if (!VALID_TOPICS.has(input.topic)) throw new StoreValidationError(`Invalid topic: ${input.topic}`);
  if (!VALID_INJURY_TAGS.has(input.injuryTag)) throw new StoreValidationError(`Invalid injury_tag: ${input.injuryTag}`);
  if (!VALID_LEVELS.has(input.evidenceLevel)) throw new StoreValidationError(`Invalid evidence_level: ${input.evidenceLevel}`);
}

async function embedChunksSequentially(
  chunks: ReadonlyArray<KnowledgeChunkRecord>,
  embedText: (text: string) => Promise<ReadonlyArray<number>>,
  expectedDims?: number | null,
): Promise<{ readonly dimensions: number; readonly rows: Array<{ readonly chunkId: string; readonly embedding: ReadonlyArray<number> }> }> {
  let dims = expectedDims && expectedDims > 0 ? expectedDims : 0;
  const rows: Array<{ readonly chunkId: string; readonly embedding: ReadonlyArray<number> }> = [];
  for (const chunk of chunks) {
    const vec = await embedText([chunk.section_path, chunk.content].filter(Boolean).join("\n"));
    if (vec.length === 0) throw new StoreValidationError("Embedding provider returned empty vector");
    if (dims === 0) dims = vec.length;
    if (vec.length !== dims) {
      throw new StoreValidationError(`Embedding dimension mismatch: expected ${dims}, got ${vec.length}`);
    }
    rows.push({ chunkId: chunk.chunk_id, embedding: vec });
  }
  return { dimensions: dims, rows };
}

function bindingMatchesProfile(binding: ResolvedModelBinding, profile: EmbeddingProfileRecord): boolean {
  if (binding.provider_id !== profile.provider_id || binding.model_id !== profile.model_id) return false;
  return !binding.dimensions || binding.dimensions === profile.dimensions;
}

export async function reindexAllActiveChunks(deps: KnowledgeIngestDeps, activatedBy: string): Promise<ReindexResult> {
  if (!deps.embeddingBinding || !deps.embedText) {
    throw new StoreValidationError("请先在控制面绑定并启用可用的嵌入模型（embedding）");
  }
  const chunks = await listActiveChunks(deps.pool);
  if (chunks.length === 0) {
    throw new StoreValidationError("暂无活跃知识片段可重建索引");
  }
  const embedded = await embedChunksSequentially(chunks, deps.embedText, deps.embeddingBinding.dimensions);
  const shadow = await createShadowProfile(deps.pool, {
    providerId: deps.embeddingBinding.provider_id,
    modelId: deps.embeddingBinding.model_id,
    dimensions: embedded.dimensions,
  });
  await upsertChunkVectors(deps.pool, shadow.profile_id, shadow.vector_table, embedded.rows);
  const active = await activateEmbeddingProfile(deps.pool, shadow.profile_id, chunks.length, activatedBy);
  return { profile: active, chunkCount: chunks.length };
}

async function syncSourceVectors(
  deps: KnowledgeIngestDeps,
  sourceId: string,
  importedBy: string,
): Promise<{ readonly activeProfile: EmbeddingProfileRecord | null; readonly vectorCount: number; readonly reindexRequired: boolean }> {
  const active = await getActiveEmbeddingProfile(deps.pool);
  if (!deps.embeddingBinding || !deps.embedText) {
    return { activeProfile: active, vectorCount: active?.vector_count ?? 0, reindexRequired: false };
  }
  if (!active) {
    const created = await reindexAllActiveChunks(deps, importedBy);
    return { activeProfile: created.profile, vectorCount: created.chunkCount, reindexRequired: false };
  }
  if (!bindingMatchesProfile(deps.embeddingBinding, active)) {
    return { activeProfile: active, vectorCount: active.vector_count, reindexRequired: true };
  }
  const sourceChunks = await listChunksBySource(deps.pool, sourceId);
  const embedded = await embedChunksSequentially(sourceChunks, deps.embedText, active.dimensions);
  const total = await upsertChunkVectors(deps.pool, active.profile_id, active.vector_table, embedded.rows);
  return { activeProfile: { ...active, vector_count: total }, vectorCount: total, reindexRequired: false };
}

function buildSourceInput(input: IngestMarkdownInput) {
  return {
    slug: input.slug,
    title: input.title,
    evidenceLevel: input.evidenceLevel,
    importedBy: input.importedBy,
    ...(input.url ? { url: input.url } : {}),
    ...(input.doi ? { doi: input.doi } : {}),
    ...(input.licenseNote ? { licenseNote: input.licenseNote } : {}),
  };
}

export async function ingestMarkdownSource(
  deps: KnowledgeIngestDeps,
  input: IngestMarkdownInput,
): Promise<IngestMarkdownResult> {
  validateIngestFacets(input);
  const parsed = chunkMarkdown(input.markdown);
  if (parsed.length === 0) {
    throw new StoreValidationError("导入文档未产生有效文本块，请检查 Markdown 内容");
  }
  const chunkInputs = toChunkInputs(parsed, {
    sportType: input.sportType,
    topic: input.topic,
    injuryTag: input.injuryTag,
  });
  const ingest = await ingestDocument(deps.pool, buildSourceInput(input), chunkInputs);
  const vecState = await syncSourceVectors(deps, ingest.sourceId, input.importedBy);
  return { ingest, chunkCount: chunkInputs.length, ...vecState };
}
