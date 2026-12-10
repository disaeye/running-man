import { fileURLToPath } from "node:url";
import { runMigrations } from "../../scripts/migrate.js";
import { createHorizonClient } from "../capabilities/horizon-evaluator.js";
import { createPlanCommitClient } from "../capabilities/plan-commit-client.js";
import { createAgentWorkerRuntime } from "../jobs/worker-runtime.js";
import { createWorkerProposalSessionFactory, startPeriodicSchedules } from "../jobs/scheduler.js";
import { ModelRouterCache } from "../runtime/model-router.js";
import { initTelemetry } from "../runtime/telemetry.js";
import { createAgentPool, subscribeConfigChanged } from "../store/pg.js";
import { loadAgentConfig } from "./config.js";

function registerWorkerShutdown(
  queue: ReturnType<typeof createAgentWorkerRuntime>["queue"],
  unlisten: () => Promise<void>,
  pool: ReturnType<typeof createAgentPool>,
  telemetry: ReturnType<typeof initTelemetry>,
): void {
  const shutdown = (): void => {
    void (async () => {
      await queue.stop();
      await unlisten().catch(() => undefined);
      await pool.end();
      await telemetry.shutdown();
      process.exit(0);
    })();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

async function startWorker(): Promise<void> {
  const cfg = loadAgentConfig();
  const telemetry = initTelemetry(cfg.otlpEndpoint, `${cfg.otlpServiceName}-worker`);
  const pool = createAgentPool(cfg.databaseUrl);
  await runMigrations(pool);
  const routerCache = new ModelRouterCache(pool, cfg.secretsKey);
  const unlisten = await subscribeConfigChanged(cfg.databaseUrl, () => { routerCache.invalidate(); });
  const signingOpts = { mcpUrl: cfg.mcpUrl, ...(cfg.workerSigning ? { workerSigning: cfg.workerSigning } : {}) };
  const { queue } = createAgentWorkerRuntime({
    pool, routerCache, fakeModel: cfg.fakeModel, lockLeaseMs: cfg.lockLeaseMs,
    planClient: createPlanCommitClient(signingOpts), horizonClient: createHorizonClient(signingOpts),
    mcpSessionFactory: createWorkerProposalSessionFactory(signingOpts),
  });
  const stopSchedules = startPeriodicSchedules(queue, { horizonMs: cfg.horizonIntervalMs, evalMs: cfg.evalIntervalMs });
  queue.start("worker-1", 3000);
  console.log("Agent background worker listening on pg queue");
  registerWorkerShutdown(queue, async () => { stopSchedules(); await unlisten(); }, pool, telemetry);
}

const isEntrypoint = process.argv[1]
  ? fileURLToPath(import.meta.url) === process.argv[1] || process.argv[1].endsWith("worker.ts") || process.argv[1].endsWith("worker.js")
  : false;

if (isEntrypoint) {
  void startWorker();
}
