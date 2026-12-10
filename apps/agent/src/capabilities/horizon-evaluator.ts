import { createHash } from "node:crypto";
import type pg from "pg";
import { markInboundEventStatus, recordInboundEventOnClient } from "../store/events.js";
import { withTransaction } from "../store/pg.js";
import { insertBackgroundJobOnClient, type PgJobQueue } from "../store/queue.js";
import { acquireAthleteSharedLock, assertNotDeleted, isAccountDeleted } from "../store/tombstone.js";
import { AccountDeletedError } from "../store/types.js";
import { signWorkerMcpToken, type WorkerSigningConfig } from "./plan-commit-client.js";

export interface RemoteHorizonSignal {
  readonly kind: string;
  readonly dedupe_key: string;
  readonly severity: string;
  readonly summary: string;
  readonly metadata?: Record<string, unknown>;
}

export interface RemoteHorizonResponse {
  readonly athlete_id: string;
  readonly timezone: string;
  readonly local_day: string;
  readonly local_hour: number;
  readonly data_freshness: "fresh" | "stale";
  readonly signals: ReadonlyArray<RemoteHorizonSignal>;
}

export interface HorizonClient {
  listActiveAthletes(limit?: number): Promise<ReadonlyArray<string>>;
  fetchSignals(athleteId: string): Promise<RemoteHorizonResponse | null>;
}

export interface HorizonSweepSummary {
  readonly athletesChecked: number;
  readonly signalsRecorded: number;
  readonly skippedDeleted: number;
}

const ZERO_UUID = "00000000-0000-0000-0000-000000000000";

function internalHorizonUrl(mcpUrl: string, suffix: string): string {
  return `${new URL(mcpUrl).origin}/internal/horizon/${suffix}`;
}

export function deterministicEventUuid(dedupeKey: string): string {
  const hex = createHash("sha256").update(dedupeKey, "utf-8").digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

async function fetchJsonWithWorkerAuth(
  url: string,
  workerSigning: WorkerSigningConfig,
  subject: string,
  fetchFn: typeof fetch,
): Promise<{ readonly status: number; readonly data: unknown }> {
  const token = signWorkerMcpToken({ ...workerSigning, subject, scope: "mcp:read" });
  const res = await fetchFn(url, {
    method: "GET",
    headers: { "X-Agent-Service": token },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return { status: 404, data: null };
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  return { status: res.status, data: JSON.parse(text) as unknown };
}

function assertWorkerSigning(signing?: WorkerSigningConfig): WorkerSigningConfig {
  if (!signing) throw new Error("AGENT_WORKER signing key is not configured");
  return signing;
}

export function createHorizonClient(opts: {
  readonly mcpUrl: string;
  readonly workerSigning?: WorkerSigningConfig;
  readonly fetchFn?: typeof fetch;
}): HorizonClient {
  const fetchFn = opts.fetchFn ?? fetch;
  return {
    async listActiveAthletes(limit = 200): Promise<ReadonlyArray<string>> {
      const url = internalHorizonUrl(opts.mcpUrl, `athletes?limit=${limit}`);
      const res = await fetchJsonWithWorkerAuth(url, assertWorkerSigning(opts.workerSigning), ZERO_UUID, fetchFn);
      return ((res.data as { readonly athlete_ids?: ReadonlyArray<string> } | null)?.athlete_ids) ?? [];
    },
    async fetchSignals(athleteId: string): Promise<RemoteHorizonResponse | null> {
      const url = internalHorizonUrl(opts.mcpUrl, "signals");
      const res = await fetchJsonWithWorkerAuth(url, assertWorkerSigning(opts.workerSigning), athleteId, fetchFn);
      return (res.data as RemoteHorizonResponse | null) ?? null;
    },
  };
}

async function recordAndEnqueueSignal(
  deps: { readonly pool: pg.Pool; readonly jobQueue?: PgJobQueue },
  athleteId: string,
  localHour: number,
  sig: RemoteHorizonSignal,
): Promise<boolean> {
  const eventId = deterministicEventUuid(`${athleteId}:${sig.dedupe_key}`);
  const eventType = `horizon_${sig.kind}`;
  return withTransaction(deps.pool, async (client) => {
    await acquireAthleteSharedLock(client, athleteId);
    await assertNotDeleted(client, athleteId);
    const recorded = await recordInboundEventOnClient(client, {
      eventId,
      eventType,
      subjectId: athleteId,
      payloadJson: { dedupe_key: sig.dedupe_key, severity: sig.severity, summary: sig.summary, ...(sig.metadata ?? {}) },
    });
    if (recorded.duplicate && recorded.record.status === "processed") return false;
    if (deps.jobQueue) {
      await insertBackgroundJobOnClient(
        client,
        "proactive-coach",
        { athlete_id: athleteId, event_id: eventId, event_type: eventType, severity: sig.severity, summary: sig.summary, local_hour: localHour },
        { athleteId, dedupeKey: `event:${eventId}` },
      );
    }
    await markInboundEventStatus(client, eventId, "processed");
    return true;
  });
}

async function processAthleteHorizon(
  deps: { readonly pool: pg.Pool; readonly horizonClient: HorizonClient; readonly jobQueue?: PgJobQueue },
  athleteId: string,
): Promise<{ readonly signalsRecorded: number; readonly deleted: boolean }> {
  if (await isAccountDeleted(deps.pool, athleteId)) return { signalsRecorded: 0, deleted: true };
  const remote = await deps.horizonClient.fetchSignals(athleteId);
  if (!remote) return { signalsRecorded: 0, deleted: false };
  let count = 0;
  for (const sig of remote.signals) {
    try {
      if (await recordAndEnqueueSignal(deps, athleteId, remote.local_hour, sig)) count += 1;
    } catch (error) {
      if (error instanceof AccountDeletedError) return { signalsRecorded: count, deleted: true };
      throw error;
    }
  }
  return { signalsRecorded: count, deleted: false };
}

export async function runHorizonEvaluationSweep(
  deps: { readonly pool: pg.Pool; readonly horizonClient: HorizonClient; readonly jobQueue?: PgJobQueue },
  opts: { readonly athleteId?: string } = {},
): Promise<HorizonSweepSummary> {
  const athleteIds = opts.athleteId ? [opts.athleteId] : await deps.horizonClient.listActiveAthletes();
  let signalsRecorded = 0;
  let skippedDeleted = 0;
  for (const athleteId of athleteIds) {
    const out = await processAthleteHorizon(deps, athleteId);
    signalsRecorded += out.signalsRecorded;
    if (out.deleted) skippedDeleted += 1;
  }
  return { athletesChecked: athleteIds.length, signalsRecorded, skippedDeleted };
}
