import { randomUUID } from "node:crypto";
import type pg from "pg";
import type { AgentEvalRecord, EvalReviewStatus, ProactiveDeliveryRecord } from "../../src/store/types.js";
import { ok, type InMemoryDbState } from "./mock-pg.js";

function handleProactiveSql(
  state: InMemoryDbState,
  sql: string,
  values: unknown[],
): pg.QueryResult<pg.QueryResultRow> | null {
  if (sql.startsWith("DELETE FROM proactive_deliveries WHERE athlete_id")) {
    let n = 0;
    for (const [k, d] of state.proactiveDeliveries) if (d.athlete_id === values[0]) { state.proactiveDeliveries.delete(k); n += 1; }
    return ok([], n);
  }
  if (sql.startsWith("INSERT INTO proactive_deliveries")) {
    const key = `${String(values[0])}:${String(values[1])}`;
    if (state.proactiveDeliveries.has(key)) return ok([]);
    const now = new Date().toISOString();
    const row: ProactiveDeliveryRecord = {
      id: randomUUID(), athlete_id: String(values[0]), event_id: String(values[1]), event_type: String(values[2]),
      status: values[3] as ProactiveDeliveryRecord["status"], suppression_reason: (values[4] as string | null) ?? null,
      channel: String(values[5]), session_id: (values[6] as string | null) ?? null, message_id: (values[7] as string | null) ?? null,
      summary_text: String(values[8]), delivered_at: (values[9] as string | null) ?? null, created_at: now,
    };
    state.proactiveDeliveries.set(key, row);
    return ok([row]);
  }
  if (sql.includes("FROM proactive_deliveries WHERE athlete_id = $1 AND event_id = $2")) {
    const row = state.proactiveDeliveries.get(`${String(values[0])}:${String(values[1])}`);
    return ok(row ? [row] : []);
  }
  if (sql.includes("AS total FROM proactive_deliveries")) {
    const since = Date.parse(String(values[1]));
    const rows = [...state.proactiveDeliveries.values()].filter(
      (d) => d.athlete_id === values[0] && d.status === "delivered" && Date.parse(d.delivered_at ?? d.created_at) >= since,
    );
    return ok([{ total: String(rows.length) }]);
  }
  if (sql.includes("AS last_at FROM proactive_deliveries")) {
    const rows = [...state.proactiveDeliveries.values()].filter((d) => d.athlete_id === values[0] && d.status === "delivered");
    const last = rows.map((r) => r.delivered_at ?? r.created_at).sort().at(-1) ?? null;
    return ok([{ last_at: last }]);
  }
  if (sql.includes("FROM proactive_deliveries WHERE athlete_id = $1 AND status = 'delivered'")) {
    return ok([...state.proactiveDeliveries.values()].filter((d) => d.athlete_id === values[0] && d.status === "delivered").slice(0, Number(values[1] ?? 20)));
  }
  if (sql.includes("FROM agent_sessions WHERE athlete_id = $1 AND status = 'active' ORDER BY updated_at")) {
    const hit = [...state.sessions.values()].filter((s) => s.athlete_id === values[0] && s.status === "active").at(-1);
    return ok(hit ? [{ id: hit.id }] : []);
  }
  if (sql.startsWith("UPDATE agent_sessions SET updated_at = now() WHERE id = $1")) {
    return ok([], state.sessions.has(String(values[0])) ? 1 : 0);
  }
  return null;
}

function handleEvalsAndReplaySql(
  state: InMemoryDbState,
  sql: string,
  values: unknown[],
): pg.QueryResult<pg.QueryResultRow> | null {
  if (sql.startsWith("DELETE FROM agent_evals WHERE athlete_id")) {
    let n = 0;
    for (const [k, e] of state.evals) if (e.athlete_id === values[0]) { state.evals.delete(k); n += 1; }
    return ok([], n);
  }
  if (sql.startsWith("INSERT INTO agent_evals")) {
    if ([...state.evals.values()].some((e) => e.run_id === values[0])) return ok([]);
    const now = new Date().toISOString();
    const row: AgentEvalRecord = {
      id: randomUUID(), run_id: String(values[0]), athlete_id: String(values[1]),
      skill_name: (values[2] as string | null) ?? null, overall_score: Number(values[3]),
      numeric_faithful: Boolean(values[4]), guardrail_compliant: Boolean(values[5]), citation_supported: Boolean(values[6]),
      dimensions_json: JSON.parse(String(values[7])) as Record<string, unknown>,
      review_status: values[8] as EvalReviewStatus, reviewer_note: null, created_at: now, updated_at: now,
    };
    state.evals.set(row.id, row);
    return ok([row]);
  }
  if (sql.includes("AS total") && sql.includes("FROM agent_evals")) {
    const all = [...state.evals.values()];
    const avg = all.length ? all.reduce((a, e) => a + e.overall_score, 0) / all.length : 1;
    const gRate = all.length ? all.filter((e) => e.guardrail_compliant).length / all.length : 1;
    const fRate = all.length ? all.filter((e) => e.numeric_faithful).length / all.length : 1;
    return ok([{
      total: String(all.length),
      golden: String(all.filter((e) => e.review_status === "golden_candidate").length),
      reviewed: String(all.filter((e) => e.review_status === "reviewed" || e.review_status === "archived").length),
      avg_score: String(avg), guardrail_rate: String(gRate), faithful_rate: String(fRate),
    }]);
  }
  if (sql.includes("FROM agent_evals WHERE review_status = $1")) {
    return ok([...state.evals.values()].filter((e) => e.review_status === values[0]).slice(0, Number(values[1] ?? 40)));
  }
  if (sql.includes("FROM agent_evals ORDER BY")) {
    return ok([...state.evals.values()].slice(0, Number(values[0] ?? 40)));
  }
  if (sql.startsWith("UPDATE agent_evals SET review_status = $2")) {
    const prev = state.evals.get(String(values[0]));
    if (!prev) return ok([]);
    const next: AgentEvalRecord = { ...prev, review_status: values[1] as EvalReviewStatus, reviewer_note: (values[2] as string | null) ?? prev.reviewer_note, updated_at: new Date().toISOString() };
    state.evals.set(prev.id, next);
    return ok([next]);
  }
  if (sql.includes("FROM agent_runs r LEFT JOIN agent_evals e")) {
    const evaluated = new Set([...state.evals.values()].map((e) => e.run_id));
    const eligible = [...state.runs.values()].filter(
      (r) => (r.status === "completed" || r.status === "blocked" || r.status === "short_circuited") && !evaluated.has(r.id) && !state.deletedAccounts.has(r.athlete_id),
    );
    return ok(eligible.slice(0, Number(values[0] ?? 20)));
  }
  if (sql.startsWith("UPDATE inbound_events SET status = 'received'")) {
    const ev = state.events.get(String(values[0]));
    if (!ev || ev.status !== "failed") return ok([]);
    const next = { ...ev, status: "received" as const, processed_at: null, error_summary: null };
    state.events.set(ev.event_id, next);
    return ok([next]);
  }
  return null;
}

export function execPhase3Sql(
  state: InMemoryDbState,
  sql: string,
  values: unknown[],
): pg.QueryResult<pg.QueryResultRow> | null {
  return handleProactiveSql(state, sql, values) ?? handleEvalsAndReplaySql(state, sql, values);
}
