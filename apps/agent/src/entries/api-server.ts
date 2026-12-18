import http from "node:http";
import { fileURLToPath } from "node:url";
import type pg from "pg";
import { runMigrations } from "../../scripts/migrate.js";
import { createHorizonClient } from "../capabilities/horizon-evaluator.js";
import { createHttpMcpConnector, type McpConnector } from "../capabilities/mcp-client.js";
import { createPlanCommitClient, type PlanCommitClient } from "../capabilities/plan-commit-client.js";
import { loadSkillsFromDir, type LoadedSkill } from "../capabilities/skill-loader.js";
import { AgentAuthVerifier } from "../gateway/auth.js";
import { GuardrailEngine } from "../gateway/guardrails.js";
import { createAgentWorkerRuntime } from "../jobs/worker-runtime.js";
import { createQueueDrainer } from "../jobs/cloud-control.js";
import { createWorkerProposalSessionFactory, startPeriodicSchedules, type ScheduleIntervals } from "../jobs/scheduler.js";
import { ActiveRunRegistry } from "../runtime/agent-runner.js";
import { ModelRouterCache } from "../runtime/model-router.js";
import { SteeringBus } from "../runtime/steering-bus.js";
import { initTelemetry, type TelemetryHandle } from "../runtime/telemetry.js";
import { createAgentPool, subscribeConfigChanged, subscribeSteering } from "../store/pg.js";
import type { PgJobQueue } from "../store/queue.js";
import { recoverOrphanedRunsOnStartup } from "../store/run-recovery.js";
import { loadAgentConfig, type AgentServerConfig } from "./config.js";
import { createHttpHandler } from "./http-handler.js";



export interface AgentServerDeps {
  readonly pool: pg.Pool;
  readonly authVerifier: AgentAuthVerifier;
  readonly routerCache: ModelRouterCache;
  readonly guardrails: GuardrailEngine;
  readonly activeRuns: ActiveRunRegistry;
  readonly mcpConnector: McpConnector | null;
  readonly planClient?: PlanCommitClient;
  readonly steeringBus?: SteeringBus;
  readonly skills: ReadonlyArray<LoadedSkill>;
  readonly jobQueue?: PgJobQueue;
  schedules?: ScheduleIntervals;
  readonly secretsKey: string;
  readonly eventsSecret: string;
  readonly sseRetryMs: number;
  readonly lockLeaseMs: number;
  readonly fakeModel: boolean;
  readonly fetchFn?: typeof fetch;
}

export function createAgentServer(deps: AgentServerDeps, onRequestFinished?: () => void): http.Server {
  return http.createServer(createHttpHandler(deps, onRequestFinished));
}

function registerShutdownHandlers(
  server: http.Server,
  pool: pg.Pool,
  telemetry: TelemetryHandle,
  unlisten: () => Promise<void>,
  jobQueue?: PgJobQueue,
): void {
  const shutdown = (): void => {
    void (async () => {
      await jobQueue?.stop().catch(() => undefined);
      await unlisten().catch(() => undefined);
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
      await pool.end();
      await telemetry.shutdown();
      process.exit(0);
    })();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

async function subscribeRuntimeNotifications(
  cfg: AgentServerConfig,
  deps: AgentServerDeps,
  steeringBus: SteeringBus,
): Promise<() => Promise<void>> {
  if (!cfg.listenNotifications) return () => Promise.resolve();
  const unlistenConfig = await subscribeConfigChanged(cfg.databaseUrl, () => { deps.routerCache.invalidate(); });
  const unlistenSteer = await subscribeSteering(cfg.databaseUrl, (raw) => { steeringBus.handleRemotePayload(raw); });
  return async () => {
    await Promise.allSettled([unlistenConfig(), unlistenSteer()]);
  };
}

async function buildRuntimeDeps(
  cfg: AgentServerConfig,
  pool: pg.Pool,
  routerCache: ModelRouterCache,
  extra?: { readonly jobQueue?: PgJobQueue; readonly planClient?: PlanCommitClient; readonly activeRuns?: ActiveRunRegistry; readonly steeringBus?: SteeringBus },
): Promise<AgentServerDeps> {
  const skills = await loadSkillsFromDir(cfg.skillsDir);
  return {
    pool, authVerifier: new AgentAuthVerifier(cfg.trustedKeys), routerCache, guardrails: new GuardrailEngine(cfg.guardrailsPath),
    activeRuns: extra?.activeRuns ?? new ActiveRunRegistry(), mcpConnector: createHttpMcpConnector(cfg.mcpUrl), skills,
    ...(extra?.jobQueue ? { jobQueue: extra.jobQueue } : {}), ...(extra?.planClient ? { planClient: extra.planClient } : {}),
    ...(extra?.steeringBus ? { steeringBus: extra.steeringBus } : {}),
    secretsKey: cfg.secretsKey, eventsSecret: cfg.eventsSecret, sseRetryMs: cfg.sseRetryMs, lockLeaseMs: cfg.lockLeaseMs, fakeModel: cfg.fakeModel,
  };
}

async function startServer(): Promise<void> {
  const cfg = loadAgentConfig();
  const telemetry = initTelemetry(cfg.otlpEndpoint, cfg.otlpServiceName);
  const pool = createAgentPool(cfg.databaseUrl);
  await runMigrations(pool);
  const recoveredRuns = await recoverOrphanedRunsOnStartup(pool);
  if (recoveredRuns > 0) console.warn(`Recovered ${recoveredRuns} orphaned agent runs on startup`);
  const routerCache = new ModelRouterCache(pool, cfg.secretsKey);
  const activeRuns = new ActiveRunRegistry();
  const steeringBus = new SteeringBus(pool, activeRuns);
  const signingOpts = { mcpUrl: cfg.mcpUrl, ...(cfg.workerSigning ? { workerSigning: cfg.workerSigning } : {}) };
  const planClient = createPlanCommitClient(signingOpts);
  const horizonClient = createHorizonClient(signingOpts);
  const schedules = { horizonMs: cfg.horizonIntervalMs, evalMs: cfg.evalIntervalMs };
  const { queue } = createAgentWorkerRuntime({ pool, routerCache, fakeModel: cfg.fakeModel, lockLeaseMs: cfg.lockLeaseMs, planClient, horizonClient, mcpSessionFactory: createWorkerProposalSessionFactory(signingOpts) });
  const deps = await buildRuntimeDeps(cfg, pool, routerCache, { jobQueue: queue, planClient, activeRuns, steeringBus });
  deps.schedules = schedules;
  const lazyDrain = cfg.inlineWorker ? null : createQueueDrainer(queue);
  if (lazyDrain) queue.setOnEnqueued(lazyDrain.schedule);
  const unlisten = await subscribeRuntimeNotifications(cfg, deps, steeringBus);
  const server = createAgentServer(deps, lazyDrain?.schedule);
  await new Promise<void>((resolve) => { server.listen(cfg.port, cfg.host, resolve); });
  startWorkerRuntime(cfg, queue, schedules);
  console.log(`Agent API listening on http://${cfg.host}:${cfg.port} (inlineWorker=${cfg.inlineWorker})`);
  registerShutdownHandlers(server, pool, telemetry, async () => { await unlisten(); }, queue);
}

function startWorkerRuntime(cfg: AgentServerConfig, queue: PgJobQueue, schedules: ScheduleIntervals): void {
  if (cfg.inlineWorker) {
    startPeriodicSchedules(queue, schedules);
    queue.start("api-inline", 5000);
  }
}

const isEntrypoint = process.argv[1]
  ? fileURLToPath(import.meta.url) === process.argv[1] || process.argv[1].endsWith("api-server.ts") || process.argv[1].endsWith("api-server.js")
  : false;

if (isEntrypoint) {
  void startServer();
}
