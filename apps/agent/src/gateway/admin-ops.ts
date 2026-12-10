import type pg from "pg";
import { z } from "zod";
import { getEvalSummary, listEvalRecords, updateEvalReviewStatus } from "../store/evals.js";
import { listInboundEvents, resetInboundEventForReplay } from "../store/events.js";
import { PgJobQueue } from "../store/queue.js";
import { StoreConflictError, StoreNotFoundError, StoreValidationError, type EvalReviewStatus } from "../store/types.js";
import { AGENT_JOBS_CATALOG, parseAdminBody, parseIntQuery } from "./admin-schemas.js";
import { dispatchDomainSideEffects } from "./internal-events.js";

export interface HttpJsonResponse {
  readonly statusCode: number;
  readonly body: unknown;
}

export interface AdminOpsDeps {
  readonly pool: pg.Pool;
  readonly jobQueue?: PgJobQueue;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TriggerJobSchema = z.object({
  job_name: z.enum(["hitl-reconciler", "horizon-evaluator", "eval-sampler", "event-purger", "proactive-coach", "macro-planner"]),
  payload: z.record(z.string(), z.unknown()).default({}),
});

const PatchEvalSchema = z.object({
  review_status: z.enum(["pending", "reviewed", "archived", "golden_candidate"]),
  reviewer_note: z.string().max(500).nullable().optional(),
});

function requireUuid(raw: string | undefined, label: string): string {
  if (!raw || !UUID_RE.test(raw)) throw new StoreValidationError(`${label} must be a valid UUID`);
  return raw;
}

function getQueue(deps: AdminOpsDeps): PgJobQueue {
  return deps.jobQueue ?? new PgJobQueue(deps.pool);
}

async function handleJobsPost(deps: AdminOpsDeps, segments: ReadonlyArray<string>, rawBody: Buffer): Promise<HttpJsonResponse | null> {
  if (segments.length === 3 && segments[2] === "trigger") {
    const input = parseAdminBody(TriggerJobSchema, rawBody);
    const athleteId = typeof input.payload["athlete_id"] === "string" ? input.payload["athlete_id"] : null;
    const out = await getQueue(deps).enqueue(input.job_name, input.payload, athleteId ? { athleteId } : {});
    return {
      statusCode: 202,
      body: {
        queued: out.queued,
        status: out.status,
        already_pending: out.alreadyPending,
        job_id: out.jobId,
        job_name: input.job_name,
      },
    };
  }
  if (segments.length === 4 && segments[3] === "retry") {
    const jobId = requireUuid(segments[2], "job_id");
    const retried = await getQueue(deps).retryJob(jobId);
    if (!retried) throw new StoreNotFoundError(`Retryable failed/cancelled job ${jobId} not found`);
    return { statusCode: 200, body: { retried: true, job_id: jobId } };
  }
  return null;
}

async function handleEventsPost(deps: AdminOpsDeps, segments: ReadonlyArray<string>): Promise<HttpJsonResponse | null> {
  if (segments.length !== 4 || segments[3] !== "replay") return null;
  const eventId = segments[2]?.trim() ?? "";
  if (!eventId) throw new StoreValidationError("event_id is required");
  const reset = await resetInboundEventForReplay(deps.pool, eventId);
  if (!reset) throw new StoreNotFoundError(`Failed inbound event ${eventId} not found`);
  await dispatchDomainSideEffects(
    deps.pool,
    { event_id: reset.event_id, event_type: reset.event_type, subject_id: reset.subject_id, payload: reset.payload_json },
    deps.jobQueue,
  );
  return { statusCode: 200, body: { replayed: true, event: reset } };
}

function parseEvalFilter(raw: string | null): EvalReviewStatus | undefined {
  if (raw === "pending" || raw === "reviewed" || raw === "archived" || raw === "golden_candidate") return raw;
  return undefined;
}

async function handleEvalsRoute(
  deps: AdminOpsDeps,
  method: string,
  segments: ReadonlyArray<string>,
  query: URLSearchParams,
  rawBody: Buffer,
): Promise<HttpJsonResponse | null> {
  if (segments.length === 2 && method === "GET") {
    const limit = parseIntQuery(query, "limit", 40);
    const reviewStatus = parseEvalFilter(query.get("status"));
    const [summary, evals] = await Promise.all([
      getEvalSummary(deps.pool),
      listEvalRecords(deps.pool, { reviewStatus, limit }),
    ]);
    return { statusCode: 200, body: { summary, evals } };
  }
  if (segments.length === 3 && method === "PATCH") {
    const evalId = requireUuid(segments[2], "eval_id");
    const input = parseAdminBody(PatchEvalSchema, rawBody);
    const updated = await updateEvalReviewStatus(deps.pool, evalId, input.review_status, input.reviewer_note);
    if (!updated) throw new StoreNotFoundError(`Eval ${evalId} not found`);
    return { statusCode: 200, body: { eval: updated } };
  }
  return null;
}

export async function dispatchAdminOpsRoute(
  deps: AdminOpsDeps,
  method: string,
  segments: ReadonlyArray<string>,
  query: URLSearchParams,
  rawBody: Buffer,
): Promise<HttpJsonResponse | null> {
  if (segments[1] === "jobs" && method === "GET" && segments.length === 2) {
    const limit = parseIntQuery(query, "limit", 40);
    const [events, queueRuns] = await Promise.all([listInboundEvents(deps.pool, limit), getQueue(deps).listJobs(limit)]);
    return { statusCode: 200, body: { jobs: AGENT_JOBS_CATALOG, events, queueRuns } };
  }
  if (segments[1] === "jobs" && method === "POST") return handleJobsPost(deps, segments, rawBody);
  if (segments[1] === "events" && method === "POST") return handleEventsPost(deps, segments);
  if (segments[1] === "evals") return handleEvalsRoute(deps, method, segments, query, rawBody);
  return null;
}

export function assertQueueConfigured(jobQueue: PgJobQueue | undefined): PgJobQueue {
  if (!jobQueue) throw new StoreConflictError("job queue not initialized");
  return jobQueue;
}
