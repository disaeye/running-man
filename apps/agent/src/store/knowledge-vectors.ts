import { randomUUID } from "node:crypto";
import type pg from "pg";
import { withTransaction, type QueryExecutor } from "./pg.js";
import { StoreConflictError, StoreValidationError } from "./types.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_VECTOR_TABLE_RE = /^knowledge_vec_[0-9a-f]{32}$/;

export interface EmbeddingProfileRecord {
  readonly profile_id: string;
  readonly provider_id: string | null;
  readonly model_id: string;
  readonly dimensions: number;
  readonly vector_table: string;
  readonly vector_count: number;
  readonly created_at: string;
  readonly is_active: boolean;
}

export function vectorTableName(profileId: string): string {
  if (!UUID_RE.test(profileId)) throw new StoreValidationError(`Invalid profile UUID: ${profileId}`);
  const table = `knowledge_vec_${profileId.replaceAll("-", "").toLowerCase()}`;
  return assertSafeVectorTable(table);
}

export function assertSafeVectorTable(tableName: string): string {
  if (!SAFE_VECTOR_TABLE_RE.test(tableName)) throw new StoreValidationError(`Unsafe vector table: ${tableName}`);
  return tableName;
}

export function formatVectorLiteral(vec: ReadonlyArray<number>): string {
  if (vec.length === 0 || vec.some((n) => typeof n !== "number" || !Number.isFinite(n))) {
    throw new StoreValidationError("Embedding vector must contain finite numbers");
  }
  return `[${vec.join(",")}]`;
}

const PROFILE_SELECT = `
  p.profile_id::text AS profile_id, p.provider_id::text AS provider_id, p.model_id,
  p.dimensions, p.vector_table, p.vector_count, p.created_at::text AS created_at,
  (ap.profile_id = p.profile_id) AS is_active
  FROM knowledge_embedding_profiles p
  LEFT JOIN knowledge_active_profile ap ON ap.singleton_id = 1
`;

export async function getActiveEmbeddingProfile(db: QueryExecutor): Promise<EmbeddingProfileRecord | null> {
  const res = await db.query<EmbeddingProfileRecord>(
    `SELECT ${PROFILE_SELECT} WHERE ap.singleton_id = 1 LIMIT 1`,
  );
  return res.rows[0] ?? null;
}

export async function listEmbeddingProfiles(db: QueryExecutor): Promise<ReadonlyArray<EmbeddingProfileRecord>> {
  const res = await db.query<EmbeddingProfileRecord>(
    `SELECT ${PROFILE_SELECT} ORDER BY p.created_at DESC`,
  );
  return res.rows;
}

export async function createShadowProfile(
  pool: pg.Pool,
  input: { readonly providerId: string | null; readonly modelId: string; readonly dimensions: number },
): Promise<EmbeddingProfileRecord> {
  const dims = Math.trunc(input.dimensions);
  if (!Number.isInteger(dims) || dims < 1 || dims > 4096) {
    throw new StoreValidationError(`Embedding dimensions must be 1..4096, got ${input.dimensions}`);
  }
  const profileId = randomUUID();
  const table = vectorTableName(profileId);
  return withTransaction(pool, async (client) => {
    const res = await client.query<Omit<EmbeddingProfileRecord, "is_active">>(
      `INSERT INTO knowledge_embedding_profiles (profile_id, provider_id, model_id, dimensions, vector_table, vector_count)
       VALUES ($1, $2, $3, $4, $5, 0)
       RETURNING profile_id::text AS profile_id, provider_id::text AS provider_id, model_id, dimensions, vector_table, vector_count, created_at::text AS created_at`,
      [profileId, input.providerId, input.modelId, dims, table],
    );
    await client.query(`CREATE TABLE IF NOT EXISTS ${table} (chunk_id UUID PRIMARY KEY REFERENCES knowledge_chunks(chunk_id) ON DELETE CASCADE, embedding vector(${dims}) NOT NULL)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_${table}_hnsw ON ${table} USING hnsw (embedding vector_cosine_ops)`);
    const row = res.rows[0];
    if (!row) throw new Error("Failed to insert embedding profile");
    return { ...row, is_active: false };
  });
}

export async function upsertChunkVectors(
  db: QueryExecutor,
  profileId: string,
  vectorTable: string,
  rows: ReadonlyArray<{ readonly chunkId: string; readonly embedding: ReadonlyArray<number> }>,
): Promise<number> {
  const table = assertSafeVectorTable(vectorTable);
  for (const row of rows) {
    await db.query(
      `INSERT INTO ${table} (chunk_id, embedding) VALUES ($1, $2::vector)
       ON CONFLICT (chunk_id) DO UPDATE SET embedding = EXCLUDED.embedding`,
      [row.chunkId, formatVectorLiteral(row.embedding)],
    );
  }
  const countRes = await db.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM ${table}`);
  const total = Number.parseInt(countRes.rows[0]?.count ?? "0", 10);
  await db.query("UPDATE knowledge_embedding_profiles SET vector_count = $2 WHERE profile_id = $1", [profileId, total]);
  return total;
}

export async function activateEmbeddingProfile(
  pool: pg.Pool,
  profileId: string,
  expectedCount: number,
  activatedBy: string,
): Promise<EmbeddingProfileRecord> {
  return withTransaction(pool, async (client) => {
    const profRes = await client.query<EmbeddingProfileRecord>(`SELECT ${PROFILE_SELECT} WHERE p.profile_id = $1`, [profileId]);
    const prof = profRes.rows[0];
    if (!prof) throw new StoreValidationError(`Unknown embedding profile: ${profileId}`);
    const table = assertSafeVectorTable(prof.vector_table);
    const cnt = await client.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM ${table}`);
    const actual = Number.parseInt(cnt.rows[0]?.count ?? "0", 10);
    if (actual !== expectedCount) {
      throw new StoreConflictError(`Vector count mismatch before activation: expected ${expectedCount}, got ${actual}`);
    }
    await client.query("UPDATE knowledge_embedding_profiles SET vector_count = $2 WHERE profile_id = $1", [profileId, actual]);
    await client.query(
      `INSERT INTO knowledge_active_profile (singleton_id, profile_id, activated_at, activated_by) VALUES (1, $1, now(), $2)
       ON CONFLICT (singleton_id) DO UPDATE SET profile_id = EXCLUDED.profile_id, activated_at = now(), activated_by = EXCLUDED.activated_by`,
      [profileId, activatedBy],
    );
    return { ...prof, vector_count: actual, is_active: true };
  });
}
