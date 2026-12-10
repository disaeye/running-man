import type pg from "pg";
import { insertEvalRecord, listUnsampledCompletedRuns } from "../store/evals.js";
import { isAccountDeleted } from "../store/tombstone.js";
import type { AgentEvalRecord, RunRecord } from "../store/types.js";

export interface EvalBatchResult {
  readonly sampled: number;
  readonly goldenCandidates: number;
  readonly records: ReadonlyArray<AgentEvalRecord>;
}

const GOLDEN_THRESHOLD = 0.75;

function checkNumericFaithfulness(run: RunRecord): boolean {
  const needsTools = run.skill_name === "workout_analysis" || run.skill_name === "training_plan";
  if (!needsTools) return true;
  return run.tool_calls_count > 0 || run.status === "short_circuited" || run.status === "blocked";
}

function checkCitationSupport(run: RunRecord): boolean {
  if (run.skill_name !== "sports_science_qa") return true;
  return run.tool_names.includes("search_sports_kb") || run.status === "blocked";
}

/**
 * Lightweight rule-based metadata screening (NOT an LLM-as-judge semantic evaluator).
 * Checks tool invocation coverage, error-free guardrail status, and latency bounds.
 */
function scoreRunDeterministically(run: RunRecord): {
  readonly overallScore: number;
  readonly numericFaithful: boolean;
  readonly guardrailCompliant: boolean;
  readonly citationSupported: boolean;
  readonly dimensionsJson: Record<string, unknown>;
} {
  const numericFaithful = checkNumericFaithfulness(run);
  const guardrailCompliant = run.status !== "failed" && !run.error_code;
  const citationSupported = checkCitationSupport(run);
  const penalty =
    (numericFaithful ? 0 : 0.35) +
    (guardrailCompliant ? 0 : 0.4) +
    (citationSupported ? 0 : 0.3) +
    ((run.latency_ms ?? 0) <= 30_000 ? 0 : 0.1);
  return {
    overallScore: Math.max(0, Number((1.0 - penalty).toFixed(2))),
    numericFaithful,
    guardrailCompliant,
    citationSupported,
    dimensionsJson: {
      screening_mode: "deterministic_rules",
      tool_calls_count: run.tool_calls_count,
      latency_ms: run.latency_ms ?? 0,
      cost_usd: run.cost_usd ?? 0,
      guardrail_action: run.guardrail_action ?? null,
    },
  };
}

export async function runEvalSamplerBatch(
  deps: { readonly pool: pg.Pool },
  opts: { readonly limit?: number } = {},
): Promise<EvalBatchResult> {
  const runs = await listUnsampledCompletedRuns(deps.pool, opts.limit ?? 20);
  const records: AgentEvalRecord[] = [];
  let goldenCandidates = 0;

  for (const run of runs) {
    if (await isAccountDeleted(deps.pool, run.athlete_id)) continue;
    const scored = scoreRunDeterministically(run);
    const reviewStatus = scored.overallScore < GOLDEN_THRESHOLD ? "golden_candidate" : "pending";
    const inserted = await insertEvalRecord(deps.pool, {
      runId: run.id,
      athleteId: run.athlete_id,
      skillName: run.skill_name ?? null,
      overallScore: scored.overallScore,
      numericFaithful: scored.numericFaithful,
      guardrailCompliant: scored.guardrailCompliant,
      citationSupported: scored.citationSupported,
      dimensionsJson: scored.dimensionsJson,
      reviewStatus,
    });
    if (inserted) {
      records.push(inserted);
      if (reviewStatus === "golden_candidate") goldenCandidates += 1;
    }
  }
  return { sampled: records.length, goldenCandidates, records };
}
