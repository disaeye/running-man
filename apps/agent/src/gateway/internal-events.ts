import type pg from "pg";
import { verifyHmacSha256Hex } from "../store/crypto.js";
import { markInboundEventStatus, recordInboundEventOnClient } from "../store/events.js";
import { withTransaction, type QueryExecutor } from "../store/pg.js";
import { invalidatePendingDraftsOnClient } from "../store/plan-drafts.js";
import { insertBackgroundJobOnClient, type PgJobQueue } from "../store/queue.js";
import { acquireAthleteSharedLock, assertNotDeleted, purgeAccountInTx } from "../store/tombstone.js";
import { AccountDeletedError } from "../store/types.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface InternalEventEnvelope {
  readonly event_id: string;
  readonly subject_id: string;
  readonly event_type: string;
  readonly payload?: Record<string, unknown>;
}

export interface InternalEventResult {
  readonly statusCode: number;
  readonly body: Record<string, unknown>;
}

type ParseOutcome =
  | { readonly ok: true; readonly envelope: InternalEventEnvelope }
  | { readonly ok: false; readonly error: "invalid_event_envelope" | "event_id_mismatch" };

function resolveEventId(
  parsed: Partial<InternalEventEnvelope>,
  headerEventId: string,
): { readonly ok: true; readonly eventId: string } | { readonly ok: false; readonly error: "invalid_event_envelope" | "event_id_mismatch" } {
  const headerId = headerEventId.trim();
  const bodyId = typeof parsed.event_id === "string" ? parsed.event_id.trim() : "";
  if (!headerId || !bodyId) return { ok: false, error: "invalid_event_envelope" };
  return headerId === bodyId ? { ok: true, eventId: bodyId } : { ok: false, error: "event_id_mismatch" };
}

function parseEnvelope(rawBody: Buffer, headerEventId: string): ParseOutcome {
  try {
    const parsed = JSON.parse(rawBody.toString("utf-8")) as Partial<InternalEventEnvelope>;
    const idCheck = resolveEventId(parsed, headerEventId);
    if (!idCheck.ok) return idCheck;
    const validMeta = typeof parsed.event_type === "string" && typeof parsed.subject_id === "string" && UUID_RE.test(parsed.subject_id);
    if (!validMeta || !parsed.subject_id || !parsed.event_type) {
      return { ok: false, error: "invalid_event_envelope" };
    }
    return {
      ok: true,
      envelope: { event_id: idCheck.eventId, subject_id: parsed.subject_id, event_type: parsed.event_type, payload: parsed.payload ?? {} },
    };
  } catch {
    return { ok: false, error: "invalid_event_envelope" };
  }
}

function collectEventIds(payload: Record<string, unknown> | undefined): ReadonlyArray<string> {
  const ids: string[] = [];
  if (typeof payload?.["event_id"] === "string" && payload["event_id"]) ids.push(payload["event_id"]);
  if (Array.isArray(payload?.["event_ids"])) {
    for (const item of payload["event_ids"]) {
      if (typeof item === "string" && item) ids.push(item);
    }
  }
  return ids;
}

const PROACTIVE_EVENT_TYPES = new Set([
  "notification_raised",
  "plan_adjustment_proposed",
  "workout_synced",
  "wellness_updated",
]);

function readStrField(payload: Record<string, unknown> | undefined, key: string): string {
  const raw = payload?.[key];
  return typeof raw === "string" ? raw : "";
}

async function enqueueProactiveOnClient(
  client: QueryExecutor,
  envelope: InternalEventEnvelope,
  hasJobQueue: boolean,
): Promise<void> {
  if (!hasJobQueue || !PROACTIVE_EVENT_TYPES.has(envelope.event_type)) return;
  const fallbackSeverity = envelope.event_type === "notification_raised" || envelope.event_type === "plan_adjustment_proposed" ? "warning" : "info";
  const severity = readStrField(envelope.payload, "severity") || fallbackSeverity;
  const summary = readStrField(envelope.payload, "summary") || readStrField(envelope.payload, "rule_type");
  await insertBackgroundJobOnClient(
    client,
    "proactive-coach",
    { athlete_id: envelope.subject_id, event_id: envelope.event_id, event_type: envelope.event_type, severity, summary },
    { athleteId: envelope.subject_id, dedupeKey: `event:${envelope.event_id}` },
  );
}

async function applyDomainSideEffectsOnClient(
  client: QueryExecutor,
  envelope: InternalEventEnvelope,
  hasJobQueue: boolean,
): Promise<void> {
  if (envelope.event_type === "plan_committed") {
    const draftId = envelope.payload?.["draft_id"];
    if (typeof draftId === "string" && draftId && hasJobQueue) {
      await insertBackgroundJobOnClient(
        client,
        "hitl-reconciler",
        { draft_id: draftId, athlete_id: envelope.subject_id },
        { athleteId: envelope.subject_id, dedupeKey: `event:${envelope.event_id}` },
      );
    }
    return;
  }
  if (envelope.event_type === "plan_manually_changed" || envelope.event_type === "plan_adjustment_applied") {
    const eventIds = collectEventIds(envelope.payload);
    if (eventIds.length > 0) {
      await invalidatePendingDraftsOnClient(client, envelope.subject_id, eventIds, envelope.event_type);
    }
    return;
  }
  await enqueueProactiveOnClient(client, envelope, hasJobQueue);
}

export async function dispatchDomainSideEffects(
  pool: pg.Pool,
  envelope: InternalEventEnvelope,
  jobQueue?: PgJobQueue,
): Promise<void> {
  await withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, envelope.subject_id);
    await assertNotDeleted(client, envelope.subject_id);
    await applyDomainSideEffectsOnClient(client, envelope, Boolean(jobQueue));
    await markInboundEventStatus(client, envelope.event_id, "processed");
  });
}

async function processDomainEvent(
  pool: pg.Pool,
  envelope: InternalEventEnvelope,
  jobQueue?: PgJobQueue,
): Promise<InternalEventResult> {
  try {
    const duplicate = await withTransaction(pool, async (client) => {
      await acquireAthleteSharedLock(client, envelope.subject_id);
      await assertNotDeleted(client, envelope.subject_id);
      const recorded = await recordInboundEventOnClient(client, {
        eventId: envelope.event_id, eventType: envelope.event_type, subjectId: envelope.subject_id, payloadJson: envelope.payload ?? {},
      });
      if (recorded.duplicate && recorded.record.status === "processed") return true;
      await applyDomainSideEffectsOnClient(client, envelope, Boolean(jobQueue));
      await markInboundEventStatus(client, envelope.event_id, "processed");
      return false;
    });
    return duplicate ? { statusCode: 200, body: { accepted: true, duplicate: true } } : { statusCode: 200, body: { accepted: true } };
  } catch (error) {
    if (error instanceof AccountDeletedError) return { statusCode: 200, body: { accepted: true, ignored: "account_deleted" } };
    throw error;
  }
}

export async function handleInternalEvent(
  pool: pg.Pool,
  secrets: { readonly eventsSecret: string },
  rawBody: Buffer,
  headers: { readonly eventId: string; readonly signature: string },
  opts?: { readonly jobQueue?: PgJobQueue },
): Promise<InternalEventResult> {
  if (!secrets.eventsSecret || !verifyHmacSha256Hex(rawBody, secrets.eventsSecret, headers.signature)) {
    return { statusCode: 401, body: { error: "invalid_signature" } };
  }
  const parsed = parseEnvelope(rawBody, headers.eventId);
  if (!parsed.ok) return { statusCode: 400, body: { error: parsed.error } };
  if (parsed.envelope.event_type === "account_deleted") {
    const purge = await purgeAccountInTx(pool, parsed.envelope.subject_id, parsed.envelope.event_id);
    return { statusCode: 200, body: { accepted: true, purged: purge } };
  }
  return processDomainEvent(pool, parsed.envelope, opts?.jobQueue);
}
