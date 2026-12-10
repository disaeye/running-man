import type pg from "pg";
import { formatVectorLiteral } from "./knowledge-vectors.js";
import { withTransaction, type QueryExecutor } from "./pg.js";
import { acquireAthleteSharedLock, assertNotDeleted } from "./tombstone.js";
import { StoreConflictError, StoreNotFoundError, StoreValidationError } from "./types.js";

export type MemoryType = "standing_profile" | "experience_note";
export type MemoryCategory = "general" | "injury_history" | "training_preference" | "recovery_pattern" | "race_goal";
export type MemoryStatus = "active" | "proposed" | "archived";
export type MemoryAuthor = "user" | "agent";

export interface UserMemoryRecord {
  readonly id: string;
  readonly athlete_id: string;
  readonly memory_type: MemoryType;
  readonly category: MemoryCategory;
  readonly content: string;
  readonly status: MemoryStatus;
  readonly author: MemoryAuthor;
  readonly source_session_id: string | null;
  readonly version: number;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface RetrievedMemoryHit extends UserMemoryRecord {
  readonly score: number;
}

const MEMORY_COLS = `
  m.id::text AS id, m.athlete_id::text AS athlete_id, m.memory_type, m.category,
  m.content, m.status, m.author, m.source_session_id::text AS source_session_id,
  m.version, m.created_at::text AS created_at, m.updated_at::text AS updated_at
`;

export async function listUserMemories(
  db: QueryExecutor,
  athleteId: string,
  opts: { readonly includeProposed?: boolean; readonly limit?: number } = {},
): Promise<ReadonlyArray<UserMemoryRecord>> {
  await assertNotDeleted(db, athleteId);
  const statuses: MemoryStatus[] = opts.includeProposed ?? true ? ["active", "proposed"] : ["active"];
  const res = await db.query<UserMemoryRecord>(
    `SELECT ${MEMORY_COLS} FROM user_memories m
      WHERE m.athlete_id = $1 AND m.status = ANY($2::text[])
      ORDER BY m.updated_at DESC LIMIT $3`,
    [athleteId, statuses, opts.limit ?? 60],
  );
  return res.rows;
}

export async function createUserMemory(
  pool: pg.Pool,
  input: {
    readonly athleteId: string;
    readonly memoryType: MemoryType;
    readonly category: MemoryCategory;
    readonly content: string;
    readonly author: MemoryAuthor;
    readonly status?: MemoryStatus;
    readonly sourceSessionId?: string | null;
  },
): Promise<UserMemoryRecord> {
  const clean = input.content.trim();
  if (!clean) throw new StoreValidationError("Memory content cannot be empty");
  // I7 storage guard: agent-authored standing_profile notes are strictly proposals until confirmed by the user.
  const effectiveStatus: MemoryStatus =
    input.author === "agent" && input.memoryType === "standing_profile" ? "proposed" : (input.status ?? "active");
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, input.athleteId);
    await assertNotDeleted(client, input.athleteId);
    const res = await client.query<UserMemoryRecord>(
      `INSERT INTO user_memories (athlete_id, memory_type, category, content, status, author, source_session_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${MEMORY_COLS.replaceAll("m.", "")}`,
      [input.athleteId, input.memoryType, input.category, clean, effectiveStatus, input.author, input.sourceSessionId ?? null],
    );
    const row = res.rows[0];
    if (!row) throw new Error("Failed to insert user_memories row");
    return row;
  });
}

async function applyMemoryPatch(
  client: QueryExecutor,
  athleteId: string,
  memoryId: string,
  patch: { readonly content?: string; readonly category?: MemoryCategory; readonly status?: MemoryStatus; readonly expectedVersion?: number },
): Promise<UserMemoryRecord> {
  const curRes = await client.query<UserMemoryRecord>(
    `SELECT ${MEMORY_COLS} FROM user_memories m WHERE m.id = $1 AND m.athlete_id = $2 FOR UPDATE`,
    [memoryId, athleteId],
  );
  const cur = curRes.rows[0];
  if (!cur) throw new StoreNotFoundError(`Memory ${memoryId} not found`);
  if (patch.expectedVersion !== undefined && cur.version !== patch.expectedVersion) {
    throw new StoreConflictError(`Memory version conflict: expected ${patch.expectedVersion}, got ${cur.version}`);
  }
  const nextContent = patch.content !== undefined ? patch.content.trim() : cur.content;
  if (!nextContent) throw new StoreValidationError("Memory content cannot be empty");
  const upRes = await client.query<UserMemoryRecord>(
    `UPDATE user_memories
        SET content = $3, category = $4, status = $5, author = 'user', version = version + 1, updated_at = now()
      WHERE id = $1 AND athlete_id = $2
     RETURNING ${MEMORY_COLS.replaceAll("m.", "")}`,
    [memoryId, athleteId, nextContent, patch.category ?? cur.category, patch.status ?? cur.status],
  );
  return upRes.rows[0] ?? cur;
}

export async function updateUserMemory(
  pool: pg.Pool,
  athleteId: string,
  memoryId: string,
  patch: { readonly content?: string; readonly category?: MemoryCategory; readonly status?: MemoryStatus; readonly expectedVersion?: number },
): Promise<UserMemoryRecord> {
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, athleteId);
    await assertNotDeleted(client, athleteId);
    return applyMemoryPatch(client, athleteId, memoryId, patch);
  });
}

export async function updateAgentExperienceNote(
  pool: pg.Pool,
  athleteId: string,
  memoryId: string,
  content: string,
): Promise<boolean> {
  const clean = content.trim();
  if (!clean) return false;
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, athleteId);
    await assertNotDeleted(client, athleteId);
    const res = await client.query(
      `UPDATE user_memories
          SET content = $3, version = version + 1, updated_at = now()
        WHERE id = $1 AND athlete_id = $2 AND author = 'agent' AND memory_type = 'experience_note'`,
      [memoryId, athleteId, clean],
    );
    return (res.rowCount ?? 0) > 0;
  });
}

export async function deleteUserMemory(pool: pg.Pool, athleteId: string, memoryId: string): Promise<void> {
  await withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, athleteId);
    await assertNotDeleted(client, athleteId);
    const res = await client.query("DELETE FROM user_memories WHERE id = $1 AND athlete_id = $2", [memoryId, athleteId]);
    if ((res.rowCount ?? 0) === 0) throw new StoreNotFoundError(`Memory ${memoryId} not found`);
  });
}

export async function upsertMemoryVector(
  pool: pg.Pool,
  input: {
    readonly memoryId: string;
    readonly athleteId: string;
    readonly providerId: string | null;
    readonly modelId: string;
    readonly embedding: ReadonlyArray<number>;
  },
): Promise<void> {
  await withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, input.athleteId);
    await assertNotDeleted(client, input.athleteId);
    await client.query(
      `INSERT INTO user_memory_vectors (memory_id, athlete_id, provider_id, model_id, dimensions, embedding, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6::vector, now())
       ON CONFLICT (memory_id) DO UPDATE SET
         provider_id = EXCLUDED.provider_id, model_id = EXCLUDED.model_id,
         dimensions = EXCLUDED.dimensions, embedding = EXCLUDED.embedding, updated_at = now()`,
      [input.memoryId, input.athleteId, input.providerId, input.modelId, input.embedding.length, formatVectorLiteral(input.embedding)],
    );
  });
}

interface RawMemoryScoreRow extends UserMemoryRecord {
  readonly kw_score: number;
  readonly vec_score: number;
}

export function rankMemoryRows(
  rows: ReadonlyArray<RawMemoryScoreRow>,
  hasVec: boolean,
  topK: number,
  nowMs = Date.now(),
): RetrievedMemoryHit[] {
  return rows
    .map((r) => {
      const base = hasVec && r.vec_score > 0 ? 0.7 * r.vec_score + 0.3 * r.kw_score : Math.max(0.05, r.kw_score);
      const ageDays = Math.max(0, (nowMs - (Date.parse(r.updated_at) || nowMs)) / 86_400_000);
      const decayed = base * Math.exp(-ageDays / 180);
      return { ...r, score: Math.round(decayed * 10_000) / 10_000 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

export async function retrieveRelevantMemories(
  db: QueryExecutor,
  athleteId: string,
  queryText: string,
  opts: { readonly queryEmbedding?: ReadonlyArray<number> | null; readonly modelId?: string; readonly topK?: number } = {},
): Promise<ReadonlyArray<RetrievedMemoryHit>> {
  await assertNotDeleted(db, athleteId);
  const vec = opts.queryEmbedding;
  const hasVec = Boolean(vec && vec.length > 0 && opts.modelId);
  if (hasVec && vec && opts.modelId) {
    const res = await db.query<RawMemoryScoreRow>(
      `SELECT ${MEMORY_COLS}, similarity(m.content, $2)::float8 AS kw_score,
              CASE WHEN v.model_id = $3 AND v.dimensions = $4
                   THEN GREATEST(0, 1 - (v.embedding <=> $5::vector))::float8 ELSE 0::float8 END AS vec_score
         FROM user_memories m LEFT JOIN user_memory_vectors v ON v.memory_id = m.id
        WHERE m.athlete_id = $1 AND m.status = 'active' LIMIT 40`,
      [athleteId, queryText, opts.modelId, vec.length, formatVectorLiteral(vec)],
    );
    return rankMemoryRows(res.rows, true, opts.topK ?? 5);
  }
  const res = await db.query<RawMemoryScoreRow>(
    `SELECT ${MEMORY_COLS}, similarity(m.content, $2)::float8 AS kw_score, 0::float8 AS vec_score
       FROM user_memories m WHERE m.athlete_id = $1 AND m.status = 'active'
      ORDER BY kw_score DESC, m.updated_at DESC LIMIT 40`,
    [athleteId, queryText],
  );
  return rankMemoryRows(res.rows, false, opts.topK ?? 5);
}
