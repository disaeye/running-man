import { randomUUID } from "node:crypto";
import type pg from "pg";
import type { MessageRecord, RunRecord, SessionRecord } from "../../src/store/types.js";
import { ok, type InMemoryDbState } from "./mock-pg.js";

function isLeaseActive(s: (SessionRecord & { lock_expires_ms?: number | null }) | undefined): boolean {
  return Boolean(s && s.lock_owner !== null && s.lock_expires_ms && s.lock_expires_ms > Date.now());
}

function handleRecoverySql(state: InMemoryDbState, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  if (sql.includes("AS lease_active FROM agent_sessions WHERE id = $1")) {
    const s = state.sessions.get(String(values[0]));
    return ok([{ lease_active: isLeaseActive(s) }]);
  }
  if (sql.startsWith("UPDATE agent_sessions SET lock_owner = NULL, lock_expires_at = NULL, active_run_id = NULL WHERE active_run_id = $1")) {
    for (const [id, s] of state.sessions) {
      if (s.active_run_id === values[0] && !isLeaseActive(s)) {
        state.sessions.set(id, { ...s, lock_owner: null, lock_expires_at: null, lock_expires_ms: null, active_run_id: null });
      }
    }
    return ok([], 1);
  }
  if (sql.startsWith("UPDATE agent_sessions SET lock_owner = NULL, lock_expires_at = NULL, active_run_id = NULL WHERE id = ANY($1::uuid[])")) {
    const ids = new Set(values[0] as string[]);
    for (const [id, s] of state.sessions) {
      if (ids.has(id)) {
        state.sessions.set(id, { ...s, lock_owner: null, lock_expires_at: null, lock_expires_ms: null, active_run_id: null });
      }
    }
    return ok([], ids.size);
  }
  return null;
}

function handleSessionSql(state: InMemoryDbState, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  const recovery = handleRecoverySql(state, sql, values);
  if (recovery) return recovery;
  const v0 = values[0];
  if (sql.startsWith("INSERT INTO agent_sessions")) {
    const row: SessionRecord = {
      id: randomUUID(), athlete_id: String(v0), title: typeof values[1] === "string" ? values[1] : "", status: "active",
      active_run_id: null, lock_owner: null, lock_epoch: 0, lock_expires_at: null, context_summary: null,
      last_compacted_msg_id: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    state.sessions.set(row.id, row);
    return ok([row]);
  }
  if (sql.includes("FROM agent_sessions WHERE athlete_id = $1 ORDER")) {
    return ok([...state.sessions.values()].filter((s) => s.athlete_id === v0).slice(0, Number(values[1] ?? 30)));
  }
  if (sql.startsWith("SELECT id FROM agent_sessions WHERE id = $1 AND athlete_id = $2")) {
    const s = state.sessions.get(String(v0));
    return ok(s && s.athlete_id === values[1] ? [{ id: s.id }] : []);
  }
  if (sql.includes("FROM agent_sessions WHERE id = $1 AND athlete_id = $2")) {
    const s = state.sessions.get(String(v0));
    return ok(s && s.athlete_id === values[1] ? [s] : []);
  }
  if (sql.startsWith("UPDATE agent_sessions SET lock_owner = $1")) {
    const [owner, id, athleteId, leaseMs] = values as [string, string, string, string];
    const s = state.sessions.get(id);
    const now = Date.now();
    if (!s || s.athlete_id !== athleteId) return ok([]);
    const expired = !s.lock_expires_ms || s.lock_expires_ms < now;
    if (s.lock_owner !== null && !expired && s.lock_owner !== owner) return ok([]);
    const updated = {
      ...s, lock_owner: owner, lock_epoch: s.lock_epoch + 1,
      lock_expires_at: new Date(now + Number(leaseMs)).toISOString(), lock_expires_ms: now + Number(leaseMs),
      updated_at: new Date(now).toISOString(),
    };
    state.sessions.set(id, updated);
    return ok([updated]);
  }
  if (sql.startsWith("UPDATE agent_sessions SET lock_expires_at = clock_timestamp()")) {
    const [id, epoch, owner, leaseMs] = values as [string, number, string, string];
    const s = state.sessions.get(id);
    if (!s || s.lock_epoch !== epoch || s.lock_owner !== owner) return ok([], 0);
    const exp = Date.now() + Number(leaseMs);
    state.renewCalls += 1;
    state.sessions.set(id, { ...s, lock_expires_at: new Date(exp).toISOString(), lock_expires_ms: exp });
    return ok([], 1);
  }
  if (sql.startsWith("UPDATE agent_sessions SET lock_owner = NULL")) {
    const [id, epoch, owner] = values as [string, number, string];
    const s = state.sessions.get(id);
    if (!s || s.lock_epoch !== epoch || s.lock_owner !== owner) return ok([], 0);
    state.sessions.set(id, { ...s, lock_owner: null, lock_expires_at: null, lock_expires_ms: null, active_run_id: null });
    return ok([], 1);
  }
  if (sql.startsWith("UPDATE agent_sessions SET updated_at = clock_timestamp() WHERE id = $1 AND athlete_id = $2 AND lock_owner = $3 AND lock_epoch = $4")) {
    const [id, athleteId, owner, epoch] = values as [string, string, string, number];
    const s = state.sessions.get(id);
    const valid = Boolean(s && s.athlete_id === athleteId && s.lock_owner === owner && s.lock_epoch === epoch && s.lock_expires_ms && s.lock_expires_ms > Date.now());
    return ok([], valid ? 1 : 0);
  }
  if (sql.startsWith("UPDATE agent_sessions SET active_run_id")) {
    const s = state.sessions.get(String(v0));
    if (s) state.sessions.set(String(v0), { ...s, active_run_id: String(values[1]), title: s.title || String(values[2]) });
    return ok([], s ? 1 : 0);
  }
  if (sql.startsWith("UPDATE agent_sessions SET context_summary = $3")) {
    const s = state.sessions.get(String(v0));
    if (!s || s.athlete_id !== values[1]) return ok([], 0);
    state.sessions.set(s.id, { ...s, context_summary: String(values[2]), last_compacted_msg_id: String(values[3]), updated_at: new Date().toISOString() });
    return ok([], 1);
  }
  return null;
}

export function execSessionOrMessageSql(
  state: InMemoryDbState,
  sql: string,
  values: unknown[],
): pg.QueryResult<pg.QueryResultRow> | null {
  const sessRes = handleSessionSql(state, sql, values);
  if (sessRes) return sessRes;
  if (sql.includes("FROM agent_messages WHERE athlete_id = $1 AND client_message_id = $2")) {
    const hit = state.messages.find((m) => m.athlete_id === values[0] && m.client_message_id === values[1]);
    return ok(hit ? [hit] : []);
  }
  if (sql.includes("FROM agent_messages WHERE session_id = $1 AND athlete_id = $2 AND client_message_id = $3")) {
    const hit = state.messages.find((m) => m.session_id === values[0] && m.athlete_id === values[1] && m.client_message_id === values[2]);
    return ok(hit ? [hit] : []);
  }
  if (sql.includes("FROM agent_messages WHERE session_id = $1 AND run_id = $2 AND role = 'assistant'")) {
    const hit = state.messages.find((m) => m.session_id === values[0] && m.run_id === values[1] && m.role === "assistant");
    return ok(hit ? [hit] : []);
  }
  if (sql.includes("FROM agent_messages WHERE session_id = $1 AND athlete_id = $2 ORDER BY created_at")) {
    return ok(state.messages.filter((m) => m.session_id === values[0] && m.athlete_id === values[1]));
  }
  if (sql.startsWith("INSERT INTO agent_messages")) {
    const isAsst = sql.includes("'assistant'");
    const row: MessageRecord = isAsst
      ? { id: String(values[0]), session_id: String(values[1]), athlete_id: String(values[2]), role: "assistant", client_message_id: null, request_digest: null, run_id: typeof values[3] === "string" ? values[3] : null, content_text: String(values[4]), ui_cards_json: JSON.parse(String(values[5])) as MessageRecord["ui_cards_json"], status: values[6] as MessageRecord["status"], created_at: new Date().toISOString() }
      : { id: randomUUID(), session_id: String(values[0]), athlete_id: String(values[1]), role: "user", client_message_id: String(values[2]), request_digest: String(values[3]), run_id: String(values[4]), content_text: String(values[5]), ui_cards_json: [], status: "accepted", created_at: new Date().toISOString() };
    state.messages.push(row);
    return ok([row]);
  }
  if (sql.startsWith("UPDATE agent_messages SET status = 'failed' WHERE run_id = ANY($1::uuid[])")) {
    const ids = new Set(values[0] as string[]);
    state.messages = state.messages.map((m) =>
      m.run_id && ids.has(m.run_id) && (m.status === "accepted" || m.status === "streaming") ? { ...m, status: "failed" } : m,
    );
    return ok([], ids.size);
  }
  if (sql.startsWith("UPDATE agent_messages SET status = $2")) {
    state.messages = state.messages.map((m) => (m.id === values[0] ? { ...m, status: values[1] as MessageRecord["status"] } : m));
    return ok([], 1);
  }
  return execRunSql(state, sql, values);
}

function execRunSql(state: InMemoryDbState, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  if (sql.startsWith("UPDATE agent_runs SET status = 'failed'")) {
    const recovered: Array<{ id: string; session_id: string }> = [];
    for (const [id, r] of state.runs) {
      if (r.status === "queued" || r.status === "accepted" || r.status === "running") {
        state.runs.set(id, { ...r, status: "failed", error_code: "TRANSIENT", error_summary: "Process restarted before run completed", finished_at: new Date().toISOString() });
        recovered.push({ id, session_id: r.session_id });
      }
    }
    return ok(recovered);
  }
  if (sql.startsWith("INSERT INTO agent_runs")) {
    const run: RunRecord = {
      id: String(values[0]), session_id: String(values[1]), athlete_id: String(values[2]),
      trigger_type: "chat", client_message_id: String(values[3]), status: "running",
      provider_name: null, model_id: null, route_kind: "chat", trace_id: null, tool_names: [],
      input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cost_usd: 0, tool_calls_count: 0,
      latency_ms: null, skill_name: null, guardrail_action: null, guardrail_category: null,
      error_code: null, error_summary: null, started_at: new Date().toISOString(), finished_at: null,
    };
    state.runs.set(run.id, run);
    return ok([run]);
  }
  if (sql.startsWith("UPDATE agent_runs SET status = $2, provider_name = $3")) {
    const r = state.runs.get(String(values[0]));
    if (r) {
      state.runs.set(r.id, {
        ...r, status: values[1] as RunRecord["status"], provider_name: values[2] as string | null,
        model_id: values[3] as string | null, route_kind: String(values[4]), trace_id: values[5] as string | null,
        tool_names: values[6] as string[], input_tokens: Number(values[7]), output_tokens: Number(values[8]),
        cache_read_tokens: Number(values[9]), cost_usd: Number(values[10]), tool_calls_count: Number(values[11]),
        latency_ms: Number(values[12]), skill_name: values[14] as string | null,
        guardrail_action: values[16] as string | null, guardrail_category: values[17] as string | null,
        error_code: values[20] as string | null, error_summary: values[21] as string | null,
        finished_at: new Date().toISOString(),
      });
    }
    return ok([], r ? 1 : 0);
  }
  if (sql.startsWith("UPDATE agent_runs SET status = $2, error_code = $3")) {
    const r = state.runs.get(String(values[0]));
    if (r && (r.status === "running" || r.status === "queued" || r.status === "accepted")) {
      state.runs.set(r.id, {
        ...r, status: values[1] as RunRecord["status"], error_code: String(values[2]),
        error_summary: String(values[3]), latency_ms: Number(values[4]), finished_at: new Date().toISOString(),
      });
    }
    return ok([], r ? 1 : 0);
  }
  if (sql.includes("FROM agent_runs WHERE id = $1")) {
    const r = state.runs.get(String(values[0]));
    return ok(r ? [r] : []);
  }
  return null;
}
