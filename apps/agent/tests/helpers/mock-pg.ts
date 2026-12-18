import type pg from "pg";
import type {
  AgentEvalRecord,
  InboundEventRecord,
  MessageRecord,
  ModelBindingRecord,
  ModelCapability,
  ModelPurpose,
  PlanDraftRecord,
  ProviderModelEntry,
  ProactiveDeliveryRecord,
  ProviderProtocol,
  RunRecord,
  RuntimeConfigRecord,
  SessionRecord,
} from "../../src/store/types.js";
import { execAdminAndEventSql } from "./mock-pg-admin.js";
import { execDraftSql } from "./mock-pg-drafts.js";
import { cloneKnowledgeState, createInitialKnowledgeState, execKnowledgeSql, type KnowledgeDbState } from "./mock-pg-knowledge.js";
import { cloneMemoryState, createInitialMemoryState, execMemorySql, type MemoryDbState } from "./mock-pg-memory.js";
import { execPhase3Sql } from "./mock-pg-phase3.js";
import { execSessionOrMessageSql } from "./mock-pg-sessions.js";

export interface StoredProviderRow {
  id: string;
  name: string;
  protocol: ProviderProtocol;
  base_url: string;
  encrypted_api_key: string;
  api_key_last4: string;
  capabilities: ModelCapability[];
  models?: ReadonlyArray<ProviderModelEntry>;
  input_cost_per_mtok: number | null;
  output_cost_per_mtok: number | null;
  cache_read_cost_per_mtok: number | null;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface InMemoryDbState {
  deletedAccounts: Set<string>;
  sessions: Map<string, SessionRecord & { lock_expires_ms?: number | null }>;
  messages: MessageRecord[];
  runs: Map<string, RunRecord>;
  events: Map<string, InboundEventRecord>;
  providers: Map<string, StoredProviderRow>;
  bindings: Map<ModelPurpose, ModelBindingRecord>;
  runtimeConfig: RuntimeConfigRecord;
  knowledge: KnowledgeDbState;
  memory: MemoryDbState;
  drafts: Map<string, PlanDraftRecord>;
  proactiveDeliveries: Map<string, ProactiveDeliveryRecord>;
  evals: Map<string, AgentEvalRecord>;
  notifications: Array<{ channel: string; payload: string }>;
  renewCalls: number;
}

export function ok(rows: unknown[], rowCount?: number): pg.QueryResult<pg.QueryResultRow> {
  return { rows: rows as pg.QueryResultRow[], rowCount: rowCount ?? rows.length, command: "", oid: 0, fields: [] };
}

function createInitialState(): InMemoryDbState {
  return {
    deletedAccounts: new Set(),
    sessions: new Map(),
    messages: [],
    runs: new Map(),
    events: new Map(),
    providers: new Map(),
    bindings: new Map(),
    runtimeConfig: {
      agent_enabled: true,
      default_daily_budget_tokens: 120_000,
      daily_cost_cap_usd: 3.0,
      max_tool_calls_per_turn: 6,
      q12_daily_window_days: 14,
      custom_redline_terms: [],
      budgets_json: {},
      pacing_json: {},
      updated_by_email: "system",
      updated_at: new Date().toISOString(),
    },
    knowledge: createInitialKnowledgeState(),
    memory: createInitialMemoryState(),
    drafts: new Map(),
    proactiveDeliveries: new Map(),
    evals: new Map(),
    notifications: [],
    renewCalls: 0,
  };
}

function cloneState(s: InMemoryDbState): InMemoryDbState {
  return {
    deletedAccounts: new Set(s.deletedAccounts),
    sessions: new Map([...s.sessions.entries()].map(([k, v]) => [k, { ...v }])),
    messages: s.messages.map((m) => ({ ...m })),
    runs: new Map([...s.runs.entries()].map(([k, v]) => [k, { ...v }])),
    events: new Map([...s.events.entries()].map(([k, v]) => [k, { ...v }])),
    providers: new Map([...s.providers.entries()].map(([k, v]) => [k, { ...v }])),
    bindings: new Map([...s.bindings.entries()].map(([k, v]) => [k, { ...v }])),
    runtimeConfig: { ...s.runtimeConfig, custom_redline_terms: [...s.runtimeConfig.custom_redline_terms] },
    knowledge: cloneKnowledgeState(s.knowledge),
    memory: cloneMemoryState(s.memory),
    drafts: new Map([...s.drafts.entries()].map(([k, v]) => [k, { ...v }])),
    proactiveDeliveries: new Map([...s.proactiveDeliveries.entries()].map(([k, v]) => [k, { ...v }])),
    evals: new Map([...s.evals.entries()].map(([k, v]) => [k, { ...v, dimensions_json: { ...v.dimensions_json } }])),
    notifications: s.notifications.map((n) => ({ ...n })),
    renewCalls: s.renewCalls,
  };
}

function execDeletionSql(
  state: InMemoryDbState,
  sql: string,
  values: unknown[],
): pg.QueryResult<pg.QueryResultRow> | null {
  const v0 = values[0];
  if (sql.includes("SELECT EXISTS(SELECT 1 FROM deleted_accounts")) {
    return ok([{ exists: state.deletedAccounts.has(String(v0)) }]);
  }
  if (sql.startsWith("INSERT INTO deleted_accounts")) {
    const id = String(v0);
    const inserted = !state.deletedAccounts.has(id);
    state.deletedAccounts.add(id);
    return ok([], inserted ? 1 : 0);
  }
  if (sql.startsWith("DELETE FROM agent_runs WHERE athlete_id")) {
    let n = 0;
    for (const [k, r] of state.runs) if (r.athlete_id === v0) { state.runs.delete(k); n += 1; }
    return ok([], n);
  }
  if (sql.startsWith("DELETE FROM agent_messages WHERE athlete_id")) {
    const before = state.messages.length;
    state.messages = state.messages.filter((m) => m.athlete_id !== v0);
    return ok([], before - state.messages.length);
  }
  if (sql.startsWith("DELETE FROM agent_sessions WHERE athlete_id")) {
    let n = 0;
    for (const [k, s] of state.sessions) if (s.athlete_id === v0) { state.sessions.delete(k); n += 1; }
    return ok([], n);
  }
  if (sql.startsWith("DELETE FROM inbound_events WHERE subject_id")) {
    let n = 0;
    for (const [k, e] of state.events) if (e.subject_id === v0) { state.events.delete(k); n += 1; }
    return ok([], n);
  }
  return null;
}

function execSql(state: InMemoryDbState, rawSql: string, values: unknown[] = []): pg.QueryResult<pg.QueryResultRow> {
  const sql = rawSql.replaceAll(/\s+/g, " ").trim();
  if (sql.startsWith("SELECT pg_notify")) {
    state.notifications.push({ channel: String(values[0]), payload: String(values[1]) });
    return ok([]);
  }
  if (sql.startsWith("BEGIN") || sql.startsWith("COMMIT") || sql.startsWith("ROLLBACK") || sql.includes("pg_advisory_xact_lock")) {
    return ok([]);
  }
  const res = execDeletionSql(state, sql, values) ?? execSessionOrMessageSql(state, sql, values) ?? execAdminAndEventSql(state, sql, values) ?? execDraftSql(state.drafts, sql, values) ?? execKnowledgeSql(state.knowledge, sql, values) ?? execMemorySql(state.memory, sql, values) ?? execPhase3Sql(state, sql, values);
  if (!res) {
    throw new Error(`Unsupported mock SQL: ${sql}`);
  }
  return res;
}

export function createMockPgPool(): { pool: pg.Pool; state: InMemoryDbState } {
  const state = createInitialState();
  const pool = {
    query: (text: string, values?: unknown[]) => Promise.resolve(execSql(state, text, values)),
    connect: () => {
      let txSnapshot: InMemoryDbState | null = null;
      return Promise.resolve({
        query: (text: string, values?: unknown[]) => {
          const clean = text.trim().toUpperCase();
          if (clean === "BEGIN") { txSnapshot = cloneState(state); return Promise.resolve(ok([])); }
          if (clean === "COMMIT") { txSnapshot = null; return Promise.resolve(ok([])); }
          if (clean === "ROLLBACK") { if (txSnapshot) Object.assign(state, txSnapshot); txSnapshot = null; return Promise.resolve(ok([])); }
          return Promise.resolve(execSql(state, text, values));
        },
        release: () => undefined,
      });
    },
    end: () => Promise.resolve(),
  } as unknown as pg.Pool;
  return { pool, state };
}
