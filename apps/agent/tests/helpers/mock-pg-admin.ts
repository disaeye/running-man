import { randomUUID } from "node:crypto";
import type pg from "pg";
import type {
  InboundEventRecord,
  ModelBindingRecord,
  ModelCapability,
  ModelPurpose,
  ProviderProtocol,
} from "../../src/store/types.js";
import { ok, type InMemoryDbState, type StoredProviderRow } from "./mock-pg.js";

export function execAdminAndEventSql(
  state: InMemoryDbState,
  sql: string,
  values: unknown[],
): pg.QueryResult<pg.QueryResultRow> | null {
  const v0 = values[0];
  if (sql.includes("SUM(input_tokens + output_tokens)") && sql.includes("used_cost")) {
    const runs = [...state.runs.values()].filter((r) => r.athlete_id === v0);
    const tokens = runs.reduce((a, r) => a + r.input_tokens + r.output_tokens, 0);
    const cost = runs.reduce((a, r) => a + (r.cost_usd ?? 0), 0);
    return ok([{ used_tokens: String(tokens), used_cost: String(cost) }]);
  }
  if (sql.includes("FROM agent_runs ORDER BY started_at DESC")) {
    return ok([...state.runs.values()].reverse().slice(0, Number(v0 ?? 40)));
  }
  if (sql.includes("COUNT(*)::text AS total_runs")) {
    const all = [...state.runs.values()];
    return ok([{
      total_runs: String(all.length),
      error_count: String(all.filter((r) => r.status === "failed").length),
      avg_latency: "10",
      total_tokens: String(all.reduce((a, r) => a + r.input_tokens + r.output_tokens, 0)),
      today_cost: String(all.reduce((a, r) => a + (r.cost_usd ?? 0), 0)),
      short_circuit_count: String(all.filter((r) => r.guardrail_action === "short_circuit").length),
      degrade_count: String(all.filter((r) => r.guardrail_action === "conservative_degrade").length),
    }]);
  }
  if (sql.includes("COUNT(*)::text AS active_sessions")) {
    return ok([{ active_sessions: String(state.sessions.size) }]);
  }
  if (sql.startsWith("INSERT INTO inbound_events")) {
    const id = String(v0);
    if (state.events.has(id)) return ok([]);
    const row: InboundEventRecord = {
      event_id: id, event_type: String(values[1]), subject_id: String(values[2]),
      payload_json: JSON.parse(String(values[3])) as Record<string, unknown>,
      status: "received", received_at: new Date().toISOString(), processed_at: null, error_summary: null,
    };
    state.events.set(id, row);
    return ok([row]);
  }
  if (sql.includes("FROM inbound_events WHERE event_id = $1")) {
    const ev = state.events.get(String(v0));
    return ok(ev ? [ev] : []);
  }
  if (sql.startsWith("UPDATE inbound_events SET status = $2")) {
    const ev = state.events.get(String(v0));
    if (ev) state.events.set(ev.event_id, { ...ev, status: values[1] as InboundEventRecord["status"], processed_at: new Date().toISOString(), error_summary: (values[2] as string | undefined) ?? null });
    return ok([], ev ? 1 : 0);
  }
  if (sql.includes("FROM inbound_events ORDER BY")) {
    return ok([...state.events.values()].reverse().slice(0, Number(v0 ?? 40)));
  }
  if (sql.startsWith("INSERT INTO agent_runtime_config")) return ok([]);
  if (sql.includes("FROM agent_runtime_config")) return ok([state.runtimeConfig]);
  if (sql.startsWith("UPDATE agent_runtime_config")) {
    const nextPacing = typeof values[7] === "string"
      ? (JSON.parse(values[7]) as NonNullable<typeof state.runtimeConfig.pacing_json>)
      : state.runtimeConfig.pacing_json;
    state.runtimeConfig = {
      agent_enabled: (values[0] as boolean | null) ?? state.runtimeConfig.agent_enabled,
      default_daily_budget_tokens: (values[1] as number | null) ?? state.runtimeConfig.default_daily_budget_tokens,
      daily_cost_cap_usd: (values[2] as number | null) ?? state.runtimeConfig.daily_cost_cap_usd,
      max_tool_calls_per_turn: (values[3] as number | null) ?? state.runtimeConfig.max_tool_calls_per_turn,
      q12_daily_window_days: (values[4] as number | null) ?? state.runtimeConfig.q12_daily_window_days,
      custom_redline_terms: typeof values[5] === "string" ? (JSON.parse(values[5]) as string[]) : state.runtimeConfig.custom_redline_terms,
      budgets_json: typeof values[6] === "string" ? (JSON.parse(values[6]) as typeof state.runtimeConfig.budgets_json) : state.runtimeConfig.budgets_json,
      ...(nextPacing !== undefined ? { pacing_json: nextPacing } : {}),
      updated_by_email: String(values[8]), updated_at: new Date().toISOString(),
    };
    return ok([state.runtimeConfig]);
  }
  return execModelSql(state, sql, values);
}

function execModelSql(
  state: InMemoryDbState,
  sql: string,
  values: unknown[],
): pg.QueryResult<pg.QueryResultRow> | null {
  const v0 = values[0];
  if (sql.includes("FROM agent_model_providers ORDER BY")) return ok([...state.providers.values()]);
  if (sql.startsWith("INSERT INTO agent_model_providers")) {
    const row: StoredProviderRow = {
      id: randomUUID(), name: String(values[0]), protocol: values[1] as ProviderProtocol, base_url: String(values[2]),
      encrypted_api_key: String(values[3]), api_key_last4: String(values[4]), capabilities: values[5] as ModelCapability[],
      enabled: Boolean(values[6]),
      models: typeof values[10] === "string" ? (JSON.parse(values[10]) as NonNullable<StoredProviderRow["models"]>) : [],
      input_cost_per_mtok: (values[7] as number | null | undefined) ?? null,
      output_cost_per_mtok: (values[8] as number | null | undefined) ?? null,
      cache_read_cost_per_mtok: (values[9] as number | null | undefined) ?? null,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    state.providers.set(row.id, row);
    return ok([row]);
  }
  if (sql.startsWith("UPDATE agent_model_providers")) {
    const prev = state.providers.get(String(v0));
    if (!prev) return ok([]);
    const next: StoredProviderRow = {
      ...prev, name: String(values[1]), protocol: values[2] as ProviderProtocol, base_url: String(values[3]),
      encrypted_api_key: (values[4] as string | null) ?? prev.encrypted_api_key,
      api_key_last4: (values[5] as string | null) ?? prev.api_key_last4,
      capabilities: values[6] as ModelCapability[], enabled: (values[7] as boolean | null) ?? prev.enabled,
      models: typeof values[11] === "string" ? (JSON.parse(values[11]) as NonNullable<StoredProviderRow["models"]>) : (prev.models ?? []),
      input_cost_per_mtok: (values[8] as number | null | undefined) ?? prev.input_cost_per_mtok,
      output_cost_per_mtok: (values[9] as number | null | undefined) ?? prev.output_cost_per_mtok,
      cache_read_cost_per_mtok: (values[10] as number | null | undefined) ?? prev.cache_read_cost_per_mtok,
      updated_at: new Date().toISOString(),
    };
    state.providers.set(next.id, next);
    return ok([next]);
  }
  if (sql.includes("FROM agent_model_providers WHERE id = $1")) {
    const p = state.providers.get(String(v0));
    return ok(p ? [p] : []);
  }
  if (sql.startsWith("SELECT purpose FROM agent_model_bindings WHERE provider_id")) {
    const hit = [...state.bindings.values()].find((b) => b.provider_id === v0);
    return ok(hit ? [{ purpose: hit.purpose }] : []);
  }
  if (sql.startsWith("DELETE FROM agent_model_providers WHERE id = $1")) {
    return ok([], state.providers.delete(String(v0)) ? 1 : 0);
  }
  if (sql.includes("FROM agent_model_bindings ORDER BY")) return ok([...state.bindings.values()]);
  if (sql.startsWith("INSERT INTO agent_model_bindings")) {
    const row: ModelBindingRecord = {
      purpose: values[0] as ModelPurpose, provider_id: String(values[1]), model_id: String(values[2]),
      dimensions: values[3] as number | null, enabled: Boolean(values[4]), updated_at: new Date().toISOString(),
    };
    state.bindings.set(row.purpose, row);
    return ok([row]);
  }
  if (sql.startsWith("DELETE FROM agent_model_bindings WHERE purpose = $1")) {
    return ok([], state.bindings.delete(v0 as ModelPurpose) ? 1 : 0);
  }
  if (sql.includes("FROM agent_model_bindings b JOIN agent_model_providers p")) {
    const b = state.bindings.get(v0 as ModelPurpose);
    const p = b ? state.providers.get(b.provider_id) : undefined;
    if (!b || !p || !b.enabled || !p.enabled) return ok([]);
    return ok([{
      ...b, provider_name: p.name, protocol: p.protocol, base_url: p.base_url, encrypted_api_key: p.encrypted_api_key,
      input_cost_per_mtok: p.input_cost_per_mtok, output_cost_per_mtok: p.output_cost_per_mtok, cache_read_cost_per_mtok: p.cache_read_cost_per_mtok,
    }]);
  }
  return null;
}
