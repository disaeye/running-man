import type pg from "pg";
import { withTransaction, type QueryExecutor } from "./pg.js";
import { acquireAthleteSharedLock, assertNotDeleted } from "./tombstone.js";
import type { DraftRuleIssue, PlanDraftRecord, PlanDraftScope } from "./types.js";

const DRAFT_COLUMNS = `
  id::text AS id, athlete_id::text AS athlete_id, session_id::text AS session_id,
  goal_id::text AS goal_id, scope, status, payload_bytes, payload_sha256,
  diff_summary, warnings_json, notes_json, affected_event_ids, rationale,
  resolution_id::text AS resolution_id, commit_deadline::text AS commit_deadline,
  revision_id::text AS revision_id, resolution_reason, violations_json,
  expires_at::text AS expires_at, resolved_at::text AS resolved_at,
  created_at::text AS created_at, updated_at::text AS updated_at
`;

export interface CreatePlanDraftInput {
  readonly id: string;
  readonly athleteId: string;
  readonly sessionId: string;
  readonly goalId: string;
  readonly scope: PlanDraftScope;
  readonly payloadBytes: string;
  readonly payloadSha256: string;
  readonly diffSummary: ReadonlyArray<string>;
  readonly warnings: ReadonlyArray<DraftRuleIssue>;
  readonly notes: ReadonlyArray<string>;
  readonly affectedEventIds: ReadonlyArray<string>;
  readonly rationale: string;
  readonly expiresAt: string;
}

export async function createPlanDraft(pool: pg.Pool, input: CreatePlanDraftInput): Promise<PlanDraftRecord> {
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, input.athleteId);
    await assertNotDeleted(client, input.athleteId);
    const res = await client.query<PlanDraftRecord>(
      `INSERT INTO plan_drafts (
         id, athlete_id, session_id, goal_id, scope, status, payload_bytes, payload_sha256,
         diff_summary, warnings_json, notes_json, affected_event_ids, rationale, expires_at
       ) VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11, $12, $13)
       RETURNING ${DRAFT_COLUMNS}`,
      [
        input.id, input.athleteId, input.sessionId, input.goalId, input.scope,
        input.payloadBytes, input.payloadSha256, JSON.stringify(input.diffSummary),
        JSON.stringify(input.warnings), JSON.stringify(input.notes),
        [...input.affectedEventIds], input.rationale, input.expiresAt,
      ],
    );
    const row = res.rows[0];
    if (!row) throw new Error("Failed to insert plan_drafts row");
    return row;
  });
}

export async function getPlanDraft(db: QueryExecutor, athleteId: string, draftId: string): Promise<PlanDraftRecord | null> {
  const res = await db.query<PlanDraftRecord>(
    `SELECT ${DRAFT_COLUMNS} FROM plan_drafts WHERE id = $1 AND athlete_id = $2`,
    [draftId, athleteId],
  );
  return res.rows[0] ?? null;
}

export async function listPlanDraftsByIds(
  db: QueryExecutor,
  athleteId: string,
  draftIds: ReadonlyArray<string>,
): Promise<Map<string, PlanDraftRecord>> {
  if (draftIds.length === 0) return new Map();
  const res = await db.query<PlanDraftRecord>(
    `SELECT ${DRAFT_COLUMNS} FROM plan_drafts WHERE athlete_id = $1 AND id = ANY($2::uuid[])`,
    [athleteId, [...new Set(draftIds)]],
  );
  return new Map(res.rows.map((r) => [r.id, r]));
}

export async function transitionDraftToCommitting(
  pool: pg.Pool,
  input: {
    readonly athleteId: string;
    readonly draftId: string;
    readonly payloadSha256: string;
    readonly resolutionId: string;
    readonly commitDeadline: string;
  },
): Promise<PlanDraftRecord | null> {
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, input.athleteId);
    await assertNotDeleted(client, input.athleteId);
    const res = await client.query<PlanDraftRecord>(
      `UPDATE plan_drafts
          SET status = 'committing',
              resolution_id = $4,
              commit_deadline = $5::timestamptz,
              updated_at = now()
        WHERE id = $1 AND athlete_id = $2 AND status = 'pending'
          AND expires_at > clock_timestamp() AND payload_sha256 = $3
       RETURNING ${DRAFT_COLUMNS}`,
      [input.draftId, input.athleteId, input.payloadSha256, input.resolutionId, input.commitDeadline],
    );
    return res.rows[0] ?? null;
  });
}

interface ResolveDraftInput {
  readonly athleteId: string;
  readonly draftId: string;
  readonly resolutionId: string | null;
  readonly nextStatus: "applied" | "expired";
  readonly revisionId: string | null;
  readonly reason: string | null;
  readonly warnings?: ReadonlyArray<DraftRuleIssue>;
  readonly violations?: ReadonlyArray<DraftRuleIssue>;
}

function resolveDraftSqlParams(input: ResolveDraftInput): unknown[] {
  return [
    input.draftId, input.athleteId, input.resolutionId, input.nextStatus,
    input.revisionId, input.reason,
    input.warnings ? JSON.stringify(input.warnings) : null,
    input.violations ? JSON.stringify(input.violations) : null,
  ];
}

export async function resolvePlanDraft(pool: pg.Pool, input: ResolveDraftInput): Promise<PlanDraftRecord | null> {
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, input.athleteId);
    await assertNotDeleted(client, input.athleteId);
    const res = await client.query<PlanDraftRecord>(
      `UPDATE plan_drafts
          SET status = $4,
              revision_id = COALESCE($5::uuid, revision_id),
              resolution_reason = COALESCE($6, resolution_reason),
              warnings_json = COALESCE($7::jsonb, warnings_json),
              violations_json = COALESCE($8::jsonb, violations_json),
              resolved_at = now(), updated_at = now()
        WHERE id = $1 AND athlete_id = $2 AND status = 'committing'
          AND ($3::uuid IS NULL OR resolution_id = $3::uuid)
       RETURNING ${DRAFT_COLUMNS}`,
      resolveDraftSqlParams(input),
    );
    return res.rows[0] ?? null;
  });
}

export async function rejectPlanDraft(pool: pg.Pool, athleteId: string, draftId: string): Promise<PlanDraftRecord | null> {
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, athleteId);
    await assertNotDeleted(client, athleteId);
    const res = await client.query<PlanDraftRecord>(
      `UPDATE plan_drafts
          SET status = 'rejected',
              resolution_reason = 'USER_REJECTED',
              resolved_at = now(),
              updated_at = now()
        WHERE id = $1 AND athlete_id = $2 AND status = 'pending' AND expires_at > clock_timestamp()
       RETURNING ${DRAFT_COLUMNS}`,
      [draftId, athleteId],
    );
    return res.rows[0] ?? null;
  });
}

export async function expirePendingDrafts(db: QueryExecutor): Promise<number> {
  const res = await db.query(
    `UPDATE plan_drafts
        SET status = 'expired',
            resolution_reason = 'TTL_EXPIRED',
            resolved_at = now(),
            updated_at = now()
      WHERE status = 'pending' AND expires_at <= clock_timestamp()`,
  );
  return res.rowCount ?? 0;
}

export async function listStaleCommittingDrafts(db: QueryExecutor, limit = 25): Promise<ReadonlyArray<PlanDraftRecord>> {
  const res = await db.query<PlanDraftRecord>(
    `SELECT ${DRAFT_COLUMNS}
       FROM plan_drafts
      WHERE status = 'committing' AND updated_at < clock_timestamp() - interval '5 seconds'
      ORDER BY updated_at ASC
      LIMIT $1`,
    [limit],
  );
  return res.rows;
}

export async function invalidatePendingDraftsOnClient(
  client: QueryExecutor,
  athleteId: string,
  eventIds: ReadonlyArray<string>,
  reason: string,
): Promise<number> {
  if (eventIds.length === 0) return 0;
  const res = await client.query(
    `UPDATE plan_drafts
        SET status = 'expired',
            resolution_reason = $3,
            resolved_at = now(),
            updated_at = now()
      WHERE athlete_id = $1 AND status = 'pending'
        AND affected_event_ids && $2::text[]`,
    [athleteId, [...eventIds], reason],
  );
  return res.rowCount ?? 0;
}

export async function invalidatePendingDraftsForEvents(
  pool: pg.Pool,
  athleteId: string,
  eventIds: ReadonlyArray<string>,
  reason: string,
): Promise<number> {
  if (eventIds.length === 0) return 0;
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, athleteId);
    await assertNotDeleted(client, athleteId);
    return invalidatePendingDraftsOnClient(client, athleteId, eventIds, reason);
  });
}
