import type pg from "pg";
import { createHash } from "node:crypto";
import { withTransaction, type QueryExecutor } from "./pg.js";

export interface ParsedChunk {
  readonly sectionPath: string;
  readonly content: string;
}

export type ParsedChunkInput = ParsedChunk;

export interface KnowledgeChunkRecord {
  readonly chunk_id: string;
  readonly source_id: string;
  readonly section_path: string;
  readonly content: string;
  readonly content_sha256: string;
  readonly sport_type: string;
  readonly topic: string;
  readonly injury_tag: string;
  readonly evidence_level: number;
  readonly chunk_order: number;
  readonly updated_at: string;
}

export interface ChunkLiveStatus {
  readonly chunk_id: string;
  readonly source_id: string;
  readonly status: string;
  readonly title: string;
  readonly section_path: string;
  readonly evidence_level: number;
  readonly doi: string;
  readonly url: string;
}

export interface KnowledgeSourceInput {
  readonly slug: string;
  readonly title: string;
  readonly url?: string;
  readonly doi?: string;
  readonly licenseNote?: string;
  readonly evidenceLevel: number;
  readonly importedBy: string;
}

export interface KnowledgeChunkInput {
  readonly sectionPath: string;
  readonly content: string;
  readonly sportType: string;
  readonly topic: string;
  readonly injuryTag: string;
  readonly chunkOrder: number;
}

export interface KnowledgeSourceRecord {
  readonly source_id: string;
  readonly slug: string;
  readonly title: string;
  readonly url: string;
  readonly doi: string;
  readonly license_note: string;
  readonly evidence_level: number;
  readonly status: string;
  readonly imported_by: string;
  readonly imported_at: string;
  readonly withdrawn_at: string | null;
}

export interface IngestResult {
  readonly sourceId: string;
  readonly inserted: number;
  readonly updated: number;
  readonly unchanged: number;
  readonly removed: number;
}

const SOURCE_COLUMNS = `
  source_id::text AS source_id, slug, title, url, doi, license_note,
  evidence_level, status, imported_by, imported_at::text AS imported_at,
  withdrawn_at::text AS withdrawn_at
`;

export function contentDigest(content: string): string {
  return createHash("sha256").update(content, "utf-8").digest("hex");
}

export async function listSources(db: QueryExecutor): Promise<ReadonlyArray<KnowledgeSourceRecord>> {
  const res = await db.query<KnowledgeSourceRecord>(
    `SELECT ${SOURCE_COLUMNS} FROM knowledge_sources ORDER BY imported_at DESC`,
  );
  return res.rows;
}

/** Upsert one source by slug and return its id. Re-importing a slug refreshes its metadata. */
async function upsertSource(client: QueryExecutor, input: KnowledgeSourceInput): Promise<string> {
  const res = await client.query<{ source_id: string }>(
    `INSERT INTO knowledge_sources (slug, title, url, doi, license_note, evidence_level, imported_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (slug) DO UPDATE SET
       title = EXCLUDED.title, url = EXCLUDED.url, doi = EXCLUDED.doi,
       license_note = EXCLUDED.license_note, evidence_level = EXCLUDED.evidence_level,
       imported_by = EXCLUDED.imported_by
     RETURNING source_id::text AS source_id`,
    [input.slug, input.title, input.url ?? "", input.doi ?? "", input.licenseNote ?? "",
     input.evidenceLevel, input.importedBy],
  );
  const row = res.rows[0];
  if (!row) throw new Error(`Failed to upsert knowledge source ${input.slug}`);
  return row.source_id;
}

/** Apply one chunk, skipping the write when its content digest is unchanged. */
async function applyChunk(
  client: QueryExecutor,
  sourceId: string,
  evidenceLevel: number,
  chunk: KnowledgeChunkInput,
): Promise<"inserted" | "updated" | "unchanged"> {
  const digest = contentDigest(chunk.content);
  const existing = await client.query<{ chunk_id: string; content_sha256: string }>(
    "SELECT chunk_id::text AS chunk_id, content_sha256 FROM knowledge_chunks WHERE source_id = $1 AND section_path = $2",
    [sourceId, chunk.sectionPath],
  );
  const row = existing.rows[0];
  if (row?.content_sha256 === digest) return "unchanged";
  await client.query(
    `INSERT INTO knowledge_chunks
       (source_id, section_path, content, content_sha256, sport_type, topic, injury_tag, evidence_level, chunk_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (source_id, section_path) DO UPDATE SET
       content = EXCLUDED.content, content_sha256 = EXCLUDED.content_sha256,
       sport_type = EXCLUDED.sport_type, topic = EXCLUDED.topic,
       injury_tag = EXCLUDED.injury_tag, evidence_level = EXCLUDED.evidence_level,
       chunk_order = EXCLUDED.chunk_order, updated_at = now()`,
    [sourceId, chunk.sectionPath, chunk.content, digest, chunk.sportType,
     chunk.topic, chunk.injuryTag, evidenceLevel, chunk.chunkOrder],
  );
  return row ? "updated" : "inserted";
}

/** Drop chunks whose section disappeared or was renamed (doc 09 §9.5 orphan cleanup). */
async function removeOrphans(
  client: QueryExecutor,
  sourceId: string,
  keptPaths: ReadonlyArray<string>,
): Promise<number> {
  const res = await client.query(
    "DELETE FROM knowledge_chunks WHERE source_id = $1 AND NOT (section_path = ANY($2::text[]))",
    [sourceId, [...keptPaths]],
  );
  return res.rowCount ?? 0;
}

/**
 * Write one document's chunks in a single transaction (doc 09 §9.5).
 *
 * Orphan cleanup runs in the same transaction as the upsert, so a failed import never
 * leaves a half-updated document behind.
 */
export async function ingestDocument(
  pool: pg.Pool,
  source: KnowledgeSourceInput,
  chunks: ReadonlyArray<KnowledgeChunkInput>,
): Promise<IngestResult> {
  return withTransaction(pool, async (client) => {
    const sourceId = await upsertSource(client, source);
    const tally = { inserted: 0, updated: 0, unchanged: 0 };
    for (const chunk of chunks) {
      tally[await applyChunk(client, sourceId, source.evidenceLevel, chunk)] += 1;
    }
    const removed = await removeOrphans(client, sourceId, chunks.map((c) => c.sectionPath));
    return { sourceId, ...tally, removed };
  });
}

/** Withdraw a source. Retrieval filters it out at once and citation checks then degrade. */
export async function withdrawSource(pool: pg.Pool, sourceId: string): Promise<boolean> {
  const res = await pool.query(
    `UPDATE knowledge_sources SET status = 'withdrawn', withdrawn_at = now()
      WHERE source_id = $1 AND status = 'active'`,
    [sourceId],
  );
  return (res.rowCount ?? 0) > 0;
}

export async function getSourceById(
  db: QueryExecutor,
  sourceId: string,
): Promise<KnowledgeSourceRecord | null> {
  const res = await db.query<KnowledgeSourceRecord>(
    `SELECT ${SOURCE_COLUMNS} FROM knowledge_sources WHERE source_id = $1`,
    [sourceId],
  );
  return res.rows[0] ?? null;
}

const CHUNK_COLUMNS = `
  c.chunk_id::text AS chunk_id, c.source_id::text AS source_id, c.section_path, c.content,
  c.content_sha256, c.sport_type, c.topic, c.injury_tag, c.evidence_level,
  c.chunk_order, c.updated_at::text AS updated_at
`;

export async function listChunksBySource(
  db: QueryExecutor,
  sourceId: string,
): Promise<ReadonlyArray<KnowledgeChunkRecord>> {
  const res = await db.query<KnowledgeChunkRecord>(
    `SELECT ${CHUNK_COLUMNS} FROM knowledge_chunks c WHERE c.source_id = $1 ORDER BY c.chunk_order ASC`,
    [sourceId],
  );
  return res.rows;
}

export async function listActiveChunks(db: QueryExecutor): Promise<ReadonlyArray<KnowledgeChunkRecord>> {
  const res = await db.query<KnowledgeChunkRecord>(
    `SELECT ${CHUNK_COLUMNS} FROM knowledge_chunks c
      JOIN knowledge_sources s ON s.source_id = c.source_id
      WHERE s.status = 'active' ORDER BY s.imported_at ASC, c.chunk_order ASC`,
  );
  return res.rows;
}

export async function getChunkStatusMap(
  db: QueryExecutor,
  chunkIds: ReadonlyArray<string>,
): Promise<ReadonlyMap<string, ChunkLiveStatus>> {
  if (chunkIds.length === 0) return new Map();
  const res = await db.query<ChunkLiveStatus>(
    `SELECT c.chunk_id::text AS chunk_id, c.source_id::text AS source_id, s.status, s.title,
            c.section_path, c.evidence_level, s.doi, s.url
       FROM knowledge_chunks c JOIN knowledge_sources s ON s.source_id = c.source_id
      WHERE c.chunk_id = ANY($1::uuid[])`,
    [[...chunkIds]],
  );
  return new Map(res.rows.map((r) => [r.chunk_id, r]));
}

export function toChunkInputs(
  parsed: ReadonlyArray<ParsedChunkInput>,
  facets: { readonly sportType: string; readonly topic: string; readonly injuryTag: string },
): ReadonlyArray<KnowledgeChunkInput> {
  return parsed.map((chunk, index) => ({
    sectionPath: chunk.sectionPath,
    content: chunk.content,
    sportType: facets.sportType,
    topic: facets.topic,
    injuryTag: facets.injuryTag,
    chunkOrder: index,
  }));
}
