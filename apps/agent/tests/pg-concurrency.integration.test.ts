import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { runMigrations } from "../scripts/migrate.js";
import { deterministicEventUuid, runHorizonEvaluationSweep, type HorizonClient } from "../src/capabilities/horizon-evaluator.js";
import { PgJobQueue } from "../src/store/queue.js";
import { purgeAccountInTx } from "../src/store/tombstone.js";
import { StoreConflictError } from "../src/store/types.js";

const PG_TEST_URL = process.env["AGENT_TEST_DATABASE_URL"]?.trim();

describe.skipIf(!PG_TEST_URL)("PostgreSQL concurrency & atomicity integration", () => {
  let pool: pg.Pool;
  let queue: PgJobQueue;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: PG_TEST_URL, max: 12 });
    await pool.query("CREATE EXTENSION IF NOT EXISTS vector");
    await pool.query("CREATE EXTENSION IF NOT EXISTS pg_trgm");
    await runMigrations(pool);
    queue = new PgJobQueue(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  test("PgJobQueue.enqueue serializes behind purgeAccountInTx advisory lock and prevents resurrection", async () => {
    const athleteA = randomUUID();
    const blocker = await pool.connect();
    let settled = false;
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [athleteA]);
      await blocker.query(
        "INSERT INTO deleted_accounts (athlete_id, event_id) VALUES ($1, $2) ON CONFLICT (athlete_id) DO NOTHING",
        [athleteA, "evt-barrier"],
      );
      const enqPromise = queue.enqueue("proactive-coach", { n: 1 }, { athleteId: athleteA }).then((r) => {
        settled = true;
        return r;
      });
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(settled).toBe(false);
      await blocker.query("COMMIT");
      expect(await enqPromise).toEqual({ queued: false, status: "deleted_account", jobId: null, alreadyPending: false });
    } finally {
      blocker.release();
    }

    const athleteB = randomUUID();
    await Promise.allSettled([
      ...Array.from({ length: 15 }, (_, i) => queue.enqueue("proactive-coach", { i }, { athleteId: athleteB })),
      purgeAccountInTx(pool, athleteB, "evt-storm"),
    ]);

    const tomb = await pool.query<{ c: number }>("SELECT COUNT(*)::int AS c FROM deleted_accounts WHERE athlete_id = $1", [athleteB]);
    const residual = await pool.query<{ c: number }>(
      "SELECT COUNT(*)::int AS c FROM agent_background_jobs WHERE athlete_id = ANY($1::uuid[])",
      [[athleteA, athleteB]],
    );
    expect(tomb.rows[0]?.c).toBe(1);
    expect(residual.rows[0]?.c).toBe(0);
    await pool.query("DELETE FROM deleted_accounts WHERE athlete_id = ANY($1::uuid[])", [[athleteA, athleteB]]);
  });

  test("horizon-evaluator commits inbound_events + dedupe job atomically and recovers half-completed state", async () => {
    const athleteH = randomUUID();
    const dedupe = `ms:${athleteH}:2026-12-10`;
    const eventId = deterministicEventUuid(`${athleteH}:${dedupe}`);
    const client: HorizonClient = {
      listActiveAthletes: () => Promise.resolve([athleteH]),
      fetchSignals: (id) => Promise.resolve({
        athlete_id: id, timezone: "Asia/Shanghai", local_day: "2026-12-10", local_hour: 10, data_freshness: "fresh",
        signals: [{ kind: "missed_session", dedupe_key: id === athleteH ? dedupe : `ss:${id}:2026-12-10`, severity: "warning", summary: "漏练" }],
      }),
    };

    await Promise.all([
      runHorizonEvaluationSweep({ pool, horizonClient: client, jobQueue: queue }, { athleteId: athleteH }),
      runHorizonEvaluationSweep({ pool, horizonClient: client, jobQueue: queue }, { athleteId: athleteH }),
    ]);

    const evRow = await pool.query<{ status: string }>("SELECT status FROM inbound_events WHERE event_id = $1", [eventId]);
    const jobsH = await pool.query<{ c: number }>(
      "SELECT COUNT(*)::int AS c FROM agent_background_jobs WHERE job_name = 'proactive-coach' AND dedupe_key = $1",
      [`event:${eventId}`],
    );
    expect(evRow.rowCount).toBe(1);
    expect(evRow.rows[0]?.status).toBe("processed");
    expect(jobsH.rows[0]?.c).toBe(1);

    const athleteC = randomUUID();
    const crashEvId = deterministicEventUuid(`${athleteC}:ss:${athleteC}:2026-12-10`);
    await pool.query("INSERT INTO inbound_events (event_id, event_type, subject_id, payload_json, status) VALUES ($1, 'horizon_sync_stale', $2, '{}'::jsonb, 'received')", [crashEvId, athleteC]);
    await pool.query("INSERT INTO agent_background_jobs (job_name, athlete_id, payload_json, status, dedupe_key) VALUES ('proactive-coach', $1, '{}'::jsonb, 'queued', $2)", [athleteC, `event:${crashEvId}`]);
    await runHorizonEvaluationSweep({ pool, horizonClient: client, jobQueue: queue }, { athleteId: athleteC });

    const crashedEv = await pool.query<{ status: string }>("SELECT status FROM inbound_events WHERE event_id = $1", [crashEvId]);
    const crashedJobs = await pool.query<{ c: number }>("SELECT COUNT(*)::int AS c FROM agent_background_jobs WHERE job_name = 'proactive-coach' AND dedupe_key = $1", [`event:${crashEvId}`]);
    expect(crashedEv.rows[0]?.status).toBe("processed");
    expect(crashedJobs.rows[0]?.c).toBe(1);

    await pool.query("DELETE FROM agent_background_jobs WHERE athlete_id = ANY($1::uuid[])", [[athleteH, athleteC]]);
    await pool.query("DELETE FROM inbound_events WHERE subject_id = ANY($1::uuid[])", [[athleteH, athleteC]]);
  });

  test("enqueueIfNotPending is atomic across concurrent nodes and retryJob maps 23505 to StoreConflictError", async () => {
    await pool.query("DELETE FROM agent_background_jobs WHERE job_name = 'horizon-evaluator' AND athlete_id IS NULL");
    const outcomes = await Promise.all(Array.from({ length: 10 }, () => queue.enqueueIfNotPending("horizon-evaluator", {})));
    expect(outcomes.filter((o) => o.queued && o.status === "queued" && typeof o.jobId === "string")).toHaveLength(1);
    expect(outcomes.filter((o) => o.alreadyPending && o.status === "already_pending")).toHaveLength(9);

    const active = await pool.query<{ c: number }>(
      "SELECT COUNT(*)::int AS c FROM agent_background_jobs WHERE job_name = 'horizon-evaluator' AND athlete_id IS NULL AND dedupe_key IS NULL AND status IN ('queued', 'running')",
    );
    expect(active.rows[0]?.c).toBe(1);

    const failed = await pool.query<{ id: string }>(
      "INSERT INTO agent_background_jobs (job_name, payload_json, status) VALUES ('horizon-evaluator', '{}'::jsonb, 'failed') RETURNING id::text AS id",
    );
    await expect(queue.retryJob(failed.rows[0]?.id ?? "")).rejects.toThrow(StoreConflictError);
    await pool.query("DELETE FROM agent_background_jobs WHERE job_name = 'horizon-evaluator' AND athlete_id IS NULL");
  });

  test("terminal event-deduped hitl-reconciler job ignores duplicate event enqueue and recovers in-place via retryJob", async () => {
    const athleteId = randomUUID();
    const dedupeKey = `event:hitl-${athleteId}`;
    const first = await queue.enqueue("hitl-reconciler", { draft_id: randomUUID(), athlete_id: athleteId }, { athleteId, dedupeKey });
    expect(first.queued).toBe(true);
    const jobId = first.jobId ?? "";
    await pool.query("UPDATE agent_background_jobs SET status = 'failed', attempts = 3 WHERE id = $1", [jobId]);

    const dup = await queue.enqueue("hitl-reconciler", { draft_id: randomUUID(), athlete_id: athleteId }, { athleteId, dedupeKey });
    expect(dup).toEqual({ queued: false, status: "already_pending", jobId: null, alreadyPending: true });
    const countRes = await pool.query<{ c: number }>("SELECT COUNT(*)::int AS c FROM agent_background_jobs WHERE dedupe_key = $1", [dedupeKey]);
    expect(countRes.rows[0]?.c).toBe(1);

    expect(await queue.retryJob(jobId)).toBe(true);
    const recovered = await pool.query<{ status: string; attempts: number }>("SELECT status, attempts FROM agent_background_jobs WHERE id = $1", [jobId]);
    expect(recovered.rows[0]).toEqual({ status: "queued", attempts: 0 });
    await pool.query("DELETE FROM agent_background_jobs WHERE dedupe_key = $1", [dedupeKey]);
  });
});
