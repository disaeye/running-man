import type pg from "pg";
import { withTransaction } from "./pg.js";

interface OrphanedRunRow {
  readonly id: string;
  readonly session_id: string;
}

const FAIL_ORPHAN_RUNS_SQL = `
  UPDATE agent_runs
     SET status = 'failed',
         error_code = 'TRANSIENT',
         error_summary = 'Process restarted before run completed',
         finished_at = now()
   WHERE status IN ('queued', 'accepted', 'running')
  RETURNING id::text AS id, session_id::text AS session_id
`;

const FAIL_ORPHAN_MESSAGES_SQL = `
  UPDATE agent_messages
     SET status = 'failed'
   WHERE run_id = ANY($1::uuid[])
     AND status IN ('accepted', 'streaming')
`;

const CLEAR_ORPHAN_SESSIONS_SQL = `
  UPDATE agent_sessions
     SET lock_owner = NULL,
         lock_expires_at = NULL,
         active_run_id = NULL
   WHERE id = ANY($1::uuid[])
`;

/**
 * Recover all in-flight runs left behind after an unclean process restart on startup.
 *
 * Phase 1 assumes a single `agent-api` replica: running this unconditionally lets an immediate
 * restart clear runs within the dead process's 60s lease TTL. Phase 2+ multi-replica deployments
 * must scope recovery by `lock_owner` instance prefix or expired `lock_expires_at` so a
 * rolling restart of one replica never fails runs owned by a live peer.
 */
export async function recoverOrphanedRunsOnStartup(pool: pg.Pool): Promise<number> {
  return withTransaction(pool, async (client) => {
    const res = await client.query<OrphanedRunRow>(FAIL_ORPHAN_RUNS_SQL);
    if (res.rows.length === 0) {
      return 0;
    }
    const runIds = res.rows.map((row) => row.id);
    const sessionIds = [...new Set(res.rows.map((row) => row.session_id))];
    await client.query(FAIL_ORPHAN_MESSAGES_SQL, [runIds]);
    await client.query(CLEAR_ORPHAN_SESSIONS_SQL, [sessionIds]);
    return res.rows.length;
  });
}
