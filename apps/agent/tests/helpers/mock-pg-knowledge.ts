import { createHash, randomUUID } from "node:crypto";
import type pg from "pg";
import type { KnowledgeChunkRecord, KnowledgeSourceRecord } from "../../src/store/knowledge.js";
import type { EmbeddingProfileRecord } from "../../src/store/knowledge-vectors.js";

export interface KnowledgeDbState {
  sources: Map<string, KnowledgeSourceRecord>;
  chunks: Map<string, KnowledgeChunkRecord>;
  profiles: Map<string, Omit<EmbeddingProfileRecord, "is_active">>;
  activeProfileId: string | null;
  vectorTables: Map<string, Map<string, number[]>>;
}

export function createInitialKnowledgeState(): KnowledgeDbState {
  return { sources: new Map(), chunks: new Map(), profiles: new Map(), activeProfileId: null, vectorTables: new Map() };
}

export function cloneKnowledgeState(k: KnowledgeDbState): KnowledgeDbState {
  return {
    sources: new Map([...k.sources.entries()].map(([id, s]) => [id, { ...s }])),
    chunks: new Map([...k.chunks.entries()].map(([id, c]) => [id, { ...c }])),
    profiles: new Map([...k.profiles.entries()].map(([id, p]) => [id, { ...p }])),
    activeProfileId: k.activeProfileId,
    vectorTables: new Map([...k.vectorTables.entries()].map(([t, m]) => [t, new Map([...m.entries()].map(([c, v]) => [c, [...v]]))])),
  };
}

function ok(rows: unknown[], rowCount?: number): pg.QueryResult<pg.QueryResultRow> {
  return { rows: rows as pg.QueryResultRow[], rowCount: rowCount ?? rows.length, command: "", oid: 0, fields: [] };
}

function ngrams(text: string): Set<string> {
  const clean = text.toLowerCase().replace(/\s+/g, "");
  const out = new Set<string>();
  for (let i = 0; i < clean.length - 1; i += 1) out.add(clean.slice(i, i + 2));
  return out;
}

function textSim(text: string, query: string): number {
  const a = ngrams(text);
  const b = ngrams(query);
  if (a.size === 0 || b.size === 0) return text.toLowerCase().includes(query.toLowerCase()) ? 0.5 : 0;
  let hit = 0;
  for (const g of b) if (a.has(g)) hit += 1;
  return hit / Math.max(b.size, 1);
}

function cosineSim(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const va = a[i] ?? 0, vb = b[i] ?? 0;
    dot += va * vb; na += va * va; nb += vb * vb;
  }
  return na > 0 && nb > 0 ? Math.max(0, dot / (Math.sqrt(na) * Math.sqrt(nb))) : 0;
}

function asStr(val: unknown): string {
  return typeof val === "string" ? val : "";
}

function matchesSearchFilters(chunk: KnowledgeChunkRecord, sql: string, values: unknown[]): boolean {
  const params = values.slice(2);
  let idx = 0;
  if (sql.includes("c.sport_type IN")) {
    const target = asStr(params[idx++]);
    if (chunk.sport_type !== target && chunk.sport_type !== "general") return false;
  } else if (sql.includes("c.sport_type =")) {
    if (chunk.sport_type !== asStr(params[idx++])) return false;
  }
  if (sql.includes("c.topic =")) {
    if (chunk.topic !== asStr(params[idx++])) return false;
  }
  if (sql.includes("c.injury_tag IN")) {
    const target = asStr(params[idx++]);
    if (chunk.injury_tag !== target && chunk.injury_tag !== "none") return false;
  } else if (sql.includes("c.injury_tag =")) {
    if (chunk.injury_tag !== asStr(params[idx++])) return false;
  }
  if (sql.includes("c.evidence_level <=")) {
    if (chunk.evidence_level > Number(params[idx++] ?? 3)) return false;
  }
  return true;
}

function handleSourceAndChunkSql(k: KnowledgeDbState, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  if (sql.includes("FROM knowledge_sources ORDER BY imported_at DESC")) {
    return ok([...k.sources.values()].sort((a, b) => b.imported_at.localeCompare(a.imported_at)));
  }
  if (sql.startsWith("INSERT INTO knowledge_sources")) {
    const slug = String(values[0]);
    const existing = [...k.sources.values()].find((s) => s.slug === slug);
    const row: KnowledgeSourceRecord = existing
      ? { ...existing, title: String(values[1]), url: String(values[2]), doi: String(values[3]), license_note: String(values[4]), evidence_level: Number(values[5]), imported_by: String(values[6]) }
      : { source_id: randomUUID(), slug, title: String(values[1]), url: String(values[2]), doi: String(values[3]), license_note: String(values[4]), evidence_level: Number(values[5]), status: "active", imported_by: String(values[6]), imported_at: new Date().toISOString(), withdrawn_at: null };
    k.sources.set(row.source_id, row);
    return ok([{ source_id: row.source_id }]);
  }
  if (sql.startsWith("SELECT chunk_id::text AS chunk_id, content_sha256 FROM knowledge_chunks")) {
    const row = [...k.chunks.values()].find((c) => c.source_id === values[0] && c.section_path === values[1]);
    return ok(row ? [{ chunk_id: row.chunk_id, content_sha256: row.content_sha256 }] : []);
  }
  if (sql.startsWith("INSERT INTO knowledge_chunks")) {
    const sourceId = String(values[0]), sectionPath = String(values[1]), content = String(values[2]);
    const existing = [...k.chunks.values()].find((c) => c.source_id === sourceId && c.section_path === sectionPath);
    const id = existing?.chunk_id ?? randomUUID();
    const row: KnowledgeChunkRecord = {
      chunk_id: id, source_id: sourceId, section_path: sectionPath, content,
      content_sha256: typeof values[3] === "string" ? values[3] : createHash("sha256").update(content).digest("hex"),
      sport_type: String(values[4]), topic: String(values[5]), injury_tag: String(values[6]),
      evidence_level: Number(values[7]), chunk_order: Number(values[8]), updated_at: new Date().toISOString(),
    };
    k.chunks.set(id, row);
    return ok([], 1);
  }
  if (sql.startsWith("DELETE FROM knowledge_chunks WHERE source_id = $1")) {
    const kept = new Set(values[1] as string[]);
    let n = 0;
    for (const [id, c] of k.chunks) if (c.source_id === values[0] && !kept.has(c.section_path)) { k.chunks.delete(id); n += 1; }
    return ok([], n);
  }
  if (sql.startsWith("UPDATE knowledge_sources SET status = 'withdrawn'")) {
    const s = k.sources.get(String(values[0]));
    if (!s || s.status !== "active") return ok([], 0);
    k.sources.set(s.source_id, { ...s, status: "withdrawn", withdrawn_at: new Date().toISOString() });
    return ok([], 1);
  }
  return handleReadChunkSql(k, sql, values);
}

function handleReadChunkSql(k: KnowledgeDbState, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  if (sql.includes("FROM knowledge_sources WHERE source_id = $1")) {
    const s = k.sources.get(String(values[0]));
    return ok(s ? [s] : []);
  }
  if (sql.includes("FROM knowledge_chunks c WHERE c.source_id = $1")) {
    return ok([...k.chunks.values()].filter((c) => c.source_id === values[0]).sort((a, b) => a.chunk_order - b.chunk_order));
  }
  if (sql.includes("WHERE s.status = 'active' ORDER BY s.imported_at")) {
    return ok([...k.chunks.values()].filter((c) => k.sources.get(c.source_id)?.status === "active"));
  }
  if (sql.includes("WHERE c.chunk_id = ANY($1::uuid[])")) {
    const ids = new Set(values[0] as string[]);
    const rows = [...k.chunks.values()].filter((c) => ids.has(c.chunk_id)).map((c) => {
      const s = k.sources.get(c.source_id);
      return { chunk_id: c.chunk_id, source_id: c.source_id, status: s?.status ?? "withdrawn", title: s?.title ?? "", section_path: c.section_path, evidence_level: c.evidence_level, doi: s?.doi ?? "", url: s?.url ?? "" };
    });
    return ok(rows);
  }
  return handleProfileAndSearchSql(k, sql, values);
}

function handleProfileAndSearchSql(k: KnowledgeDbState, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  if (sql.includes("FROM knowledge_embedding_profiles p LEFT JOIN knowledge_active_profile")) {
    const toRec = (p: Omit<EmbeddingProfileRecord, "is_active">): EmbeddingProfileRecord => ({ ...p, is_active: p.profile_id === k.activeProfileId });
    if (sql.includes("WHERE ap.singleton_id = 1")) {
      const p = k.activeProfileId ? k.profiles.get(k.activeProfileId) : undefined;
      return ok(p ? [toRec(p)] : []);
    }
    if (sql.includes("WHERE p.profile_id = $1")) {
      const p = k.profiles.get(String(values[0]));
      return ok(p ? [toRec(p)] : []);
    }
    return ok([...k.profiles.values()].map(toRec));
  }
  if (sql.startsWith("INSERT INTO knowledge_embedding_profiles")) {
    const row = { profile_id: String(values[0]), provider_id: (values[1] as string | null) ?? null, model_id: String(values[2]), dimensions: Number(values[3]), vector_table: String(values[4]), vector_count: 0, created_at: new Date().toISOString() };
    k.profiles.set(row.profile_id, row);
    return ok([row]);
  }
  if (sql.startsWith("CREATE TABLE IF NOT EXISTS knowledge_vec_")) {
    const match = /knowledge_vec_[0-9a-f]{32}/.exec(sql);
    if (match && !k.vectorTables.has(match[0])) k.vectorTables.set(match[0], new Map());
    return ok([]);
  }
  if (sql.startsWith("CREATE INDEX IF NOT EXISTS idx_knowledge_vec_")) return ok([]);
  if (sql.startsWith("INSERT INTO knowledge_vec_")) {
    const t = /knowledge_vec_[0-9a-f]{32}/.exec(sql)?.[0] ?? "";
    const map = k.vectorTables.get(t) ?? new Map<string, number[]>();
    map.set(String(values[0]), JSON.parse(String(values[1])) as number[]);
    k.vectorTables.set(t, map);
    return ok([], 1);
  }
  if (sql.startsWith("SELECT COUNT(*)::text AS count FROM knowledge_vec_")) {
    const t = /knowledge_vec_[0-9a-f]{32}/.exec(sql)?.[0] ?? "";
    return ok([{ count: String(k.vectorTables.get(t)?.size ?? 0) }]);
  }
  if (sql.startsWith("UPDATE knowledge_embedding_profiles SET vector_count")) {
    const p = k.profiles.get(String(values[0]));
    if (p) k.profiles.set(p.profile_id, { ...p, vector_count: Number(values[1]) });
    return ok([], p ? 1 : 0);
  }
  if (sql.startsWith("INSERT INTO knowledge_active_profile")) {
    k.activeProfileId = String(values[0]);
    return ok([], 1);
  }
  return handleRecallSql(k, sql, values);
}

function handleRecallSql(k: KnowledgeDbState, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  const isKw = sql.includes("GREATEST(similarity(");
  const isVec = sql.includes("1 - (v.embedding <=> $1::vector)");
  if (!isKw && !isVec) return null;
  const vecMap = isVec ? k.vectorTables.get(/knowledge_vec_[0-9a-f]{32}/.exec(sql)?.[0] ?? "") : undefined;
  const queryVec = isVec ? (JSON.parse(String(values[0])) as number[]) : null;
  const queryText = isKw ? String(values[0]) : "";
  const limit = Number(values[1] ?? 20);
  const rows = [...k.chunks.values()]
    .filter((c) => k.sources.get(c.source_id)?.status === "active" && matchesSearchFilters(c, sql, values))
    .map((c) => {
      const s = k.sources.get(c.source_id)!;
      const score = isVec
        ? (vecMap?.get(c.chunk_id) && queryVec ? cosineSim(vecMap.get(c.chunk_id)!, queryVec) : 0)
        : Math.max(textSim(c.content, queryText), textSim(c.section_path, queryText));
      return { chunk_id: c.chunk_id, source_id: c.source_id, source_title: s.title, source_slug: s.slug, section_path: c.section_path, content: c.content, sport_type: c.sport_type, topic: c.topic, injury_tag: c.injury_tag, evidence_level: c.evidence_level, doi: s.doi, url: s.url, score };
    })
    .filter((r) => isVec ? Boolean(vecMap?.has(r.chunk_id)) : true)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return ok(rows);
}

export function execKnowledgeSql(k: KnowledgeDbState, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  return handleSourceAndChunkSql(k, sql, values);
}
