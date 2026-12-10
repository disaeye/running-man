import type { QueryExecutor } from "./pg.js";
import type { RunRecord } from "./types.js";

const ADMIN_RUN_COLUMNS = `
  id::text AS id, session_id::text AS session_id, athlete_id::text AS athlete_id,
  trigger_type, client_message_id::text AS client_message_id, status,
  provider_name, model_id, route_kind, trace_id, tool_names,
  input_tokens, output_tokens, cache_read_tokens, cost_usd,
  tool_calls_count, latency_ms, skill_name, guardrail_action, guardrail_category,
  error_code, error_summary, started_at::text AS started_at,
  finished_at::text AS finished_at
`;

export interface DailyUsageSummary {
  readonly tokens: number;
  readonly costUsd: number;
}

export async function getDailyTokenUsage(db: QueryExecutor, athleteId: string): Promise<DailyUsageSummary> {
  const res = await db.query<{ used_tokens: string; used_cost: string }>(
    `SELECT COALESCE(SUM(input_tokens + output_tokens), 0)::text AS used_tokens,
            COALESCE(SUM(cost_usd), 0)::text AS used_cost
       FROM agent_runs
      WHERE athlete_id = $1
        AND started_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
    [athleteId],
  );
  return {
    tokens: Number.parseInt(res.rows[0]?.used_tokens ?? "0", 10),
    costUsd: Number.parseFloat(res.rows[0]?.used_cost ?? "0"),
  };
}

export async function listAdminRuns(db: QueryExecutor, limit = 40): Promise<ReadonlyArray<RunRecord>> {
  const res = await db.query<RunRecord>(
    `SELECT ${ADMIN_RUN_COLUMNS}
       FROM agent_runs
      ORDER BY started_at DESC
      LIMIT $1`,
    [limit],
  );
  return res.rows;
}

export interface AdminOverviewStats {
  readonly totalRuns24h: number;
  readonly errorCount24h: number;
  readonly avgLatencyMs: number;
  readonly totalTokens24h: number;
  readonly todayCostUsd: number;
  readonly guardrailShortCircuit24h: number;
  readonly guardrailDegrade24h: number;
  readonly activeSessions: number;
}

interface OverviewAggRow {
  readonly total_runs: string;
  readonly error_count: string;
  readonly avg_latency: string;
  readonly total_tokens: string;
  readonly today_cost: string;
  readonly short_circuit_count: string;
  readonly degrade_count: string;
}

function parseIntStat(raw: string | undefined): number {
  return Number.parseInt(raw ?? "0", 10);
}

function parseFloatStat(raw: string | undefined): number {
  return Number.parseFloat(raw ?? "0");
}

function toOverviewStats(stats: OverviewAggRow | undefined, activeSessions: string | undefined): AdminOverviewStats {
  return {
    totalRuns24h: parseIntStat(stats?.total_runs),
    errorCount24h: parseIntStat(stats?.error_count),
    avgLatencyMs: parseIntStat(stats?.avg_latency),
    totalTokens24h: parseIntStat(stats?.total_tokens),
    todayCostUsd: parseFloatStat(stats?.today_cost),
    guardrailShortCircuit24h: parseIntStat(stats?.short_circuit_count),
    guardrailDegrade24h: parseIntStat(stats?.degrade_count),
    activeSessions: parseIntStat(activeSessions),
  };
}

export async function getAdminOverviewStats(db: QueryExecutor): Promise<AdminOverviewStats> {
  const runsRes = await db.query<OverviewAggRow>(
    `SELECT COUNT(*)::text AS total_runs,
            COUNT(*) FILTER (WHERE status = 'failed')::text AS error_count,
            COALESCE(ROUND(AVG(latency_ms)), 0)::text AS avg_latency,
            COALESCE(SUM(input_tokens + output_tokens), 0)::text AS total_tokens,
            COALESCE(SUM(cost_usd) FILTER (WHERE started_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'), 0)::text AS today_cost,
            COUNT(*) FILTER (WHERE guardrail_action = 'short_circuit')::text AS short_circuit_count,
            COUNT(*) FILTER (WHERE guardrail_action = 'conservative_degrade')::text AS degrade_count
       FROM agent_runs
      WHERE started_at >= now() - interval '24 hours'`,
  );
  const sessRes = await db.query<{ active_sessions: string }>(
    "SELECT COUNT(*)::text AS active_sessions FROM agent_sessions WHERE status = 'active'",
  );
  return toOverviewStats(runsRes.rows[0], sessRes.rows[0]?.active_sessions);
}
