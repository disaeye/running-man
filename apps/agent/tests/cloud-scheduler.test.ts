import { describe, expect, it, vi } from "vitest";
import { enqueueDueSchedules } from "../src/jobs/scheduler.js";
import type { PgJobQueue } from "../src/store/queue.js";

type ScheduleRow = { last: Date | string | null };

type MockQueue = {
  readonly query: ReturnType<typeof vi.fn>;
  readonly enqueueIfNotPending: ReturnType<typeof vi.fn>;
};

function mockScheduleDb(last: Date | string | null): MockQueue {
  return {
    query: vi.fn(() => Promise.resolve({ rows: [{ last }] as ScheduleRow[] })),
    enqueueIfNotPending: vi.fn(() => Promise.resolve({ queued: true })),
  };
}

describe("enqueueDueSchedules", () => {
  it("enqueues a periodic job when no completed run exists", async () => {
    const mock = mockScheduleDb(null);
    const jobs = await enqueueDueSchedules(
      mock as unknown as PgJobQueue,
      mock as unknown as Parameters<typeof enqueueDueSchedules>[1],
      { hitlMs: 60_000, horizonMs: 60_000, evalMs: 60_000, purgeMs: 60_000 },
      2_000_000,
    );

    expect(jobs).toEqual(["hitl-reconciler", "horizon-evaluator", "eval-sampler", "event-purger"]);
    expect(mock.query).toHaveBeenCalledTimes(4);
    expect(mock.enqueueIfNotPending).toHaveBeenCalledTimes(4);
  });

  it("waits for the completed-job timestamp before the interval elapses", async () => {
    const lastFinished = new Date(1_950_000);
    const mock = mockScheduleDb(lastFinished);
    const jobs = await enqueueDueSchedules(
      mock as unknown as PgJobQueue,
      mock as unknown as Parameters<typeof enqueueDueSchedules>[1],
      { hitlMs: 60_000, horizonMs: 60_000, evalMs: 60_000, purgeMs: 60_000 },
      2_000_000,
    );

    expect(jobs).toEqual([]);
    expect(mock.enqueueIfNotPending).not.toHaveBeenCalled();
  });

  it("does not treat a queued or running job's updated_at as a completed schedule", async () => {
    const lastCompleted = new Date(1_800_000);
    const mock = mockScheduleDb(lastCompleted);
    const jobs = await enqueueDueSchedules(
      mock as unknown as PgJobQueue,
      mock as unknown as Parameters<typeof enqueueDueSchedules>[1],
      { hitlMs: 60_000, horizonMs: 60_000, evalMs: 60_000, purgeMs: 60_000 },
      2_000_000,
    );

    expect(jobs).toHaveLength(4);
  });
});
