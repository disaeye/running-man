import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import type pg from "pg";
import { runMigrations } from "../../scripts/migrate.js";
import { createHorizonClient } from "../capabilities/horizon-evaluator.js";
import { createHttpMcpConnector, type McpConnector } from "../capabilities/mcp-client.js";
import { createPlanCommitClient, type PlanCommitClient } from "../capabilities/plan-commit-client.js";
import { loadSkillsFromDir, type LoadedSkill } from "../capabilities/skill-loader.js";
import { dispatchAdminRoute, requiredScopeForAdmin } from "../gateway/admin.js";
import { AgentAuthError, AgentAuthVerifier, type AgentScope } from "../gateway/auth.js";
import { dispatchChatRoute } from "../gateway/chat.js";
import { GuardrailEngine } from "../gateway/guardrails.js";
import { dispatchInternalRoute } from "../gateway/internal-routes.js";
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
import { AccountDeletedError, SessionLockError, StoreConflictError, StoreNotFoundError, StoreValidationError } from "../store/types.js";
import { loadAgentConfig, type AgentServerConfig } from "./config.js";

const MAX_BODY_BYTES = 1024 * 1024;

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

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  if (res.headersSent) {
    return;
  }
  const encoded = Buffer.from(JSON.stringify(body), "utf-8");
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(encoded.length),
  });
  res.end(encoded);
}

async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += buf.length;
    if (size > MAX_BODY_BYTES) {
      throw new StoreValidationError("Request payload exceeds 1 MiB limit");
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function headerStr(req: IncomingMessage, key: string): string {
  const raw = req.headers[key.toLowerCase()];
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

function resolveScope(upstreamPath: string, method: string): AgentScope {
  if (upstreamPath.startsWith("admin/")) return requiredScopeForAdmin(method);
  if (method === "POST" && /^drafts\/[0-9a-f-]{36}\/confirm$/i.test(upstreamPath)) {
    return "agent:draft:confirm";
  }
  return "agent:chat";
}

function statusForError(error: unknown): { statusCode: number; payload: Record<string, string> } {
  if (error instanceof AgentAuthError) {
    return { statusCode: error.statusCode, payload: { error: "unauthorized", message: error.message } };
  }
  if (
    error instanceof StoreValidationError ||
    error instanceof StoreNotFoundError ||
    error instanceof StoreConflictError ||
    error instanceof SessionLockError ||
    error instanceof AccountDeletedError
  ) {
    return { statusCode: error.statusCode, payload: { error: error.code, message: error.message } };
  }
  const msg = error instanceof Error ? error.message : "internal_error";
  return { statusCode: 500, payload: { error: "internal_error", message: msg } };
}

async function handleAdminV1(
  deps: AgentServerDeps,
  res: ServerResponse,
  reqInfo: { method: string; path: string; query: URLSearchParams; rawBody: Buffer; subject: string },
): Promise<void> {
  const adminDeps = {
    pool: deps.pool,
    secretsKey: deps.secretsKey,
    routerCache: deps.routerCache,
    ...(deps.jobQueue ? { jobQueue: deps.jobQueue } : {}),
    ...(deps.fetchFn ? { fetchFn: deps.fetchFn } : {}),
  };
  const out = await dispatchAdminRoute(adminDeps, reqInfo.method, reqInfo.path, reqInfo.query, reqInfo.rawBody, reqInfo.subject);
  sendJson(res, out ? out.statusCode : 404, out ? out.body : { error: "not_found" });
}

async function routeV1Request(
  deps: AgentServerDeps,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  rawBody: Buffer,
): Promise<void> {
  const method = (req.method ?? "GET").toUpperCase();
  const upstreamPath = url.pathname.replace(/^\/v1\//, "");
  const upstreamTarget = url.search ? `${upstreamPath}${url.search}` : upstreamPath;
  const grant = deps.authVerifier.verify({
    token: headerStr(req, "x-agent-service"),
    requiredScope: resolveScope(upstreamPath, method),
    method,
    upstreamTarget,
    rawBody,
  });
  if (upstreamPath.startsWith("admin/")) {
    await handleAdminV1(deps, res, { method, path: upstreamPath, query: url.searchParams, rawBody, subject: grant.subject });
    return;
  }
  const chatOut = await dispatchChatRoute(deps, res, {
    method, path: upstreamPath, rawBody, headers: req.headers, athleteId: grant.subject, operationId: grant.operationId,
  });
  if (chatOut !== null) {
    sendJson(res, chatOut.statusCode, chatOut.body);
  }
}

async function dispatchHttp(deps: AgentServerDeps, req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, { ok: true, service: "running-man-agent" });
      return;
    }
    const rawBody = await readRawBody(req);
    const internal = await dispatchInternalRoute(deps, {
      method: req.method ?? "GET", pathname: url.pathname, rawBody, headers: req.headers,
    });
    if (internal) {
      sendJson(res, internal.statusCode, internal.body);
      return;
    }
    if (url.pathname.startsWith("/v1/")) {
      await routeV1Request(deps, req, res, url, rawBody);
      return;
    }
    sendJson(res, 404, { error: "not_found" });
  } catch (error) {
    const mapped = statusForError(error);
    sendJson(res, mapped.statusCode, mapped.payload);
  }
}

export function createAgentServer(deps: AgentServerDeps, onRequestFinished?: () => void): http.Server {
  return http.createServer((req, res) => {
    const method = (req.method ?? "GET").toUpperCase();
    const path = (req.url ?? "").split("?")[0];
    if (onRequestFinished && !["GET", "HEAD", "OPTIONS"].includes(method) && path !== "/internal/tick") {
      res.on("finish", onRequestFinished);
    }
    void dispatchHttp(deps, req, res);
  });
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
