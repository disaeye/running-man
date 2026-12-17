import { randomUUID } from "node:crypto";
import type pg from "pg";
import type { MemoryAuthor, MemoryCategory, MemoryStatus, MemoryType, UserMemoryRecord } from "../../src/store/memories.js";
import type { AgentTone, UserPreferencesRecord } from "../../src/store/preferences.js";
import type { AgentJobRecord, BackgroundJobStatus } from "../../src/store/queue.js";

export interface MemoryDbState {
  preferences: Map<string, UserPreferencesRecord>;
  memories: Map<string, UserMemoryRecord>;
  memoryVectors: Map<string, { memory_id: string; athlete_id: string; model_id: string; dimensions: number; embedding: number[] }>;
  jobs: Map<string, AgentJobRecord>;
}

export function createInitialMemoryState(): MemoryDbState {
  return { preferences: new Map(), memories: new Map(), memoryVectors: new Map(), jobs: new Map() };
}

export function cloneMemoryState(s: MemoryDbState): MemoryDbState {
  return {
    preferences: new Map([...s.preferences.entries()].map(([k, v]) => [k, { ...v, extra_constraints: [...v.extra_constraints] }])),
    memories: new Map([...s.memories.entries()].map(([k, v]) => [k, { ...v }])),
    memoryVectors: new Map([...s.memoryVectors.entries()].map(([k, v]) => [k, { ...v, embedding: [...v.embedding] }])),
    jobs: new Map([...s.jobs.entries()].map(([k, v]) => [k, { ...v, payload_json: { ...v.payload_json } }])),
  };
}

function ok(rows: unknown[], rowCount?: number): pg.QueryResult<pg.QueryResultRow> {
  return { rows: rows as pg.QueryResultRow[], rowCount: rowCount ?? rows.length, command: "", oid: 0, fields: [] };
}

function asStr(val: unknown): string {
  return typeof val === "string" ? val : "";
}

function bigrams(text: string): Set<string> {
  const clean = text.toLowerCase().replace(/\s+/g, "");
  const out = new Set<string>();
  for (let i = 0; i < clean.length - 1; i += 1) out.add(clean.slice(i, i + 2));
  return out;
}

function sim(text: string, query: string): number {
  const a = bigrams(text), b = bigrams(query);
  if (a.size === 0 || b.size === 0) return text.toLowerCase().includes(query.toLowerCase()) ? 0.5 : 0;
  let hits = 0;
  for (const g of b) if (a.has(g)) hits += 1;
  return hits / Math.max(b.size, 1);
}

function cosine(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const va = a[i] ?? 0, vb = b[i] ?? 0;
    dot += va * vb; na += va * va; nb += vb * vb;
  }
  return na > 0 && nb > 0 ? Math.max(0, dot / (Math.sqrt(na) * Math.sqrt(nb))) : 0;
}

function handleDeleteAndPrefsSql(m: MemoryDbState, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  const aId = asStr(values[0]);
  if (sql.startsWith("DELETE FROM user_memory_vectors WHERE athlete_id = $1")) {
    let n = 0;
    for (const [k, v] of m.memoryVectors) if (v.athlete_id === aId) { m.memoryVectors.delete(k); n += 1; }
    return ok([], n);
  }
  if (sql.startsWith("DELETE FROM user_memories WHERE athlete_id = $1")) {
    let n = 0;
    for (const [k, r] of m.memories) if (r.athlete_id === aId) { m.memories.delete(k); n += 1; }
    return ok([], n);
  }
  if (sql.startsWith("DELETE FROM user_preferences WHERE athlete_id = $1")) {
    return ok([], m.preferences.delete(aId) ? 1 : 0);
  }
  if (sql.startsWith("DELETE FROM agent_background_jobs WHERE athlete_id = $1")) {
    let n = 0;
    for (const [k, j] of m.jobs) if (j.athlete_id === aId) { m.jobs.delete(k); n += 1; }
    return ok([], n);
  }
  if (sql.includes("FROM user_preferences WHERE athlete_id = $1")) {
    const p = m.preferences.get(aId);
    return ok(p ? [p] : []);
  }
  if (sql.startsWith("INSERT INTO user_preferences")) {
    const row: UserPreferencesRecord = {
      athlete_id: aId, agent_tone: asStr(values[1]) as AgentTone,
      extra_constraints: JSON.parse(asStr(values[2])) as string[],
      version: Number(values[3]), updated_by: "user", updated_at: new Date().toISOString(),
    };
    m.preferences.set(aId, row);
    return ok([row]);
  }
  return null;
}

function handleMemoriesSql(m: MemoryDbState, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  if (sql.includes("FROM user_memories m WHERE m.athlete_id = $1 AND m.status = ANY")) {
    const allowed = new Set(values[1] as string[]);
    const rows = [...m.memories.values()].filter((r) => r.athlete_id === values[0] && allowed.has(r.status)).slice(0, Number(values[2] ?? 60));
    return ok(rows);
  }
  if (sql.includes("FROM user_memories m WHERE m.id = $1 AND m.athlete_id = $2")) {
    const r = m.memories.get(asStr(values[0]));
    return ok(r && r.athlete_id === values[1] ? [r] : []);
  }
  if (sql.startsWith("INSERT INTO user_memories")) {
    const row: UserMemoryRecord = {
      id: randomUUID(), athlete_id: asStr(values[0]), memory_type: asStr(values[1]) as MemoryType,
      category: asStr(values[2]) as MemoryCategory, content: asStr(values[3]), status: asStr(values[4]) as MemoryStatus,
      author: asStr(values[5]) as MemoryAuthor, source_session_id: typeof values[6] === "string" ? values[6] : null,
      version: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    m.memories.set(row.id, row);
    return ok([row]);
  }
  if (sql.startsWith("UPDATE user_memories SET content = $3, category = $4")) {
    const r = m.memories.get(asStr(values[0]));
    if (!r || r.athlete_id !== values[1]) return ok([]);
    const next: UserMemoryRecord = {
      ...r, content: asStr(values[2]), category: asStr(values[3]) as MemoryCategory,
      status: asStr(values[4]) as MemoryStatus, author: "user", version: r.version + 1, updated_at: new Date().toISOString(),
    };
    m.memories.set(next.id, next);
    return ok([next]);
  }
  if (sql.startsWith("UPDATE user_memories SET content = $3, version = version + 1")) {
    const r = m.memories.get(asStr(values[0]));
    if (!r || r.athlete_id !== values[1] || r.author !== "agent" || r.memory_type !== "experience_note") return ok([], 0);
    m.memories.set(r.id, { ...r, content: asStr(values[2]), version: r.version + 1, updated_at: new Date().toISOString() });
    return ok([], 1);
  }
  if (sql.startsWith("DELETE FROM user_memories WHERE id = $1 AND athlete_id = $2")) {
    const r = m.memories.get(asStr(values[0]));
    if (!r || r.athlete_id !== values[1]) return ok([], 0);
    m.memories.delete(r.id);
    return ok([], 1);
  }
  if (sql.startsWith("INSERT INTO user_memory_vectors")) {
    const memId = asStr(values[0]);
    m.memoryVectors.set(memId, {
      memory_id: memId, athlete_id: asStr(values[1]), model_id: asStr(values[3]),
      dimensions: Number(values[4]), embedding: JSON.parse(asStr(values[5])) as number[],
    });
    return ok([], 1);
  }
  if (sql.includes("FROM user_memories m") && sql.includes("AS kw_score")) {
    const q = asStr(values[1]), modelId = typeof values[2] === "string" ? values[2] : null;
    const qVec = typeof values[4] === "string" ? (JSON.parse(values[4]) as number[]) : null;
    const rows = [...m.memories.values()].filter((r) => r.athlete_id === values[0] && r.status === "active").map((r) => {
      const vecRow = m.memoryVectors.get(r.id);
      const vecScore = qVec && modelId && vecRow?.model_id === modelId && vecRow.dimensions === qVec.length ? cosine(vecRow.embedding, qVec) : 0;
      return { ...r, kw_score: sim(r.content, q), vec_score: vecScore };
    });
    return ok(rows);
  }
  return null;
}

function handleJobsSql(m: MemoryDbState, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  if (sql.startsWith("INSERT INTO agent_background_jobs")) {
    const jobName = asStr(values[0]);
    const athleteId = typeof values[1] === "string" ? values[1] : null;
    const dedupeKey = typeof values[5] === "string" ? values[5] : null;
    const conflict = [...m.jobs.values()].some((j) =>
      (dedupeKey !== null && j.job_name === jobName && j.dedupe_key === dedupeKey) ||
      (athleteId === null && dedupeKey === null && j.athlete_id === null && !j.dedupe_key && j.job_name === jobName && (j.status === "queued" || j.status === "running")),
    );
    if (conflict) return ok([]);
    const row: AgentJobRecord = {
      id: randomUUID(), job_name: jobName, athlete_id: athleteId,
      payload_json: JSON.parse(asStr(values[2])) as Record<string, unknown>, status: "queued",
      attempts: 0, max_attempts: Number(values[3] ?? 3),
      run_after: typeof values[4] === "string" ? values[4] : new Date().toISOString(),
      locked_at: null, locked_by: null, last_error: null, dedupe_key: dedupeKey,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    m.jobs.set(row.id, row);
    return ok([{ id: row.id }]);
  }
  if (sql.startsWith("UPDATE agent_background_jobs SET status = 'running'")) {
    const now = Date.now();
    const next = [...m.jobs.values()].find((j) => j.status === "queued" && (Date.parse(j.run_after) || 0) <= now);
    if (!next) return ok([]);
    const claimed: AgentJobRecord = { ...next, status: "running", attempts: next.attempts + 1, locked_at: new Date(now).toISOString(), locked_by: asStr(values[0]), updated_at: new Date(now).toISOString() };
    m.jobs.set(claimed.id, claimed);
    return ok([claimed]);
  }
  if (sql.startsWith("UPDATE agent_background_jobs SET status = 'completed', finished_at = now()")) {
    const j = m.jobs.get(asStr(values[0]));
    if (j) m.jobs.set(j.id, { ...j, status: "completed", finished_at: new Date().toISOString(), last_error: null, locked_at: null, locked_by: null, updated_at: new Date().toISOString() });
    return ok([], j ? 1 : 0);
  }
  if (sql.startsWith("UPDATE agent_background_jobs SET status = $2, last_error = $3")) {
    const j = m.jobs.get(asStr(values[0]));
    if (j) m.jobs.set(j.id, { ...j, status: asStr(values[1]) as BackgroundJobStatus, finished_at: new Date().toISOString(), last_error: typeof values[2] === "string" ? values[2] : null, locked_at: null, locked_by: null, updated_at: new Date().toISOString() });
    return ok([], j ? 1 : 0);
  }
  if (sql.startsWith("UPDATE agent_background_jobs SET status = 'queued', run_after")) {
    const j = m.jobs.get(asStr(values[0]));
    if (j) m.jobs.set(j.id, { ...j, status: "queued", run_after: asStr(values[1]), last_error: asStr(values[2]), finished_at: null, locked_at: null, locked_by: null, updated_at: new Date().toISOString() });
    return ok([], j ? 1 : 0);
  }
  if (sql.startsWith("UPDATE agent_background_jobs SET status = 'failed'")) {
    const j = m.jobs.get(asStr(values[0]));
    if (j) m.jobs.set(j.id, { ...j, status: "failed", finished_at: new Date().toISOString(), last_error: asStr(values[1]), locked_at: null, locked_by: null, updated_at: new Date().toISOString() });
    return ok([], j ? 1 : 0);
  }
  if (sql.startsWith("UPDATE agent_background_jobs SET status = 'queued', attempts = 0")) {
    const j = m.jobs.get(asStr(values[0]));
    if (!j || (j.status !== "failed" && j.status !== "cancelled")) return ok([], 0);
    const conflict = j.athlete_id === null && !j.dedupe_key && [...m.jobs.values()].some(
      (o) => o.id !== j.id && o.athlete_id === null && !o.dedupe_key && o.job_name === j.job_name && (o.status === "queued" || o.status === "running"),
    );
    if (conflict) throw Object.assign(new Error("duplicate pending singleton job"), { code: "23505" });
    m.jobs.set(j.id, { ...j, status: "queued", attempts: 0, run_after: new Date().toISOString(), last_error: null, finished_at: null, updated_at: new Date().toISOString() });
    return ok([], 1);
  }
  if (sql.includes("FROM agent_background_jobs ORDER BY created_at DESC")) {
    return ok([...m.jobs.values()].reverse().slice(0, Number(values[0] ?? 40)));
  }
  return null;
}

export function execMemorySql(m: MemoryDbState, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  return handleDeleteAndPrefsSql(m, sql, values) ?? handleMemoriesSql(m, sql, values) ?? handleJobsSql(m, sql, values);
}
