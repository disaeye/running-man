import type pg from "pg";
import { withTransaction, type QueryExecutor } from "./pg.js";
import { acquireAthleteSharedLock, assertNotDeleted } from "./tombstone.js";
import type { AgentEvalRecord, EvalReviewStatus, RunRecord } from "./types.js";

const EVAL_COLUMNS = `
  id::text AS id, run_id::text AS run_id, athlete_id::text AS athlete_id,
  skill_name, overall_score, numeric_faithful, guardrail_compliant, citation_supported,
  dimensions_json, review_status, reviewer_note,
  created_at::text AS created_at, updated_at::text AS updated_at
`;

export interface InsertEvalInput {
  readonly runId: string;
  readonly athleteId: string;
  readonly skillName: string | null;
  readonly overallScore: number;
  readonly numericFaithful: boolean;
  readonly guardrailCompliant: boolean;
  readonly citationSupported: boolean;
  readonly dimensionsJson: Record<string, unknown>;
  readonly reviewStatus: EvalReviewStatus;
}

export interface EvalSummaryStats {
  readonly totalEvals: number;
  readonly goldenCandidates: number;
  readonly reviewedCount: number;
  readonly avgScore: number;
  readonly guardrailPassRate: number;
  readonly faithfulRate: number;
}

export async function insertEvalRecord(
  pool: pg.Pool,
  input: InsertEvalInput,
): Promise<AgentEvalRecord | null> {
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, input.athleteId);
    await assertNotDeleted(client, input.athleteId);
    const res = await client.query<AgentEvalRecord>(
      `INSERT INTO agent_evals (
         run_id, athlete_id, skill_name, overall_score, numeric_faithful,
         guardrail_compliant, citation_supported, dimensions_json, review_status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
       ON CONFLICT (run_id) DO NOTHING
       RETURNING ${EVAL_COLUMNS}`,
      [
        input.runId,
        input.athleteId,
        input.skillName,
        input.overallScore,
        input.numericFaithful,
        input.guardrailCompliant,
        input.citationSupported,
        JSON.stringify(input.dimensionsJson),
        input.reviewStatus,
      ],
    );
    return res.rows[0] ?? null;
  });
}

export async function listEvalRecords(
  db: QueryExecutor,
  opts: { readonly reviewStatus?: EvalReviewStatus | undefined; readonly limit?: number | undefined } = {},
): Promise<ReadonlyArray<AgentEvalRecord>> {
  const limit = Math.max(1, Math.min(opts.limit ?? 40, 100));
  if (opts.reviewStatus) {
    const res = await db.query<AgentEvalRecord>(
      `SELECT ${EVAL_COLUMNS} FROM agent_evals WHERE review_status = $1 ORDER BY created_at DESC LIMIT $2`,
      [opts.reviewStatus, limit],
    );
    return res.rows;
  }
  const res = await db.query<AgentEvalRecord>(
    `SELECT ${EVAL_COLUMNS} FROM agent_evals ORDER BY created_at DESC LIMIT $1`,
    [limit],
  );
  return res.rows;
}

interface RawEvalSummaryRow {
  readonly total: string;
  readonly golden: string;
  readonly reviewed: string;
  readonly avg_score: string;
  readonly guardrail_rate: string;
  readonly faithful_rate: string;
}

function toInt(raw: string | undefined, fallback = 0): number {
  return raw ? Number.parseInt(raw, 10) : fallback;
}

function toFloat(raw: string | undefined, fallback = 1): number {
  return raw ? Number.parseFloat(raw) : fallback;
}

function mapSummaryRow(r: RawEvalSummaryRow | undefined): EvalSummaryStats {
  return {
    totalEvals: toInt(r?.total),
    goldenCandidates: toInt(r?.golden),
    reviewedCount: toInt(r?.reviewed),
    avgScore: toFloat(r?.avg_score),
    guardrailPassRate: toFloat(r?.guardrail_rate),
    faithfulRate: toFloat(r?.faithful_rate),
  };
}

export async function getEvalSummary(db: QueryExecutor): Promise<EvalSummaryStats> {
  const res = await db.query<RawEvalSummaryRow>(
    `SELECT COUNT(*)::text AS total,
            COUNT(*) FILTER (WHERE review_status = 'golden_candidate')::text AS golden,
            COUNT(*) FILTER (WHERE review_status IN ('reviewed', 'archived'))::text AS reviewed,
            COALESCE(AVG(overall_score), 1)::text AS avg_score,
            COALESCE(AVG(CASE WHEN guardrail_compliant THEN 1.0 ELSE 0.0 END), 1)::text AS guardrail_rate,
            COALESCE(AVG(CASE WHEN numeric_faithful THEN 1.0 ELSE 0.0 END), 1)::text AS faithful_rate
       FROM agent_evals`,
  );
  return mapSummaryRow(res.rows[0]);
}

export async function updateEvalReviewStatus(
  db: QueryExecutor,
  evalId: string,
  reviewStatus: EvalReviewStatus,
  reviewerNote?: string | null,
): Promise<AgentEvalRecord | null> {
  const res = await db.query<AgentEvalRecord>(
    `UPDATE agent_evals
        SET review_status = $2,
            reviewer_note = COALESCE($3, reviewer_note),
            updated_at = now()
      WHERE id = $1
     RETURNING ${EVAL_COLUMNS}`,
    [evalId, reviewStatus, reviewerNote ?? null],
  );
  return res.rows[0] ?? null;
}

export async function listUnsampledCompletedRuns(db: QueryExecutor, limit = 20): Promise<ReadonlyArray<RunRecord>> {
  const res = await db.query<RunRecord>(
    `SELECT r.id::text AS id, r.session_id::text AS session_id, r.athlete_id::text AS athlete_id,
            r.trigger_type, r.client_message_id::text AS client_message_id, r.status,
            r.provider_name, r.model_id, r.route_kind, r.trace_id, r.tool_names,
            r.input_tokens, r.output_tokens, r.cache_read_tokens, r.cost_usd,
            r.tool_calls_count, r.latency_ms, r.skill_name, r.guardrail_action, r.guardrail_category,
            r.error_code, r.error_summary, r.started_at::text AS started_at, r.finished_at::text AS finished_at
       FROM agent_runs r
       LEFT JOIN agent_evals e ON e.run_id = r.id
       LEFT JOIN deleted_accounts d ON d.athlete_id = r.athlete_id
      WHERE r.status IN ('completed', 'blocked', 'short_circuited')
        AND e.id IS NULL AND d.athlete_id IS NULL
      ORDER BY r.started_at DESC
      LIMIT $1`,
    [Math.max(1, Math.min(limit, 50))],
  );
  return res.rows;
}
