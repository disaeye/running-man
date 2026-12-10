import { notifyConfigChanged, type QueryExecutor } from "./pg.js";
import {
  StoreValidationError,
  type PacingConfigOverride,
  type RuntimeConfigRecord,
  type SkillBudgetOverride,
} from "./types.js";

const DEFAULT_CONFIG_SQL = `
  INSERT INTO agent_runtime_config (singleton_id)
  VALUES (1)
  ON CONFLICT (singleton_id) DO NOTHING
`;

const RUNTIME_COLUMNS = `
  agent_enabled, default_daily_budget_tokens, daily_cost_cap_usd, max_tool_calls_per_turn,
  q12_daily_window_days, custom_redline_terms, budgets_json, pacing_json, updated_by_email,
  updated_at::text AS updated_at
`;

export async function getRuntimeConfig(db: QueryExecutor): Promise<RuntimeConfigRecord> {
  await db.query(DEFAULT_CONFIG_SQL);
  const res = await db.query<RuntimeConfigRecord>(`SELECT ${RUNTIME_COLUMNS} FROM agent_runtime_config WHERE singleton_id = 1`);
  const row = res.rows[0];
  if (!row) throw new Error("Missing singleton runtime config");
  return row;
}

export interface UpdateRuntimeConfigInput {
  readonly agent_enabled?: boolean | undefined;
  readonly default_daily_budget_tokens?: number | undefined;
  readonly daily_cost_cap_usd?: number | undefined;
  readonly max_tool_calls_per_turn?: number | undefined;
  readonly q12_daily_window_days?: number | undefined;
  readonly custom_redline_terms?: ReadonlyArray<string> | undefined;
  readonly budgets_json?: Readonly<Record<string, SkillBudgetOverride>> | undefined;
  readonly pacing_json?: PacingConfigOverride | undefined;
  readonly updated_by_email: string;
}

function normalizeRedlineTerms(terms: ReadonlyArray<string> | undefined): string[] | null {
  if (!terms) return null;
  const cleaned = [...new Set(terms.map((item) => item.trim()).filter(Boolean))];
  if (cleaned.some((item) => item.length > 80)) {
    throw new StoreValidationError("Redline term must be 80 characters or fewer");
  }
  return cleaned;
}

function validateBudgetOverrideEntry(skillKey: string, b: SkillBudgetOverride): void {
  const checks: ReadonlyArray<readonly [number | undefined, number, string]> = [
    [b.maxTurns, 6, "maxTurns"],
    [b.maxToolCalls, 10, "maxToolCalls"],
    [b.maxSeconds, 120, "maxSeconds"],
    [b.maxCostUsd, 0.3, "maxCostUsd"],
  ];
  for (const [val, upper, label] of checks) {
    if (val !== undefined && (val <= 0 || val > upper)) {
      throw new StoreValidationError(`budgets_json.${skillKey}.${label} must be in (0, ${upper}]`);
    }
  }
}

function normalizeBudgetsJson(budgets: Readonly<Record<string, SkillBudgetOverride>> | undefined): string | null {
  if (!budgets) return null;
  const out: Record<string, SkillBudgetOverride> = {};
  for (const [rawKey, entry] of Object.entries(budgets)) {
    const key = rawKey.trim();
    if (!key || key.length > 60) throw new StoreValidationError("budgets_json key must be 1..60 characters");
    validateBudgetOverrideEntry(key, entry);
    out[key] = entry;
  }
  return JSON.stringify(out);
}

function validatePositiveBounds(input: UpdateRuntimeConfigInput): void {
  if (input.default_daily_budget_tokens !== undefined && input.default_daily_budget_tokens < 1000) {
    throw new StoreValidationError("default_daily_budget_tokens must be >= 1000");
  }
  if (input.daily_cost_cap_usd !== undefined && input.daily_cost_cap_usd <= 0) {
    throw new StoreValidationError("daily_cost_cap_usd must be > 0");
  }
  if (input.max_tool_calls_per_turn !== undefined && input.max_tool_calls_per_turn < 1) {
    throw new StoreValidationError("max_tool_calls_per_turn must be >= 1");
  }
  if (input.q12_daily_window_days !== undefined && input.q12_daily_window_days < 1) {
    throw new StoreValidationError("q12_daily_window_days must be >= 1");
  }
}

function assertBoundedInt(value: number | undefined, min: number, max: number, label: string): void {
  if (value === undefined) return;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new StoreValidationError(`${label} must be integer in [${min}, ${max}]`);
  }
}

function assertQuietHours(hours: readonly [number, number] | undefined): void {
  if (hours === undefined) return;
  const [s, e] = hours;
  const valid = Number.isInteger(s) && Number.isInteger(e) && s >= 0 && s <= 23 && e >= 0 && e <= 23;
  if (!valid) throw new StoreValidationError("pacing_json.quiet_hours hours must be integers in [0, 23]");
}

function normalizePacingJson(pacing: PacingConfigOverride | undefined): string | null {
  if (!pacing) return null;
  assertBoundedInt(pacing.daily_cap, 1, 10, "pacing_json.daily_cap");
  assertBoundedInt(pacing.min_gap_minutes, 1, 1440, "pacing_json.min_gap_minutes");
  assertQuietHours(pacing.quiet_hours);
  return JSON.stringify(pacing);
}

const UPDATE_CONFIG_SQL = `
  UPDATE agent_runtime_config
     SET agent_enabled = COALESCE($1, agent_enabled),
         default_daily_budget_tokens = COALESCE($2, default_daily_budget_tokens),
         daily_cost_cap_usd = COALESCE($3, daily_cost_cap_usd),
         max_tool_calls_per_turn = COALESCE($4, max_tool_calls_per_turn),
         q12_daily_window_days = COALESCE($5, q12_daily_window_days),
         custom_redline_terms = COALESCE($6::jsonb, custom_redline_terms),
         budgets_json = COALESCE($7::jsonb, budgets_json),
         pacing_json = COALESCE($8::jsonb, pacing_json),
         updated_by_email = $9, updated_at = now()
   WHERE singleton_id = 1
   RETURNING ${RUNTIME_COLUMNS}`;

export async function updateRuntimeConfig(db: QueryExecutor, input: UpdateRuntimeConfigInput): Promise<RuntimeConfigRecord> {
  validatePositiveBounds(input);
  const terms = normalizeRedlineTerms(input.custom_redline_terms);
  const budgetsJson = normalizeBudgetsJson(input.budgets_json);
  const pacingJson = normalizePacingJson(input.pacing_json);
  await db.query(DEFAULT_CONFIG_SQL);
  const params = [
    input.agent_enabled ?? null, input.default_daily_budget_tokens ?? null, input.daily_cost_cap_usd ?? null,
    input.max_tool_calls_per_turn ?? null, input.q12_daily_window_days ?? null,
    terms ? JSON.stringify(terms) : null, budgetsJson, pacingJson, input.updated_by_email,
  ];
  const res = await db.query<RuntimeConfigRecord>(UPDATE_CONFIG_SQL, params);
  await notifyConfigChanged(db, "runtime_config");
  if (!res.rows[0]) throw new Error("Failed to update runtime config");
  return res.rows[0];
}
