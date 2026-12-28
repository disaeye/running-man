import type pg from "pg";
import { probeEmbeddingBinding } from "../runtime/embedding-client.js";
import { searchModelsDev } from "../capabilities/models-dev.js";
import type { ModelRouterCache } from "../runtime/model-router.js";
import {
  deleteBinding,
  deleteProvider,
  getProviderWithSecret,
  listBindings,
  listProviders,
  upsertBinding,
  upsertProvider,
} from "../store/models.js";
import { getAdminOverviewStats, listAdminRuns } from "../store/runs.js";
import type { PgJobQueue } from "../store/queue.js";
import { getRuntimeConfig, updateRuntimeConfig } from "../store/runtime-config.js";
import { StoreValidationError, type ResolvedModelBinding } from "../store/types.js";
import { dispatchAdminOpsRoute } from "./admin-ops.js";
import {
  BindingInputSchema,
  BindingPurposeSchema,
  ConfigPatchSchema,
  ProviderInputSchema,
  TestProviderSchema,
  parseAdminBody,
  parseIntQuery,
  probeChatBinding,
  probeDecisionBinding,
} from "./admin-schemas.js";
import { dispatchAdminKnowledgeRoute } from "./admin-knowledge.js";
import type { AgentScope } from "./auth.js";

export interface HttpJsonResponse {
  readonly statusCode: number;
  readonly body: unknown;
}

export interface AdminGatewayDeps {
  readonly pool: pg.Pool;
  readonly secretsKey: string;
  readonly routerCache: ModelRouterCache;
  readonly jobQueue?: PgJobQueue;
  readonly fetchFn?: typeof fetch;
}

export function requiredScopeForAdmin(method: string): AgentScope {
  return method.toUpperCase() === "GET" ? "agent:admin:read" : "agent:admin:write";
}

async function handleBindingRoute(
  deps: AdminGatewayDeps,
  method: string,
  segments: ReadonlyArray<string>,
  rawBody: Buffer,
): Promise<HttpJsonResponse | null> {
  if (segments.length === 3 && method === "PUT") {
    const input = parseAdminBody(BindingInputSchema, rawBody);
    const binding = await upsertBinding(deps.pool, input);
    deps.routerCache.invalidate();
    return { statusCode: 200, body: { binding } };
  }
  if (segments.length === 4 && segments[3] && method === "DELETE") {
    const parsed = BindingPurposeSchema.safeParse(segments[3]);
    if (!parsed.success) throw new StoreValidationError(`Invalid model purpose: ${segments[3]}`);
    await deleteBinding(deps.pool, parsed.data);
    deps.routerCache.invalidate();
    return { statusCode: 200, body: { deleted: true, purpose: parsed.data } };
  }
  return null;
}

async function handleModelsRoutes(
  deps: AdminGatewayDeps,
  method: string,
  segments: ReadonlyArray<string>,
  rawBody: Buffer,
): Promise<HttpJsonResponse | null> {
  if (segments.length === 2 && method === "GET") {
    const [providers, bindings] = await Promise.all([listProviders(deps.pool), listBindings(deps.pool)]);
    return { statusCode: 200, body: { providers, bindings } };
  }
  if (segments.length === 2 && method === "POST") {
    const input = parseAdminBody(ProviderInputSchema, rawBody);
    const provider = await upsertProvider(deps.pool, deps.secretsKey, input);
    deps.routerCache.invalidate();
    return { statusCode: 201, body: { provider } };
  }
  if (segments[2] === "bindings") {
    return handleBindingRoute(deps, method, segments, rawBody);
  }
  return null;
}

async function runProviderTest(
  deps: AdminGatewayDeps,
  providerId: string,
  rawBody: Buffer,
): Promise<HttpJsonResponse> {
  const input = parseAdminBody(TestProviderSchema, rawBody);
  const provider = await getProviderWithSecret(deps.pool, deps.secretsKey, providerId);
  const binding: ResolvedModelBinding = {
    purpose: input.purpose === "embedding" ? "embedding" : input.purpose === "decision" ? "decision" : "chat_primary",
    provider_id: provider.id,
    provider_name: provider.name,
    protocol: provider.protocol,
    base_url: provider.base_url,
    api_key: provider.api_key,
    model_id: input.model_id,
    dimensions: input.dimensions ?? null,
    input_cost_per_mtok: null,
    output_cost_per_mtok: null,
    cache_read_cost_per_mtok: null,
    enabled: true,
  };
  if (input.purpose === "embedding") {
    return { statusCode: 200, body: await probeEmbeddingBinding(binding, deps.fetchFn) };
  }
  const probe = input.purpose === "decision" ? probeDecisionBinding(binding, deps.fetchFn) : probeChatBinding(binding, deps.fetchFn);
  return { statusCode: 200, body: await probe };
}

async function handleCatalogRoute(
  deps: AdminGatewayDeps,
  providerId: string,
  query: URLSearchParams,
): Promise<HttpJsonResponse> {
  const provider = await getProviderWithSecret(deps.pool, deps.secretsKey, providerId);
  const queryText = query.get("q")?.trim() ?? "";
  const matches = queryText
    ? await searchModelsDev(queryText, provider.protocol, deps.fetchFn)
    : [];
  return { statusCode: 200, body: { matches } };
}

async function handleProviderItemRoutes(
  deps: AdminGatewayDeps,
  method: string,
  segments: ReadonlyArray<string>,
  query: URLSearchParams,
  rawBody: Buffer,
): Promise<HttpJsonResponse | null> {
  const providerId = segments[2];
  if (!providerId || providerId === "bindings") return null;

  switch (segments.length) {
    case 3:
      return handleProviderMutationRoute(deps, method, providerId, rawBody);
    case 4:
      if (segments[3] === "catalog" && method === "GET") {
        return handleCatalogRoute(deps, providerId, query);
      }
      if (segments[3] === "test" && method === "POST") {
        return runProviderTest(deps, providerId, rawBody);
      }
      return null;
    default:
      return null;
  }
}

async function handleProviderMutationRoute(
  deps: AdminGatewayDeps,
  method: string,
  providerId: string,
  rawBody: Buffer,
): Promise<HttpJsonResponse | null> {
  switch (method) {
    case "PUT":
      return updateProviderRoute(deps, providerId, rawBody);
    case "DELETE":
      return deleteProviderRoute(deps, providerId);
    default:
      return null;
  }
}

async function updateProviderRoute(
  deps: AdminGatewayDeps,
  providerId: string,
  rawBody: Buffer,
): Promise<HttpJsonResponse> {
  const input = parseAdminBody(ProviderInputSchema, rawBody);
  const provider = await upsertProvider(deps.pool, deps.secretsKey, { ...input, id: providerId });
  deps.routerCache.invalidate();
  return { statusCode: 200, body: { provider } };
}

async function deleteProviderRoute(
  deps: AdminGatewayDeps,
  providerId: string,
): Promise<HttpJsonResponse> {
  await deleteProvider(deps.pool, providerId);
  deps.routerCache.invalidate();
  return { statusCode: 200, body: { deleted: true } };
}

async function dispatchOpsRoute(
  deps: AdminGatewayDeps,
  method: string,
  segments: ReadonlyArray<string>,
  query: URLSearchParams,
  rawBody: Buffer,
): Promise<HttpJsonResponse | null> {
  if (segments[1] === "runs" && method === "GET") {
    const limit = parseIntQuery(query, "limit", 40);
    const [overview, runs] = await Promise.all([getAdminOverviewStats(deps.pool), listAdminRuns(deps.pool, limit)]);
    return { statusCode: 200, body: { overview, runs } };
  }
  const opsDeps = { pool: deps.pool, ...(deps.jobQueue ? { jobQueue: deps.jobQueue } : {}) };
  return dispatchAdminOpsRoute(opsDeps, method, segments, query, rawBody);
}

async function dispatchConfigOrOps(
  deps: AdminGatewayDeps,
  method: string,
  segments: ReadonlyArray<string>,
  query: URLSearchParams,
  rawBody: Buffer,
  actorSubject: string,
): Promise<HttpJsonResponse | null> {
  if (segments[1] === "config" && method === "GET") {
    return { statusCode: 200, body: await getRuntimeConfig(deps.pool) };
  }
  if (segments[1] === "config" && method === "PATCH") {
    const patch = parseAdminBody(ConfigPatchSchema, rawBody);
    const updated = await updateRuntimeConfig(deps.pool, {
      ...patch,
      updated_by_email: patch.updated_by_email ?? actorSubject,
    });
    deps.routerCache.invalidate();
    return { statusCode: 200, body: updated };
  }
  return dispatchOpsRoute(deps, method, segments, query, rawBody);
}

export async function dispatchAdminRoute(
  deps: AdminGatewayDeps,
  method: string,
  path: string,
  query: URLSearchParams,
  rawBody: Buffer,
  actorSubject: string,
): Promise<HttpJsonResponse | null> {
  const segments = path.split("/").filter(Boolean);
  if (segments[0] !== "admin") {
    return null;
  }
  if (segments[1] === "models") {
    return (
      (await handleModelsRoutes(deps, method, segments, rawBody)) ??
      (await handleProviderItemRoutes(deps, method, segments, query, rawBody))
    );
  }
  if (segments[1] === "knowledge") {
    return dispatchAdminKnowledgeRoute(deps, method, segments, rawBody, actorSubject);
  }
  return dispatchConfigOrOps(deps, method, segments, query, rawBody, actorSubject);
}
