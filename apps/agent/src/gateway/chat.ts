import { randomUUID } from "node:crypto";
import type { IncomingHttpHeaders, ServerResponse } from "node:http";
import { z } from "zod";
import type { PlanCommitClient } from "../capabilities/plan-commit-client.js";
import { selectSkillAndPrompt } from "../capabilities/skill-loader.js";
import { FAKE_CHAT_ROUTE } from "../runtime/faux-runtime.js";
import type { RoutedChatModel } from "../runtime/model-router.js";
import type { SteeringBus } from "../runtime/steering-bus.js";
import { digestRequestPayload } from "../store/crypto.js";
import { findReplayByAthleteClientMessageId, markRunTerminalFallback, type ReplayLookupResult } from "../store/messages.js";
import { listProactiveDeliveries } from "../store/proactive.js";
import { getDailyTokenUsage } from "../store/runs.js";
import { getRuntimeConfig } from "../store/runtime-config.js";
import { createSession, getSession, getSessionMessages, listSessions } from "../store/sessions.js";
import { assertNotDeleted } from "../store/tombstone.js";
import { StoreConflictError, StoreValidationError, type RuntimeConfigRecord } from "../store/types.js";
import type { HttpJsonResponse } from "./admin.js";
import { type ChatTurnDeps, headerValue, runLeasedChatTurn } from "./chat-turn.js";
import { dispatchDraftRoute, type DraftRouteDeps } from "./draft-routes.js";
import { dispatchMemoryRoute } from "./memory-routes.js";
import { hydrateMessagesDraftCards, streamReplaySse } from "./sse-adapter.js";
import { handleSteerRoute } from "./steer-route.js";

export type ChatGatewayDeps = ChatTurnDeps & {
  readonly planClient?: PlanCommitClient;
  readonly steeringBus?: SteeringBus;
};

const ChatInputSchema = z.object({
  session_id: z.uuid().optional(),
  client_message_id: z.uuid(),
  message: z.string().trim().min(1).max(8000),
});

function parseJsonBody<T>(schema: z.ZodType<T>, rawBody: Buffer): T {
  let json: unknown;
  try {
    json = JSON.parse(rawBody.toString("utf-8"));
  } catch {
    throw new StoreValidationError("Malformed JSON request body");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new StoreValidationError(parsed.error.issues[0]?.message ?? "Invalid payload");
  }
  return parsed.data;
}

async function loadChatPreconditions(
  deps: ChatGatewayDeps,
  athleteId: string,
  messageText: string,
): Promise<
  | { readonly ok: false; readonly response: HttpJsonResponse }
  | { readonly ok: true; readonly config: RuntimeConfigRecord; readonly route: RoutedChatModel }
> {
  await assertNotDeleted(deps.pool, athleteId);
  const config = await getRuntimeConfig(deps.pool);
  if (!config.agent_enabled) {
    return { ok: false, response: { statusCode: 503, body: { error: "agent_disabled" } } };
  }
  const usage = await getDailyTokenUsage(deps.pool, athleteId);
  if (usage.tokens >= config.default_daily_budget_tokens || usage.costUsd >= config.daily_cost_cap_usd) {
    return { ok: false, response: { statusCode: 429, body: { error: "budget_exceeded" } } };
  }
  const prelimSkill = selectSkillAndPrompt(deps.skills, messageText);
  const preferFast = prelimSkill.activeSkillName === null;
  const route = (await deps.routerCache.resolveChatRoute(preferFast)) ?? (deps.fakeModel ? FAKE_CHAT_ROUTE : null);
  if (!route) {
    return { ok: false, response: { statusCode: 503, body: { error: "model_unconfigured" } } };
  }
  return { ok: true, config, route };
}

async function handleInFlightReplay(
  deps: ChatGatewayDeps,
  res: ServerResponse,
  replay: ReplayLookupResult,
  requestId: string,
): Promise<{ readonly earlyResponse: HttpJsonResponse | null }> {
  if (replay.sessionLeaseActive) {
    return { earlyResponse: { statusCode: 409, body: { error: "run_in_progress", message: "消息仍在处理中" } } };
  }
  const summary = "会话租约已过期，请重试发送";
  if (replay.run) {
    await markRunTerminalFallback(deps.pool, {
      runId: replay.run.id, userMessageId: replay.userMessage.id, status: "failed",
      errorCode: "TRANSIENT", errorSummary: summary, latencyMs: 0,
    });
  }
  const failedReplay: ReplayLookupResult = {
    ...replay,
    userMessage: { ...replay.userMessage, status: "failed" },
    run: replay.run ? { ...replay.run, status: "failed", error_code: "TRANSIENT", error_summary: summary } : null,
  };
  streamReplaySse(res, deps.sseRetryMs, failedReplay, requestId);
  return { earlyResponse: null };
}

async function emitMatchedReplay(
  deps: ChatGatewayDeps,
  res: ServerResponse,
  athleteId: string,
  input: z.infer<typeof ChatInputSchema>,
  replay: ReplayLookupResult,
  requestId: string,
): Promise<{ readonly earlyResponse: HttpJsonResponse | null }> {
  if (input.session_id && replay.userMessage.session_id !== input.session_id) {
    throw new StoreConflictError("client_message_id already bound to another session");
  }
  const status = replay.run?.status;
  if (status === "running" || status === "queued" || status === "accepted") {
    return handleInFlightReplay(deps, res, replay, requestId);
  }
  const hydratedAsst = replay.assistantMessage
    ? (await hydrateMessagesDraftCards(deps.pool, athleteId, [replay.assistantMessage]))[0] ?? replay.assistantMessage
    : null;
  streamReplaySse(res, deps.sseRetryMs, { ...replay, assistantMessage: hydratedAsst }, requestId);
  return { earlyResponse: null };
}

async function resolveOrReplaySession(
  deps: ChatGatewayDeps,
  res: ServerResponse,
  athleteId: string,
  input: z.infer<typeof ChatInputSchema>,
  digest: string,
  requestId: string,
): Promise<{ readonly sessionId: string } | { readonly earlyResponse: HttpJsonResponse | null }> {
  const replay = await findReplayByAthleteClientMessageId(deps.pool, athleteId, input.client_message_id, digest);
  if (replay) return emitMatchedReplay(deps, res, athleteId, input, replay, requestId);
  if (!input.session_id) {
    const created = await createSession(deps.pool, athleteId, input.message.slice(0, 60));
    return { sessionId: created.id };
  }
  await getSession(deps.pool, input.session_id, athleteId);
  return { sessionId: input.session_id };
}

async function handlePostChat(
  deps: ChatGatewayDeps,
  res: ServerResponse,
  rawBody: Buffer,
  headers: IncomingHttpHeaders,
  athleteId: string,
  operationId: string,
): Promise<HttpJsonResponse | null> {
  const input = parseJsonBody(ChatInputSchema, rawBody);
  if (operationId !== input.client_message_id) throw new StoreConflictError("operation_id does not match client_message_id");
  const pre = await loadChatPreconditions(deps, athleteId, input.message);
  if (!pre.ok) return pre.response;
  const requestId = headerValue(headers, "x-request-id") || randomUUID();
  const digest = digestRequestPayload({ message: input.message });
  const target = await resolveOrReplaySession(deps, res, athleteId, input, digest, requestId);
  if ("earlyResponse" in target) return target.earlyResponse;
  await runLeasedChatTurn(deps, res, {
    sessionId: target.sessionId, athleteId, clientMessageId: input.client_message_id, digest,
    message: input.message, headers, requestId, config: pre.config, route: pre.route,
  });
  return null;
}

async function handleGetSession(deps: ChatGatewayDeps, sessionId: string, athleteId: string): Promise<HttpJsonResponse> {
  const [session, rawMessages] = await Promise.all([
    getSession(deps.pool, sessionId, athleteId),
    getSessionMessages(deps.pool, sessionId, athleteId),
  ]);
  const messages = await hydrateMessagesDraftCards(deps.pool, athleteId, rawMessages);
  return { statusCode: 200, body: { session, messages } };
}

function buildDraftRouteDeps(deps: ChatGatewayDeps): DraftRouteDeps {
  return {
    pool: deps.pool,
    ...(deps.planClient ? { planClient: deps.planClient } : {}),
    ...(deps.jobQueue ? { jobQueue: deps.jobQueue } : {}),
  };
}

async function dispatchProfileOrDraftRoute(
  deps: ChatGatewayDeps,
  req: {
    readonly method: string;
    readonly path: string;
    readonly rawBody: Buffer;
    readonly headers: IncomingHttpHeaders;
    readonly athleteId: string;
    readonly operationId: string;
  },
): Promise<HttpJsonResponse | null> {
  if (req.path.startsWith("drafts/")) {
    return (await dispatchDraftRoute(buildDraftRouteDeps(deps), req)) ?? { statusCode: 404, body: { error: "not_found" } };
  }
  if (req.path === "preferences" || req.path.startsWith("memories")) {
    return (await dispatchMemoryRoute(deps.pool, req.method, req.path, req.rawBody, req.athleteId)) ?? { statusCode: 404, body: { error: "not_found" } };
  }
  return null;
}

async function tryDispatchSecondaryRoute(
  deps: ChatGatewayDeps,
  req: {
    readonly method: string;
    readonly path: string;
    readonly rawBody: Buffer;
    readonly headers: IncomingHttpHeaders;
    readonly athleteId: string;
    readonly operationId: string;
  },
): Promise<HttpJsonResponse | null> {
  if (req.path === "proactive" && req.method === "GET") {
    return { statusCode: 200, body: { items: await listProactiveDeliveries(deps.pool, req.athleteId, 20) } };
  }
  if (req.path === "chat/steer" && req.method === "POST") {
    const steerDeps = { pool: deps.pool, activeRuns: deps.activeRuns, ...(deps.steeringBus ? { steeringBus: deps.steeringBus } : {}) };
    return handleSteerRoute(steerDeps, req.rawBody, req.athleteId);
  }
  return dispatchProfileOrDraftRoute(deps, req);
}

export async function dispatchChatRoute(
  deps: ChatGatewayDeps,
  res: ServerResponse,
  req: {
    readonly method: string;
    readonly path: string;
    readonly rawBody: Buffer;
    readonly headers: IncomingHttpHeaders;
    readonly athleteId: string;
    readonly operationId: string;
  },
): Promise<HttpJsonResponse | null> {
  if (req.path === "sessions" && req.method === "GET") {
    return { statusCode: 200, body: { sessions: await listSessions(deps.pool, req.athleteId) } };
  }
  const sessMatch = /^sessions\/([0-9a-f-]{36})$/i.exec(req.path);
  if (sessMatch?.[1] && req.method === "GET") {
    return handleGetSession(deps, sessMatch[1], req.athleteId);
  }
  if (req.path === "chat" && req.method === "POST") {
    return handlePostChat(deps, res, req.rawBody, req.headers, req.athleteId, req.operationId);
  }
  return (await tryDispatchSecondaryRoute(deps, req)) ?? { statusCode: 404, body: { error: "not_found" } };
}
