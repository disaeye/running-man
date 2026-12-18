import type http from "node:http";
import { type IncomingMessage, type ServerResponse } from "node:http";
import type { AgentServerDeps } from "./api-server.js";
import { AgentAuthError, type AgentScope } from "../gateway/auth.js";
import { dispatchAdminRoute, requiredScopeForAdmin } from "../gateway/admin.js";
import { dispatchChatRoute } from "../gateway/chat.js";
import { dispatchInternalRoute } from "../gateway/internal-routes.js";
import { AccountDeletedError, SessionLockError, StoreConflictError, StoreNotFoundError, StoreValidationError } from "../store/types.js";

const MAX_BODY_BYTES = 1024 * 1024;

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  if (res.headersSent) return;
  const encoded = Buffer.from(JSON.stringify(body), "utf-8");
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8", "Content-Length": String(encoded.length) });
  res.end(encoded);
}

async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += buf.length;
    if (size > MAX_BODY_BYTES) throw new StoreValidationError("Request payload exceeds 1 MiB limit");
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
  if (method === "POST" && /^drafts\/[0-9a-f-]{36}\/confirm$/i.test(upstreamPath)) return "agent:draft:confirm";
  return "agent:chat";
}

function statusForError(error: unknown): { statusCode: number; payload: Record<string, string> } {
  if (error instanceof AgentAuthError) return { statusCode: error.statusCode, payload: { error: "unauthorized", message: error.message } };
  if (error instanceof StoreValidationError || error instanceof StoreNotFoundError || error instanceof StoreConflictError || error instanceof SessionLockError || error instanceof AccountDeletedError) {
    return { statusCode: error.statusCode, payload: { error: error.code, message: error.message } };
  }
  return { statusCode: 500, payload: { error: "internal_error", message: error instanceof Error ? error.message : "internal_error" } };
}

async function adminRequest(deps: AgentServerDeps, path: string, query: URLSearchParams, rawBody: Buffer, method: string, subject: string): Promise<{ statusCode: number; body: unknown } | null> {
  return dispatchAdminRoute({
    pool: deps.pool, secretsKey: deps.secretsKey, routerCache: deps.routerCache,
    ...(deps.jobQueue ? { jobQueue: deps.jobQueue } : {}), ...(deps.fetchFn ? { fetchFn: deps.fetchFn } : {}),
  }, method, path, query, rawBody, subject);
}

async function routeAdmin(deps: AgentServerDeps, req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams, rawBody: Buffer): Promise<void> {
  const method = req.method ?? "GET";
  const grant = deps.authVerifier.verify({
    token: headerStr(req, "x-agent-service"), requiredScope: requiredScopeForAdmin(method),
    method, upstreamTarget: query.size ? `${path}?${query}` : path, rawBody,
  });
  const out = await adminRequest(deps, path, query, rawBody, method, grant.subject);
  sendJson(res, out?.statusCode ?? 404, out?.body ?? { error: "not_found" });
}

async function routeChat(deps: AgentServerDeps, req: IncomingMessage, res: ServerResponse, path: string, rawBody: Buffer): Promise<void> {
  const method = (req.method ?? "GET").toUpperCase();
  const upstreamTarget = req.url?.split("/").slice(2).join("/") ?? path;
  const grant = deps.authVerifier.verify({
    token: headerStr(req, "x-agent-service"), requiredScope: resolveScope(path, method), method, upstreamTarget, rawBody,
  });
  const out = await dispatchChatRoute(deps, res, {
    method, path, rawBody, headers: req.headers, athleteId: grant.subject, operationId: grant.operationId,
  });
  if (out) sendJson(res, out.statusCode, out.body);
}

async function dispatchHttp(deps: AgentServerDeps, req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, { ok: true, service: "running-man-agent" });
      return;
    }
    const rawBody = await readRawBody(req);
    const internal = await dispatchInternalRoute(deps, { method: req.method ?? "GET", pathname: url.pathname, rawBody, headers: req.headers });
    if (internal) {
      sendJson(res, internal.statusCode, internal.body);
      return;
    }
    if (url.pathname.startsWith("/v1/admin/")) await routeAdmin(deps, req, res, url.pathname.replace(/^\/v1\//, ""), url.searchParams, rawBody);
    else if (url.pathname.startsWith("/v1/")) await routeChat(deps, req, res, url.pathname.replace(/^\/v1\//, ""), rawBody);
    else sendJson(res, 404, { error: "not_found" });
  } catch (error) {
    const mapped = statusForError(error);
    sendJson(res, mapped.statusCode, mapped.payload);
  }
}

export function createHttpHandler(deps: AgentServerDeps, onRequestFinished?: () => void): http.RequestListener {
  return (req, res) => {
    const method = (req.method ?? "GET").toUpperCase();
    const path = (req.url ?? "").split("?")[0];
    if (onRequestFinished && !["GET", "HEAD", "OPTIONS"].includes(method) && path !== "/internal/tick") res.on("finish", onRequestFinished);
    void dispatchHttp(deps, req, res);
  };
}
