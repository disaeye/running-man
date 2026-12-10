import type pg from "pg";
import { withTransaction, type QueryExecutor } from "./pg.js";
import { acquireAthleteSharedLock, assertNotDeleted } from "./tombstone.js";
import type { InboundEventRecord } from "./types.js";

export interface RecordInboundEventResult {
  readonly duplicate: boolean;
  readonly record: InboundEventRecord;
}

const EVENT_COLUMNS = `
  event_id, event_type, subject_id::text AS subject_id, payload_json, status,
  received_at::text AS received_at, processed_at::text AS processed_at, error_summary
`;

async function insertOrFetchEvent(
  client: QueryExecutor,
  input: { readonly eventId: string; readonly eventType: string; readonly subjectId: string; readonly payloadJson: Record<string, unknown> },
): Promise<RecordInboundEventResult> {
  const inserted = await client.query<InboundEventRecord>(
    `INSERT INTO inbound_events (event_id, event_type, subject_id, payload_json, status)
     VALUES ($1, $2, $3, $4::jsonb, 'received')
     ON CONFLICT (event_id) DO NOTHING
     RETURNING ${EVENT_COLUMNS}`,
    [input.eventId, input.eventType, input.subjectId, JSON.stringify(input.payloadJson)],
  );
  if (inserted.rows[0]) return { duplicate: false, record: inserted.rows[0] };
  const existing = await client.query<InboundEventRecord>(
    `SELECT ${EVENT_COLUMNS} FROM inbound_events WHERE event_id = $1`,
    [input.eventId],
  );
  if (!existing.rows[0]) throw new Error(`Missing inbound event ${input.eventId}`);
  return { duplicate: true, record: existing.rows[0] };
}

export async function recordInboundEventOnClient(
  client: QueryExecutor,
  input: { readonly eventId: string; readonly eventType: string; readonly subjectId: string; readonly payloadJson: Record<string, unknown> },
): Promise<RecordInboundEventResult> {
  return insertOrFetchEvent(client, input);
}

export async function recordInboundEvent(
  pool: pg.Pool,
  input: { readonly eventId: string; readonly eventType: string; readonly subjectId: string; readonly payloadJson: Record<string, unknown> },
): Promise<RecordInboundEventResult> {
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, input.subjectId);
    await assertNotDeleted(client, input.subjectId);
    return recordInboundEventOnClient(client, input);
  });
}

export async function markInboundEventStatus(
  db: QueryExecutor,
  eventId: string,
  status: "processed" | "ignored" | "failed",
  errorSummary?: string,
): Promise<void> {
  await db.query(
    `UPDATE inbound_events
        SET status = $2,
            processed_at = now(),
            error_summary = $3
      WHERE event_id = $1`,
    [eventId, status, errorSummary ?? null],
  );
}

export async function listInboundEvents(db: QueryExecutor, limit = 50): Promise<ReadonlyArray<InboundEventRecord>> {
  const res = await db.query<InboundEventRecord>(
    `SELECT ${EVENT_COLUMNS}
       FROM inbound_events
      ORDER BY received_at DESC
      LIMIT $1`,
    [limit],
  );
  return res.rows;
}

export async function resetInboundEventForReplay(db: QueryExecutor, eventId: string): Promise<InboundEventRecord | null> {
  const res = await db.query<InboundEventRecord>(
    `UPDATE inbound_events
        SET status = 'received',
            processed_at = NULL,
            error_summary = NULL
      WHERE event_id = $1 AND status = 'failed'
     RETURNING ${EVENT_COLUMNS}`,
    [eventId],
  );
  return res.rows[0] ?? null;
}
