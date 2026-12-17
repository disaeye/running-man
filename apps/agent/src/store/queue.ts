import type pg from "pg";
import { withTransaction, type QueryExecutor } from "./pg.js";
import { acquireAthleteSharedLock, isAccountDeleted } from "./tombstone.js";
import { StoreConflictError, StoreNotFoundError } from "./types.js";

export type BackgroundJobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

export interface AgentJobRecord {
  readonly id: string;
  readonly job_name: string;
  readonly athlete_id: string | null;
  readonly payload_json: Record<string, unknown>;
  readonly status: BackgroundJobStatus;
  readonly attempts: number;
  readonly max_attempts: number;
  readonly run_after: string;
  readonly locked_at: string | null;
  readonly locked_by: string | null;
  readonly last_error: string | null;
  readonly dedupe_key?: string | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly finished_at?: string | null;
}

export interface QueueEnqueueOptions {
  readonly athleteId?: string | null;
  readonly runAfter?: Date;
  readonly maxAttempts?: number;
  readonly dedupeKey?: string | null | undefined;
}

export type EnqueueStatus = "queued" | "already_pending" | "deleted_account";

export interface EnqueueOutcome {
  readonly queued: boolean;
  readonly status: EnqueueStatus;
  readonly jobId: string | null;
  readonly alreadyPending: boolean;
}

export type JobHandler = (job: AgentJobRecord) => Promise<void>;

export interface Queue {
  enqueue(jobName: string, payload: Record<string, unknown>, opts?: QueueEnqueueOptions): Promise<EnqueueOutcome>;
  enqueueIfNotPending(jobName: string, payload: Record<string, unknown>, opts?: QueueEnqueueOptions): Promise<EnqueueOutcome>;
  register(jobName: string, handler: JobHandler): void;
  runNext(workerId: string): Promise<boolean>;
  listJobs(limit?: number): Promise<ReadonlyArray<AgentJobRecord>>;
  retryJob(jobId: string): Promise<boolean>;
  start(workerId: string, pollMs?: number): void;
  stop(): Promise<void>;
}

const DELETED_ENQUEUE_OUTCOME: EnqueueOutcome = {
  queued: false,
  status: "deleted_account",
  jobId: null,
  alreadyPending: false,
};

function toEnqueueOutcome(jobId: string | null): EnqueueOutcome {
  if (jobId) return { queued: true, status: "queued", jobId, alreadyPending: false };
  return { queued: false, status: "already_pending", jobId: null, alreadyPending: true };
}

const JOB_COLS = `
  id::text AS id, job_name, athlete_id::text AS athlete_id, payload_json, status,
  attempts, max_attempts, run_after::text AS run_after, locked_at::text AS locked_at,
  created_at::text AS created_at, updated_at::text AS updated_at,
  finished_at::text AS finished_at
`;
export async function insertBackgroundJobOnClient(
  client: QueryExecutor,
  jobName: string,
  payload: Record<string, unknown>,
  opts: QueueEnqueueOptions = {},
): Promise<string | null> {
  const res = await client.query<{ id: string }>(
    `INSERT INTO agent_background_jobs (job_name, athlete_id, payload_json, max_attempts, run_after, dedupe_key)
     VALUES ($1, $2, $3::jsonb, $4, COALESCE($5::timestamptz, now()), $6)
     ON CONFLICT DO NOTHING
     RETURNING id::text AS id`,
    [
      jobName,
      opts.athleteId ?? null,
      JSON.stringify(payload),
      opts.maxAttempts ?? 3,
      opts.runAfter?.toISOString() ?? null,
      opts.dedupeKey ?? null,
    ],
  );
  return res.rows[0]?.id ?? null;
}

const RETRY_DELAY_SEC: ReadonlyArray<number> = [30, 120, 300];

export class PgJobQueue implements Queue {
  private readonly handlers = new Map<string, JobHandler>();
  private timer: NodeJS.Timeout | null = null;
  private draining: Promise<void> | null = null;
  private onEnqueued: (() => void) | null = null;
  private wakeSuspensions = 0;

  constructor(private readonly pool: pg.Pool) {}

  register(jobName: string, handler: JobHandler): void {
    this.handlers.set(jobName, handler);
  }

  /** Wake callback for event-driven (no polling) cloud deployments. */
  setOnEnqueued(callback: (() => void) | null): void {
    this.onEnqueued = callback;
  }

  suspendEnqueueWakeups(): () => void {
    this.wakeSuspensions += 1;
    let resumed = false;
    return () => {
      if (resumed) return;
      resumed = true;
      this.wakeSuspensions = Math.max(0, this.wakeSuspensions - 1);
    };
  }

  async enqueue(jobName: string, payload: Record<string, unknown>, opts: QueueEnqueueOptions = {}): Promise<EnqueueOutcome> {
    let outcome: EnqueueOutcome;
    if (opts.athleteId) {
      const aid = opts.athleteId;
      outcome = await withTransaction(this.pool, async (client) => {
        await acquireAthleteSharedLock(client, aid);
        if (await isAccountDeleted(client, aid)) return DELETED_ENQUEUE_OUTCOME;
        return toEnqueueOutcome(await insertBackgroundJobOnClient(client, jobName, payload, opts));
      });
    } else {
      outcome = toEnqueueOutcome(await insertBackgroundJobOnClient(this.pool, jobName, payload, opts));
    }
    if (outcome.queued && this.wakeSuspensions === 0) this.onEnqueued?.();
    return outcome;
  }

  enqueueIfNotPending(
    jobName: string,
    payload: Record<string, unknown>,
    opts: QueueEnqueueOptions = {},
  ): Promise<EnqueueOutcome> {
    return this.enqueue(jobName, payload, opts);
  }

  private async claimNext(workerId: string): Promise<AgentJobRecord | null> {
    return withTransaction(this.pool, async (client) => {
      const res = await client.query<AgentJobRecord>(
        `UPDATE agent_background_jobs
            SET status = 'running', attempts = attempts + 1, locked_at = now(), locked_by = $1, updated_at = now()
          WHERE id = (
            SELECT id FROM agent_background_jobs
             WHERE status = 'queued' AND run_after <= now()
             ORDER BY created_at ASC FOR UPDATE SKIP LOCKED LIMIT 1
          )
         RETURNING ${JOB_COLS}`,
        [workerId],
      );
      return res.rows[0] ?? null;
    });
  }

  private async markFinished(job: AgentJobRecord, status: "completed" | "cancelled", error?: string): Promise<void> {
    await this.pool.query(
      `UPDATE agent_background_jobs SET status = $2, last_error = $3, finished_at = now(), locked_at = NULL, locked_by = NULL, updated_at = now() WHERE id = $1`,
      [job.id, status, error ?? null],
    );
  }

  private async handleJobFailure(job: AgentJobRecord, err: unknown): Promise<void> {
    const msg = (err instanceof Error ? err.message : String(err)).slice(0, 400);
    if (job.attempts < job.max_attempts) {
      const sec = RETRY_DELAY_SEC[job.attempts - 1] ?? 300;
      const runAfter = new Date(Date.now() + sec * 1000).toISOString();
      await this.pool.query(
        `UPDATE agent_background_jobs
            SET status = 'queued', run_after = $2::timestamptz, last_error = $3, finished_at = NULL, locked_at = NULL, locked_by = NULL, updated_at = now()
          WHERE id = $1`,
        [job.id, runAfter, msg],
      );
      return;
    }
    await this.pool.query(
      `UPDATE agent_background_jobs SET status = 'failed', last_error = $2, finished_at = now(), locked_at = NULL, locked_by = NULL, updated_at = now() WHERE id = $1`,
      [job.id, msg],
    );
  }

  async runNext(workerId: string): Promise<boolean> {
    const job = await this.claimNext(workerId);
    if (!job) return false;
    if (job.athlete_id && (await isAccountDeleted(this.pool, job.athlete_id))) {
      await this.markFinished(job, "cancelled", "account_deleted");
      return true;
    }
    const handler = this.handlers.get(job.job_name);
    if (!handler) {
      await this.pool.query(
        "UPDATE agent_background_jobs SET status = 'failed', last_error = $2, finished_at = now(), updated_at = now() WHERE id = $1",
        [job.id, `No handler registered for ${job.job_name}`],
      );
      return true;
    }
    try {
      await handler(job);
      await this.pool.query(
        `UPDATE agent_background_jobs SET status = 'completed', finished_at = now(), last_error = NULL, locked_at = NULL, locked_by = NULL, updated_at = now() WHERE id = $1`,
        [job.id],
      );
    } catch (error) {
      await this.handleJobFailure(job, error);
    }
    return true;
  }

  async listJobs(limit = 40): Promise<ReadonlyArray<AgentJobRecord>> {
    const res = await (this.pool as QueryExecutor).query<AgentJobRecord>(
      `SELECT ${JOB_COLS} FROM agent_background_jobs ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    return res.rows;
  }

  async retryJob(jobId: string): Promise<boolean> {
    try {
      const res = await this.pool.query(
        `UPDATE agent_background_jobs
            SET status = 'queued', attempts = 0, run_after = now(), last_error = NULL, finished_at = NULL, updated_at = now()
          WHERE id = $1 AND status IN ('failed', 'cancelled')`,
        [jobId],
      );
      if ((res.rowCount ?? 0) === 0) throw new StoreNotFoundError(`Retryable job ${jobId} not found`);
      return true;
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error ? (error as { code?: unknown }).code : undefined;
      if (code === "23505") throw new StoreConflictError("A pending run for this job is already queued or running");
      throw error;
    }
  }

  start(workerId: string, pollMs = 5000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (this.draining) return;
      this.draining = this.runNext(workerId)
        .then(() => undefined, () => undefined)
        .finally(() => { this.draining = null; });
    }, pollMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.draining) await this.draining;
  }
}
