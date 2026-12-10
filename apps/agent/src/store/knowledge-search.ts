import { KNOWLEDGE_FUSION, KNOWLEDGE_RETRIEVAL } from "../generated/knowledge.js";
import { assertSafeVectorTable, formatVectorLiteral } from "./knowledge-vectors.js";
import type { QueryExecutor } from "./pg.js";

export interface KnowledgeSearchHit {
  readonly chunkId: string;
  readonly sourceId: string;
  readonly sourceTitle: string;
  readonly sourceSlug: string;
  readonly sectionPath: string;
  readonly content: string;
  readonly sportType: string;
  readonly topic: string;
  readonly injuryTag: string;
  readonly evidenceLevel: number;
  readonly doi: string;
  readonly url: string;
  readonly vectorScore: number;
  readonly keywordScore: number;
  readonly fusedScore: number;
}

export interface HybridSearchParams {
  readonly queryText: string;
  readonly queryEmbedding?: ReadonlyArray<number> | null;
  readonly activeVectorTable?: string | null;
  readonly sportType?: string;
  readonly topic?: string;
  readonly injuryTag?: string;
  readonly maxEvidenceLevel?: number;
  readonly topK?: number;
  readonly recallLimit?: number;
  readonly minScore?: number;
  readonly vectorWeight?: number;
  readonly keywordWeight?: number;
}

interface RawRecallRow {
  readonly chunk_id: string;
  readonly source_id: string;
  readonly source_title: string;
  readonly source_slug: string;
  readonly section_path: string;
  readonly content: string;
  readonly sport_type: string;
  readonly topic: string;
  readonly injury_tag: string;
  readonly evidence_level: number;
  readonly doi: string;
  readonly url: string;
  readonly score: number;
}

function toHit(r: RawRecallRow, vectorScore: number, keywordScore: number, fusedScore: number): KnowledgeSearchHit {
  return {
    chunkId: r.chunk_id, sourceId: r.source_id, sourceTitle: r.source_title, sourceSlug: r.source_slug,
    sectionPath: r.section_path, content: r.content, sportType: r.sport_type, topic: r.topic,
    injuryTag: r.injury_tag, evidenceLevel: r.evidence_level, doi: r.doi, url: r.url,
    vectorScore, keywordScore, fusedScore,
  };
}

export function fuseRecallHits(
  vecHits: ReadonlyArray<RawRecallRow>,
  kwHits: ReadonlyArray<RawRecallRow>,
  opts: { mode: "hybrid" | "keyword_only"; topK: number; minScore: number; vectorWeight: number; keywordWeight: number },
): KnowledgeSearchHit[] {
  const map = new Map<string, { row: RawRecallRow; v: number; k: number }>();
  for (const r of vecHits) map.set(r.chunk_id, { row: r, v: Math.max(0, r.score), k: 0 });
  for (const r of kwHits) {
    const prev = map.get(r.chunk_id);
    if (prev) prev.k = Math.max(0, r.score);
    else map.set(r.chunk_id, { row: r, v: 0, k: Math.max(0, r.score) });
  }
  return [...map.values()]
    .map(({ row, v, k }) => toHit(row, v, k, opts.mode === "hybrid" ? opts.vectorWeight * v + opts.keywordWeight * k : k))
    .filter((h) => h.fusedScore >= opts.minScore)
    .sort((a, b) => b.fusedScore - a.fusedScore || a.evidenceLevel - b.evidenceLevel)
    .slice(0, opts.topK);
}

function buildFacetFilters(startIdx: number, p: HybridSearchParams): { sql: string; values: unknown[] } {
  const clauses: string[] = [];
  const values: unknown[] = [];
  const push = (expr: string, val: unknown): void => {
    values.push(val);
    clauses.push(expr.replace("$IDX", `$${startIdx + values.length - 1}`));
  };
  if (p.sportType) push(p.sportType === "general" ? "c.sport_type = $IDX" : "c.sport_type IN ($IDX, 'general')", p.sportType);
  if (p.topic) push("c.topic = $IDX", p.topic);
  if (p.injuryTag) push(p.injuryTag === "none" ? "c.injury_tag = $IDX" : "c.injury_tag IN ($IDX, 'none')", p.injuryTag);
  if (p.maxEvidenceLevel !== undefined) push("c.evidence_level <= $IDX", p.maxEvidenceLevel);
  return { sql: clauses.length > 0 ? ` AND ${clauses.join(" AND ")}` : "", values };
}

const RECALL_COLS = `
  c.chunk_id::text AS chunk_id, c.source_id::text AS source_id, s.title AS source_title,
  s.slug AS source_slug, c.section_path, c.content, c.sport_type, c.topic, c.injury_tag,
  c.evidence_level, s.doi, s.url
`;

async function queryKeywordHits(db: QueryExecutor, params: HybridSearchParams, limit: number): Promise<RawRecallRow[]> {
  const f = buildFacetFilters(3, params);
  const res = await db.query<RawRecallRow>(
    `SELECT ${RECALL_COLS}, GREATEST(similarity(c.content, $1), similarity(c.section_path, $1))::float8 AS score
       FROM knowledge_chunks c JOIN knowledge_sources s ON s.source_id = c.source_id
      WHERE s.status = 'active'${f.sql} ORDER BY score DESC LIMIT $2`,
    [params.queryText, limit, ...f.values],
  );
  return res.rows;
}

async function queryVectorHits(
  db: QueryExecutor,
  tableName: string,
  embedding: ReadonlyArray<number>,
  params: HybridSearchParams,
  limit: number,
): Promise<RawRecallRow[]> {
  const table = assertSafeVectorTable(tableName);
  const f = buildFacetFilters(3, params);
  const res = await db.query<RawRecallRow>(
    `SELECT ${RECALL_COLS}, GREATEST(0, 1 - (v.embedding <=> $1::vector))::float8 AS score
       FROM ${table} v JOIN knowledge_chunks c ON c.chunk_id = v.chunk_id
       JOIN knowledge_sources s ON s.source_id = c.source_id
      WHERE s.status = 'active'${f.sql} ORDER BY v.embedding <=> $1::vector ASC LIMIT $2`,
    [formatVectorLiteral(embedding), limit, ...f.values],
  );
  return res.rows;
}

async function runOptionalVectorRecall(
  db: QueryExecutor,
  params: HybridSearchParams,
  limit: number,
): Promise<{ readonly mode: "hybrid" | "keyword_only"; readonly rows: RawRecallRow[] }> {
  const table = params.activeVectorTable;
  const vec = params.queryEmbedding;
  if (!table || !vec || vec.length === 0) {
    return { mode: "keyword_only", rows: [] };
  }
  return { mode: "hybrid", rows: await queryVectorHits(db, table, vec, params, limit) };
}

export async function hybridSearchKnowledge(
  db: QueryExecutor,
  params: HybridSearchParams,
): Promise<{ readonly mode: "hybrid" | "keyword_only"; readonly hits: ReadonlyArray<KnowledgeSearchHit> }> {
  const limit = params.recallLimit ?? KNOWLEDGE_RETRIEVAL.recallLimit;
  const [kwRows, vecOut] = await Promise.all([
    queryKeywordHits(db, params, limit),
    runOptionalVectorRecall(db, params, limit),
  ]);
  return {
    mode: vecOut.mode,
    hits: fuseRecallHits(vecOut.rows, kwRows, {
      mode: vecOut.mode,
      topK: params.topK ?? KNOWLEDGE_RETRIEVAL.defaultTopK,
      minScore: params.minScore ?? KNOWLEDGE_RETRIEVAL.minScore,
      vectorWeight: params.vectorWeight ?? KNOWLEDGE_FUSION.vectorWeight,
      keywordWeight: params.keywordWeight ?? KNOWLEDGE_FUSION.keywordWeight,
    }),
  };
}
