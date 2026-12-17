import type pg from "pg";
import type { McpSessionHandle } from "../capabilities/mcp-client.js";
import { signWorkerMcpToken, type WorkerSigningConfig } from "../capabilities/plan-commit-client.js";
import type { PgJobQueue } from "../store/queue.js";

export interface ScheduleIntervals {
  readonly hitlMs?: number | undefined;
  readonly horizonMs?: number | undefined;
  readonly evalMs?: number | undefined;
  readonly purgeMs?: number | undefined;
}

const DEFAULT_HITL_MS = 5 * 60_000;
const DEFAULT_HORIZON_MS = 60 * 60_000;
const DEFAULT_EVAL_MS = 60 * 60_000;
const DEFAULT_PURGE_MS = 6 * 3600_000;

function periodicJobSpecs(intervals: ScheduleIntervals): ReadonlyArray<readonly [string, number]> {
  return [
    ["hitl-reconciler", intervals.hitlMs ?? DEFAULT_HITL_MS],
    ["horizon-evaluator", intervals.horizonMs ?? DEFAULT_HORIZON_MS],
    ["eval-sampler", intervals.evalMs ?? DEFAULT_EVAL_MS],
    ["event-purger", intervals.purgeMs ?? DEFAULT_PURGE_MS],
  ];
}

/** Enqueue only the periodic jobs whose interval has elapsed since the last one. */
export async function enqueueDueSchedules(
  queue: PgJobQueue,
  pool: pg.Pool,
  intervals: ScheduleIntervals = {},
  nowMs: number = Date.now(),
): Promise<ReadonlyArray<string>> {
  const enqueued: string[] = [];
  for (const [jobName, intervalMs] of periodicJobSpecs(intervals)) {
    const res = await pool.query<{ last: Date | string | null }>(
      `SELECT max(finished_at) AS last FROM agent_background_jobs
        WHERE job_name = $1 AND status = 'completed'`,
      [jobName],
    );
    const raw = res.rows[0]?.last ?? null;
    const lastMs = raw ? new Date(raw).getTime() : 0;
    if (nowMs - lastMs < intervalMs) continue;
    const outcome = await queue.enqueueIfNotPending(jobName, {});
    if (outcome.queued) enqueued.push(jobName);
  }
  return enqueued;
}
const WORKER_VALIDATE_TIMEOUT_MS = 12_000;

function internalValidateUrl(mcpUrl: string): string {
  return `${new URL(mcpUrl).origin}/internal/horizon/validate-proposal`;
}

async function callWorkerValidateEndpoint(
  url: string,
  token: string,
  args: Record<string, unknown>,
  fetchFn: typeof fetch,
): Promise<{ readonly text: string; readonly structuredContent?: Record<string, unknown>; readonly isError: boolean }> {
  const res = await fetchFn(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Agent-Service": token },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(WORKER_VALIDATE_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) return { text, isError: true };
  return { text, structuredContent: JSON.parse(text) as Record<string, unknown>, isError: false };
}

export function createWorkerProposalSessionFactory(opts: {
  readonly mcpUrl: string;
  readonly workerSigning?: WorkerSigningConfig | undefined;
  readonly fetchFn?: typeof fetch | undefined;
}): (athleteId: string) => Promise<McpSessionHandle | null> {
  const fetchFn = opts.fetchFn ?? fetch;
  const validateUrl = internalValidateUrl(opts.mcpUrl);
  return (athleteId: string): Promise<McpSessionHandle | null> => {
    if (!opts.workerSigning) return Promise.resolve(null);
    const signing = opts.workerSigning;
    return Promise.resolve({
      listTools: () => Promise.resolve([]),
      callTool: async (name: string, args: Record<string, unknown>) => {
        if (name !== "validate_plan_proposal") return { text: `Unsupported worker tool: ${name}`, isError: true };
        const token = signWorkerMcpToken({ ...signing, subject: athleteId, scope: "mcp:read" });
        return callWorkerValidateEndpoint(validateUrl, token, args, fetchFn);
      },
      close: () => Promise.resolve(),
    });
  };
}

export function startPeriodicSchedules(queue: PgJobQueue, intervals: ScheduleIntervals = {}): () => void {
  const timers = periodicJobSpecs(intervals).map(([jobName, ms]) => {
    const timer = setInterval(() => {
      void queue.enqueueIfNotPending(jobName, {}).catch(() => undefined);
    }, ms);
    timer.unref();
    return timer;
  });
  return () => {
    for (const timer of timers) clearInterval(timer);
  };
}
