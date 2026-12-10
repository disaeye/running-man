import { randomUUID } from "node:crypto";
import type pg from "pg";
import { withTransaction, type QueryExecutor } from "./pg.js";
import { acquireAthleteSharedLock, assertNotDeleted } from "./tombstone.js";
import type { ProactiveDeliveryRecord } from "./types.js";

const PROACTIVE_COLUMNS = `
  id::text AS id, athlete_id::text AS athlete_id, event_id, event_type, status,
  suppression_reason, channel, session_id::text AS session_id, message_id::text AS message_id,
  summary_text, delivered_at::text AS delivered_at, created_at::text AS created_at
`;

export interface RecordProactiveDeliveryInput {
  readonly athleteId: string;
  readonly eventId: string;
  readonly eventType: string;
  readonly status: "delivered" | "suppressed";
  readonly suppressionReason?: string | null;
  readonly channel?: string;
  readonly sessionId?: string | null;
  readonly messageId?: string | null;
  readonly summaryText: string;
}

function buildDeliveryParams(input: RecordProactiveDeliveryInput): unknown[] {
  return [
    input.athleteId,
    input.eventId,
    input.eventType,
    input.status,
    input.suppressionReason ?? null,
    input.channel ?? "in_app",
    input.sessionId ?? null,
    input.messageId ?? null,
    input.summaryText,
    input.status === "delivered" ? new Date().toISOString() : null,
  ];
}

export async function recordProactiveDelivery(
  pool: pg.Pool,
  input: RecordProactiveDeliveryInput,
): Promise<{ readonly created: boolean; readonly record: ProactiveDeliveryRecord }> {
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, input.athleteId);
    await assertNotDeleted(client, input.athleteId);
    const ins = await client.query<ProactiveDeliveryRecord>(
      `INSERT INTO proactive_deliveries (
         athlete_id, event_id, event_type, status, suppression_reason,
         channel, session_id, message_id, summary_text, delivered_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz)
       ON CONFLICT (athlete_id, event_id) DO NOTHING
       RETURNING ${PROACTIVE_COLUMNS}`,
      buildDeliveryParams(input),
    );
    if (ins.rows[0]) return { created: true, record: ins.rows[0] };
    const existing = await client.query<ProactiveDeliveryRecord>(
      `SELECT ${PROACTIVE_COLUMNS} FROM proactive_deliveries WHERE athlete_id = $1 AND event_id = $2`,
      [input.athleteId, input.eventId],
    );
    if (!existing.rows[0]) throw new Error(`Missing proactive delivery for ${input.eventId}`);
    return { created: false, record: existing.rows[0] };
  });
}

export async function countDeliveredToday(db: QueryExecutor, athleteId: string, sinceIso: string): Promise<number> {
  const res = await db.query<{ total: string }>(
    `SELECT COUNT(*)::text AS total
       FROM proactive_deliveries
      WHERE athlete_id = $1
        AND status = 'delivered'
        AND COALESCE(delivered_at, created_at) >= $2::timestamptz`,
    [athleteId, sinceIso],
  );
  return Number.parseInt(res.rows[0]?.total ?? "0", 10);
}

export async function getLastDeliveredAt(db: QueryExecutor, athleteId: string): Promise<string | null> {
  const res = await db.query<{ last_at: string | null }>(
    `SELECT MAX(COALESCE(delivered_at, created_at))::text AS last_at
       FROM proactive_deliveries
      WHERE athlete_id = $1 AND status = 'delivered'`,
    [athleteId],
  );
  return res.rows[0]?.last_at ?? null;
}

export async function listProactiveDeliveries(
  db: QueryExecutor,
  athleteId: string,
  limit = 20,
): Promise<ReadonlyArray<ProactiveDeliveryRecord>> {
  const res = await db.query<ProactiveDeliveryRecord>(
    `SELECT ${PROACTIVE_COLUMNS}
       FROM proactive_deliveries
      WHERE athlete_id = $1 AND status = 'delivered'
      ORDER BY COALESCE(delivered_at, created_at) DESC
      LIMIT $2`,
    [athleteId, Math.max(1, Math.min(limit, 50))],
  );
  return res.rows;
}

async function ensureProactiveSessionId(client: QueryExecutor, athleteId: string, title: string): Promise<string> {
  const existing = await client.query<{ id: string }>(
    `SELECT id::text AS id FROM agent_sessions
      WHERE athlete_id = $1 AND status = 'active'
      ORDER BY updated_at DESC LIMIT 1`,
    [athleteId],
  );
  if (existing.rows[0]?.id) return existing.rows[0].id;
  const created = await client.query<{ id: string }>(
    "INSERT INTO agent_sessions (athlete_id, title) VALUES ($1, $2) RETURNING id::text AS id",
    [athleteId, title.slice(0, 60)],
  );
  if (!created.rows[0]?.id) throw new Error("Failed to create proactive session");
  return created.rows[0].id;
}

export async function appendProactiveAssistantMessage(
  pool: pg.Pool,
  input: { readonly athleteId: string; readonly title: string; readonly contentText: string },
): Promise<{ readonly sessionId: string; readonly messageId: string }> {
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, input.athleteId);
    await assertNotDeleted(client, input.athleteId);
    const sessionId = await ensureProactiveSessionId(client, input.athleteId, input.title);
    const messageId = randomUUID();
    await client.query(
      `INSERT INTO agent_messages (id, session_id, athlete_id, role, run_id, content_text, ui_cards_json, status)
       VALUES ($1, $2, $3, 'assistant', $4, $5, $6::jsonb, $7)`,
      [messageId, sessionId, input.athleteId, null, input.contentText, "[]", "committed"],
    );
    await client.query("UPDATE agent_sessions SET updated_at = now() WHERE id = $1", [sessionId]);
    return { sessionId, messageId };
  });
}
