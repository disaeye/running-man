import { randomBytes, randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { dispatchAdminRoute } from "../src/gateway/admin.js";
import { probeEmbeddingBinding } from "../src/runtime/embedding-client.js";
import { ModelRouterCache } from "../src/runtime/model-router.js";
import { deleteProvider, listProviders, upsertBinding, upsertProvider } from "../src/store/models.js";
import { StoreConflictError, StoreValidationError } from "../src/store/types.js";
import { createMockPgPool } from "./helpers/mock-pg.js";

test("separates chat vs embedding models, masks secrets, and protects bound providers", async () => {
  const { pool } = createMockPgPool();
  const secretsKey = randomBytes(32).toString("base64");

  await expect(
    upsertProvider(pool, secretsKey, {
      name: "bad-claude",
      protocol: "anthropic",
      base_url: "",
      api_key: "sk-ant-1234",
      capabilities: ["chat", "embedding"],
    }),
  ).rejects.toThrow(StoreValidationError);

  const claude = await upsertProvider(pool, secretsKey, {
    name: "claude-main",
    protocol: "anthropic",
    base_url: "",
    api_key: "sk-ant-998877",
    capabilities: ["chat"],
  });
  expect(claude.api_key_last4).toBe("9877".length ? "8877" : "");
  expect(await listProviders(pool)).toHaveLength(1);

  await expect(
    upsertBinding(pool, { purpose: "embedding", provider_id: claude.id, model_id: "embed-x", dimensions: 1536 }),
  ).rejects.toThrow(StoreValidationError);

  const openai = await upsertProvider(pool, secretsKey, {
    name: "openai-all",
    protocol: "openai",
    base_url: "https://api.example.test/v1",
    api_key: "sk-oai-11223344",
    capabilities: ["chat", "embedding"],
  });

  await upsertBinding(pool, { purpose: "chat_primary", provider_id: claude.id, model_id: "claude-sonnet-4" });
  await expect(
    upsertBinding(pool, { purpose: "embedding", provider_id: openai.id, model_id: "text-embedding-3-small", dimensions: null }),
  ).rejects.toThrow(StoreValidationError);

  const embBinding = await upsertBinding(pool, {
    purpose: "embedding",
    provider_id: openai.id,
    model_id: "text-embedding-3-small",
    dimensions: 3,
  });
  expect(embBinding.dimensions).toBe(3);

  await expect(deleteProvider(pool, claude.id)).rejects.toThrow(StoreConflictError);
});

test("embedding probe validates returned vector dimensions for openai and gemini", async () => {
  const { pool } = createMockPgPool();
  const secretsKey = randomBytes(32).toString("base64");
  const gemini = await upsertProvider(pool, secretsKey, {
    name: "google-emb",
    protocol: "gemini",
    base_url: "https://gemini.example.test",
    api_key: "gem-key-12345",
    capabilities: ["embedding"],
  });
  await upsertBinding(pool, { purpose: "embedding", provider_id: gemini.id, model_id: "text-embedding-004", dimensions: 4 });

  const routerCache = new ModelRouterCache(pool, secretsKey);
  const resolved = await routerCache.resolvePurpose("embedding");
  expect(resolved).not.toBeNull();

  const okRes = await probeEmbeddingBinding(resolved!, () =>
    Promise.resolve(new Response(JSON.stringify({ embedding: { values: [0.1, 0.2, 0.3, 0.4] } }), { status: 200 })),
  );
  expect(okRes.ok).toBe(true);
  expect(okRes.dimensions).toBe(4);

  await expect(
    probeEmbeddingBinding(resolved!, () =>
      Promise.resolve(new Response(JSON.stringify({ embedding: { values: [0.1, 0.2] } }), { status: 200 })),
    ),
  ).rejects.toThrow(StoreValidationError);
});

test("admin routes serve config, sanitized runs, and jobs cleanly", async () => {
  const { pool } = createMockPgPool();
  const secretsKey = randomBytes(32).toString("base64");
  const deps = { pool, secretsKey, routerCache: new ModelRouterCache(pool, secretsKey) };

  const cfgRes = await dispatchAdminRoute(deps, "PATCH", "admin/config", new URLSearchParams(), Buffer.from(JSON.stringify({ q12_daily_window_days: 21 })), randomUUID());
  expect(cfgRes?.statusCode).toBe(200);
  expect((cfgRes?.body as { q12_daily_window_days: number }).q12_daily_window_days).toBe(21);

  const runsRes = await dispatchAdminRoute(deps, "GET", "admin/runs", new URLSearchParams("limit=10"), Buffer.alloc(0), randomUUID());
  expect(runsRes?.statusCode).toBe(200);

  const jobsRes = await dispatchAdminRoute(deps, "GET", "admin/jobs", new URLSearchParams(), Buffer.alloc(0), randomUUID());
  expect(jobsRes?.statusCode).toBe(200);
});

test("admin decision probe tests System One instead of chat completions", async () => {
  const { pool } = createMockPgPool();
  const secretsKey = randomBytes(32).toString("base64");
  const provider = await upsertProvider(pool, secretsKey, {
    name: "decision-gateway", protocol: "openai", base_url: "https://dec.example.test/v1",
    api_key: "sk-test", capabilities: ["decision"],
  });
  const fetchFn: typeof fetch = (url, init) => {
    expect(url).toEqual(new URL("https://dec.example.test/v1/systemone"));
    expect(init?.method).toBe("POST");
    if (typeof init?.body !== "string") throw new Error("Expected a JSON request body");
    expect(JSON.parse(init.body)).toMatchObject({ model: "decider:free", questions: { even: { type: "noul" } } });
    return Promise.resolve(Response.json({ answers: { even: { type: "noul", noul: 0.99 } } }));
  };
  const deps = { pool, secretsKey, routerCache: new ModelRouterCache(pool, secretsKey), fetchFn };
  const response = await dispatchAdminRoute(deps, "POST", `admin/models/${provider.id}/test`, new URLSearchParams(),
    Buffer.from(JSON.stringify({ purpose: "decision", model_id: "decider:free" })), randomUUID());
  expect(response).toMatchObject({ statusCode: 200, body: { ok: true } });
});

test("supports optional decision capability/binding with automatic fallback to chat_fast and binding deletion", async () => {
  const { pool } = createMockPgPool();
  const secretsKey = randomBytes(32).toString("base64");
  const routerCache = new ModelRouterCache(pool, secretsKey);
  const deps = { pool, secretsKey, routerCache };

  const decOnly = await upsertProvider(pool, secretsKey, {
    name: "decision-only", protocol: "openai", base_url: "https://dec.example.test/v1",
    api_key: "sk-dec-1234", capabilities: ["decision"],
  });
  const fastProv = await upsertProvider(pool, secretsKey, {
    name: "fast-prov", protocol: "openai", base_url: "https://fast.example.test/v1",
    api_key: "sk-fast-1234", capabilities: ["chat"],
  });

  await expect(upsertBinding(pool, { purpose: "chat_primary", provider_id: decOnly.id, model_id: "m-x" })).rejects.toThrow(StoreValidationError);
  await upsertBinding(pool, { purpose: "chat_fast", provider_id: fastProv.id, model_id: "gpt-4o-mini" });
  expect((await routerCache.resolveDecisionRoute())?.routeKind).toBe("chat_fast");

  await upsertBinding(pool, { purpose: "decision", provider_id: decOnly.id, model_id: "o4-mini" });
  routerCache.invalidate();
  const routed = await routerCache.resolveDecisionRoute();
  expect(routed?.routeKind).toBe("decision");
  expect(routed?.binding.model_id).toBe("o4-mini");

  const delRes = await dispatchAdminRoute(deps, "DELETE", "admin/models/bindings/decision", new URLSearchParams(), Buffer.alloc(0), randomUUID());
  expect(delRes?.statusCode).toBe(200);
  expect((await routerCache.resolveDecisionRoute())?.routeKind).toBe("chat_fast");

  await upsertBinding(pool, { purpose: "decision", provider_id: fastProv.id, model_id: "gpt-4.1-mini" });
  routerCache.invalidate();
  expect((await routerCache.resolveDecisionRoute())?.binding.model_id).toBe("gpt-4.1-mini");

  const badDel = dispatchAdminRoute(deps, "DELETE", "admin/models/bindings/unknown", new URLSearchParams(), Buffer.alloc(0), randomUUID());
  await expect(badDel).rejects.toThrow(StoreValidationError);
});
