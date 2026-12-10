import type pg from "pg";
import { withTransaction, type QueryExecutor } from "./pg.js";
import { acquireAthleteSharedLock, assertNotDeleted } from "./tombstone.js";
import {
  SessionLockError,
  StoreNotFoundError,
  type MessageRecord,
  type SessionRecord,
} from "./types.js";

const SESSION_COLUMNS = `
  id::text AS id, athlete_id::text AS athlete_id, title, status,
  active_run_id::text AS active_run_id, lock_owner, lock_epoch::int AS lock_epoch,
  lock_expires_at::text AS lock_expires_at, context_summary,
  last_compacted_msg_id::text AS last_compacted_msg_id,
  created_at::text AS created_at, updated_at::text AS updated_at
`;

export async function createSession(
  pool: pg.Pool,
  athleteId: string,
  title = "",
): Promise<SessionRecord> {
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, athleteId);
    await assertNotDeleted(client, athleteId);
    const res = await client.query<SessionRecord>(
      `INSERT INTO agent_sessions (athlete_id, title)
       VALUES ($1, $2)
       RETURNING ${SESSION_COLUMNS}`,
      [athleteId, title.slice(0, 120)],
    );
    const row = res.rows[0];
    if (!row) {
      throw new Error("Failed to insert agent session");
    }
    return row;
  });
}

export async function listSessions(
  db: QueryExecutor,
  athleteId: string,
  limit = 30,
): Promise<ReadonlyArray<SessionRecord>> {
  await assertNotDeleted(db, athleteId);
  const res = await db.query<SessionRecord>(
    `SELECT ${SESSION_COLUMNS}
       FROM agent_sessions
      WHERE athlete_id = $1
      ORDER BY updated_at DESC
      LIMIT $2`,
    [athleteId, limit],
  );
  return res.rows;
}

export async function getSession(
  db: QueryExecutor,
  sessionId: string,
  athleteId: string,
): Promise<SessionRecord> {
  await assertNotDeleted(db, athleteId);
  const res = await db.query<SessionRecord>(
    `SELECT ${SESSION_COLUMNS}
       FROM agent_sessions
      WHERE id = $1 AND athlete_id = $2`,
    [sessionId, athleteId],
  );
  const row = res.rows[0];
  if (!row) {
    throw new StoreNotFoundError(`Session ${sessionId} not found`);
  }
  return row;
}

export async function getSessionMessages(
  db: QueryExecutor,
  sessionId: string,
  athleteId: string,
  limit = 100,
): Promise<ReadonlyArray<MessageRecord>> {
  await getSession(db, sessionId, athleteId);
  const res = await db.query<MessageRecord>(
    `SELECT id::text AS id, session_id::text AS session_id, athlete_id::text AS athlete_id,
            role, client_message_id::text AS client_message_id, request_digest,
            run_id::text AS run_id, content_text, ui_cards_json, status,
            created_at::text AS created_at
       FROM agent_messages
      WHERE session_id = $1 AND athlete_id = $2
      ORDER BY created_at ASC
      LIMIT $3`,
    [sessionId, athleteId, limit],
  );
  return res.rows;
}

export async function acquireSessionLease(
  db: QueryExecutor,
  sessionId: string,
  athleteId: string,
  owner: string,
  leaseMs = 60_000,
): Promise<{ readonly session: SessionRecord; readonly lockEpoch: number }> {
  await assertNotDeleted(db, athleteId);
  const res = await db.query<SessionRecord>(
    `UPDATE agent_sessions
        SET lock_owner = $1,
            lock_epoch = lock_epoch + 1,
            lock_expires_at = clock_timestamp() + ($4::text || ' milliseconds')::interval,
            updated_at = clock_timestamp()
      WHERE id = $2
        AND athlete_id = $3
        AND (lock_owner IS NULL OR lock_expires_at < clock_timestamp() OR lock_owner = $1)
      RETURNING ${SESSION_COLUMNS}`,
    [owner, sessionId, athleteId, String(leaseMs)],
  );
  const updated = res.rows[0];
  if (updated) {
    return { session: updated, lockEpoch: updated.lock_epoch };
  }
  await getSession(db, sessionId, athleteId);
  throw new SessionLockError(`Session ${sessionId} is locked by another active run`);
}

export async function renewSessionLease(
  db: QueryExecutor,
  sessionId: string,
  lockEpoch: number,
  owner: string,
  leaseMs = 60_000,
): Promise<void> {
  const res = await db.query(
    `UPDATE agent_sessions
        SET lock_expires_at = clock_timestamp() + ($4::text || ' milliseconds')::interval
      WHERE id = $1 AND lock_epoch = $2 AND lock_owner = $3`,
    [sessionId, lockEpoch, owner, String(leaseMs)],
  );
  if ((res.rowCount ?? 0) === 0) {
    throw new SessionLockError(`Lost session lease for ${sessionId} at epoch ${lockEpoch}`);
  }
}

export async function releaseSessionLease(
  db: QueryExecutor,
  sessionId: string,
  lockEpoch: number,
  owner: string,
): Promise<void> {
  await db.query(
    `UPDATE agent_sessions
        SET lock_owner = NULL,
            lock_expires_at = NULL,
            active_run_id = NULL
      WHERE id = $1 AND lock_epoch = $2 AND lock_owner = $3`,
    [sessionId, lockEpoch, owner],
  );
}

export async function assertSessionFence(
  client: Parameters<Parameters<typeof withTransaction>[1]>[0],
  sessionId: string,
  athleteId: string,
  lockOwner: string,
  lockEpoch: number,
): Promise<void> {
  await acquireAthleteSharedLock(client, athleteId);
  await assertNotDeleted(client, athleteId);
  const res = await client.query(
    `UPDATE agent_sessions
        SET updated_at = clock_timestamp()
      WHERE id = $1
        AND athlete_id = $2
        AND lock_owner = $3
        AND lock_epoch = $4
        AND lock_expires_at > clock_timestamp()`,
    [sessionId, athleteId, lockOwner, lockEpoch],
  );
  if ((res.rowCount ?? 0) === 0) {
    throw new SessionLockError(`Fenced write rejected for session ${sessionId} epoch ${lockEpoch}`);
  }
}

export async function commitSessionCompaction(
  pool: pg.Pool,
  input: {
    readonly sessionId: string;
    readonly athleteId: string;
    readonly lockOwner: string;
    readonly lockEpoch: number;
    readonly summaryText: string;
    readonly lastCompactedMsgId: string;
  },
): Promise<void> {
  await withTransaction(pool, async (client) => {
    await assertSessionFence(client, input.sessionId, input.athleteId, input.lockOwner, input.lockEpoch);
    await client.query(
      `UPDATE agent_sessions
          SET context_summary = $3,
              last_compacted_msg_id = $4,
              updated_at = clock_timestamp()
        WHERE id = $1 AND athlete_id = $2`,
      [input.sessionId, input.athleteId, input.summaryText, input.lastCompactedMsgId],
    );
  });
}
