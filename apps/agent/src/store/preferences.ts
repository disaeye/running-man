import type pg from "pg";
import { withTransaction, type QueryExecutor } from "./pg.js";
import { acquireAthleteSharedLock, assertNotDeleted } from "./tombstone.js";
import { StoreConflictError, StoreValidationError } from "./types.js";

export type AgentTone = "analytical" | "concise" | "encouraging";

export interface UserPreferencesRecord {
  readonly athlete_id: string;
  readonly agent_tone: AgentTone;
  readonly extra_constraints: ReadonlyArray<string>;
  readonly version: number;
  readonly updated_by: string;
  readonly updated_at: string;
}

const VALID_TONES: ReadonlySet<string> = new Set(["analytical", "concise", "encouraging"]);

function defaultPreferences(athleteId: string): UserPreferencesRecord {
  return {
    athlete_id: athleteId,
    agent_tone: "analytical",
    extra_constraints: [],
    version: 0,
    updated_by: "system",
    updated_at: "",
  };
}

function normalizeConstraints(raw: ReadonlyArray<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = item.trim();
    if (clean && clean.length <= 200 && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out.slice(0, 20);
}

export async function getUserPreferences(db: QueryExecutor, athleteId: string): Promise<UserPreferencesRecord> {
  await assertNotDeleted(db, athleteId);
  const res = await db.query<UserPreferencesRecord>(
    `SELECT athlete_id::text AS athlete_id, agent_tone, extra_constraints,
            version, updated_by, updated_at::text AS updated_at
       FROM user_preferences WHERE athlete_id = $1`,
    [athleteId],
  );
  return res.rows[0] ?? defaultPreferences(athleteId);
}

async function applyPrefsInTx(
  client: QueryExecutor,
  athleteId: string,
  patch: { readonly agent_tone?: AgentTone; readonly extra_constraints?: ReadonlyArray<string>; readonly expectedVersion?: number },
): Promise<UserPreferencesRecord> {
  const existingRes = await client.query<UserPreferencesRecord>(
    `SELECT athlete_id::text AS athlete_id, agent_tone, extra_constraints, version, updated_by, updated_at::text AS updated_at
       FROM user_preferences WHERE athlete_id = $1 FOR UPDATE`,
    [athleteId],
  );
  const prev = existingRes.rows[0] ?? defaultPreferences(athleteId);
  if (patch.expectedVersion !== undefined && prev.version !== patch.expectedVersion) {
    throw new StoreConflictError(`Preferences version conflict: expected ${patch.expectedVersion}, got ${prev.version}`);
  }
  const nextConstraints = patch.extra_constraints ? normalizeConstraints(patch.extra_constraints) : [...prev.extra_constraints];
  const upRes = await client.query<UserPreferencesRecord>(
    `INSERT INTO user_preferences (athlete_id, agent_tone, extra_constraints, version, updated_by, updated_at)
     VALUES ($1, $2, $3::jsonb, $4, 'user', now())
     ON CONFLICT (athlete_id) DO UPDATE SET
       agent_tone = EXCLUDED.agent_tone, extra_constraints = EXCLUDED.extra_constraints,
       version = EXCLUDED.version, updated_by = 'user', updated_at = now()
     RETURNING athlete_id::text AS athlete_id, agent_tone, extra_constraints, version, updated_by, updated_at::text AS updated_at`,
    [athleteId, patch.agent_tone ?? prev.agent_tone, JSON.stringify(nextConstraints), prev.version + 1],
  );
  const saved = upRes.rows[0];
  if (!saved) throw new Error("Failed to save user_preferences");
  return saved;
}

export async function upsertUserPreferences(
  pool: pg.Pool,
  athleteId: string,
  patch: { readonly agent_tone?: AgentTone; readonly extra_constraints?: ReadonlyArray<string>; readonly expectedVersion?: number },
): Promise<UserPreferencesRecord> {
  if (patch.agent_tone && !VALID_TONES.has(patch.agent_tone)) {
    throw new StoreValidationError(`Unsupported agent_tone: ${patch.agent_tone}`);
  }
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, athleteId);
    await assertNotDeleted(client, athleteId);
    return applyPrefsInTx(client, athleteId, patch);
  });
}
