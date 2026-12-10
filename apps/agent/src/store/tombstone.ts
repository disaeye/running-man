import type pg from "pg";
import { withTransaction, type QueryExecutor } from "./pg.js";
import { AccountDeletedError } from "./types.js";

export async function isAccountDeleted(db: QueryExecutor, athleteId: string): Promise<boolean> {
  const res = await db.query<{ exists: boolean }>(
    "SELECT EXISTS(SELECT 1 FROM deleted_accounts WHERE athlete_id = $1) AS exists",
    [athleteId],
  );
  return Boolean(res.rows[0]?.exists);
}

export async function acquireAthleteSharedLock(client: QueryExecutor, athleteId: string): Promise<void> {
  await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1, 0))", [athleteId]);
}

export async function assertNotDeleted(db: QueryExecutor, athleteId: string): Promise<void> {
  if (await isAccountDeleted(db, athleteId)) throw new AccountDeletedError(`Account ${athleteId} has been deleted`);
}

export interface PurgeResult {
  readonly deletedRuns: number;
  readonly deletedMessages: number;
  readonly deletedSessions: number;
  readonly deletedEvents: number;
  readonly deletedMemories: number;
  readonly deletedJobs: number;
  readonly deletedDrafts: number;
  readonly deletedProactive: number;
  readonly deletedEvals: number;
  readonly tombstoned: boolean;
}

async function deleteRows(client: QueryExecutor, sql: string, athleteId: string): Promise<number> {
  const res = await client.query(sql, [athleteId]);
  return res.rowCount ?? 0;
}

async function deleteAthleteRows(client: QueryExecutor, athleteId: string): Promise<Omit<PurgeResult, "tombstoned">> {
  const deletedRuns = await deleteRows(client, "DELETE FROM agent_runs WHERE athlete_id = $1", athleteId);
  const deletedMessages = await deleteRows(client, "DELETE FROM agent_messages WHERE athlete_id = $1", athleteId);
  const deletedSessions = await deleteRows(client, "DELETE FROM agent_sessions WHERE athlete_id = $1", athleteId);
  const deletedEvents = await deleteRows(client, "DELETE FROM inbound_events WHERE subject_id = $1", athleteId);
  const deletedVecs = await deleteRows(client, "DELETE FROM user_memory_vectors WHERE athlete_id = $1", athleteId);
  const deletedMems = await deleteRows(client, "DELETE FROM user_memories WHERE athlete_id = $1", athleteId);
  const deletedPrefs = await deleteRows(client, "DELETE FROM user_preferences WHERE athlete_id = $1", athleteId);
  const deletedJobs = await deleteRows(client, "DELETE FROM agent_background_jobs WHERE athlete_id = $1", athleteId);
  const deletedDrafts = await deleteRows(client, "DELETE FROM plan_drafts WHERE athlete_id = $1", athleteId);
  const deletedProactive = await deleteRows(client, "DELETE FROM proactive_deliveries WHERE athlete_id = $1", athleteId);
  const deletedEvals = await deleteRows(client, "DELETE FROM agent_evals WHERE athlete_id = $1", athleteId);
  return {
    deletedRuns,
    deletedMessages,
    deletedSessions,
    deletedEvents,
    deletedMemories: deletedVecs + deletedMems + deletedPrefs,
    deletedJobs,
    deletedDrafts,
    deletedProactive,
    deletedEvals,
  };
}

export async function purgeAccountInTx(pool: pg.Pool, athleteId: string, eventId?: string): Promise<PurgeResult> {
  return withTransaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [athleteId]);
    const tombRes = await client.query(
      "INSERT INTO deleted_accounts (athlete_id, event_id) VALUES ($1, $2) ON CONFLICT (athlete_id) DO NOTHING",
      [athleteId, eventId ?? null],
    );
    const counts = await deleteAthleteRows(client, athleteId);
    return { ...counts, tombstoned: (tombRes.rowCount ?? 0) > 0 };
  });
}
