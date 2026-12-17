import { timingSafeEqual } from "node:crypto";
import type pg from "pg";
import type { PgJobQueue } from "../store/queue.js";
import { enqueueDueSchedules, type ScheduleIntervals } from "./scheduler.js";

export interface QueueDrainer {
  readonly schedule: () => void;
}

async function drainQueue(
  queue: PgJobQueue,
  workerId: string,
  maxJobs: number | null,
  deadlineMs: number,
): Promise<number> {
  const deadline = Date.now() + deadlineMs;
  let processed = 0;
  while (Date.now() < deadline && (maxJobs === null || processed < maxJobs)) {
    const didWork = await queue.runNext(workerId);
    if (!didWork) break;
    processed += 1;
  }
  return processed;
}

/** Event-driven replacement for the 5s poll loop in free-tier cloud mode. */
export function createQueueDrainer(
  queue: PgJobQueue,
  opts: { readonly deadlineMs?: number; readonly workerId?: string } = {},
): QueueDrainer {
  const deadlineMs = opts.deadlineMs ?? 90_000;
  const workerId = opts.workerId ?? "api-lazy";
  let running: Promise<void> | null = null;
  let pending = false;
  const schedule = (): void => {
    pending = true;
    if (running) return;
    running = (async () => {
      try {
        while (pending) {
          pending = false;
          await drainQueue(queue, workerId, null, deadlineMs);
        }
      } catch (error) {
        console.error("Agent lazy queue drain failed", error);
      } finally {
        running = null;
      }
    })();
  };
  return { schedule };
}

function secretsEqual(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface InternalTickResult {
  readonly statusCode: number;
  readonly body: Record<string, unknown>;
}

export interface InternalTickInput {
  readonly pool: pg.Pool;
  readonly queue: PgJobQueue | undefined;
  readonly eventsSecret: string;
  readonly providedSecret: string;
  readonly schedules?: ScheduleIntervals | undefined;
}

/** Handle POST /internal/tick: enqueue due periodic jobs, then drain the queue. */
export async function handleInternalTick(input: InternalTickInput): Promise<InternalTickResult> {
  if (!secretsEqual(input.providedSecret, input.eventsSecret)) {
    return { statusCode: 401, body: { error: "unauthorized" } };
  }
  if (!input.queue) return { statusCode: 503, body: { error: "job_queue_unavailable" } };
  const releaseWakeups = input.queue.suspendEnqueueWakeups();
  let enqueued: ReadonlyArray<string>;
  try {
    enqueued = await enqueueDueSchedules(input.queue, input.pool, input.schedules ?? {});
  } finally {
    releaseWakeups();
  }
  const processed = await drainQueue(input.queue, "internal-tick", 100, 120_000);
  return { statusCode: 200, body: { ok: true, enqueued, processed } };
}
