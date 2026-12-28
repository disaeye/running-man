import { randomBytes } from "node:crypto";
import { afterEach, expect, test } from "vitest";
import { probeDecisionBinding } from "../src/gateway/admin-schemas.js";
import { createFastModelReviewer } from "../src/gateway/guardrail-reviewer.js";
import { clearEmbeddingCooldowns, tryEmbedForChat } from "../src/runtime/embedding-client.js";
import { isNativeSystemOneModel, ModelRouterCache } from "../src/runtime/model-router.js";
import { upsertBinding, upsertProvider } from "../src/store/models.js";
import type { ResolvedModelBinding } from "../src/store/types.js";
import { createMockPgPool } from "./helpers/mock-pg.js";

afterEach(() => {
  clearEmbeddingCooldowns();
});

function sseChatResponse(text: string): Response {
  const chunk = {
    id: "c1", object: "chat.completion.chunk", created: 0, model: "m",
    choices: [{ index: 0, delta: { content: text }, finish_reason: "stop" }],
  };
  return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { status: 200 });
}

function fakeBinding(modelId: string): ResolvedModelBinding {
  return {
    purpose: "decision", provider_id: "p1", provider_name: "gw", protocol: "openai",
    base_url: "https://gw.example.test/v1", api_key: "sk-test", model_id: modelId,
    dimensions: null, enabled: true, input_cost_per_mtok: null, output_cost_per_mtok: null, cache_read_cost_per_mtok: null,
  };
}

test("only native System One model IDs use the /systemone classifier wire", () => {
  expect(isNativeSystemOneModel("perplexity/pplx-decider-v1.3:free")).toBe(true);
  expect(isNativeSystemOneModel("typesafe/system-one-mini")).toBe(true);
  expect(isNativeSystemOneModel("glm-4.5-air")).toBe(false);
  expect(isNativeSystemOneModel("o4-mini")).toBe(false);
});

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

test("probeDecisionBinding probes native decider via /systemone and chat LLM via /chat/completions", async () => {
  const urls: string[] = [];
  const fetchFn: typeof fetch = (input, init) => {
    const url = requestUrl(input);
    urls.push(url);
    if (url.endsWith("/systemone")) {
      return Promise.resolve(Response.json({ answers: { even: { type: "noul", noul: 0.99 } } }));
    }
    expect(typeof init?.body === "string" ? init.body : "").toContain("ping");
    return Promise.resolve(sseChatResponse("pong"));
  };
  const native = await probeDecisionBinding(fakeBinding("perplexity/pplx-decider-v1.3:free"), fetchFn);
  expect(String(native.detail)).toContain("System One");

  const chatProbe = await probeDecisionBinding({ ...fakeBinding("glm-4.5-air"), model_id: "glm-4.5-air" }, fetchFn);
  expect(chatProbe.ok).toBe(true);
  expect(chatProbe.detail).toContain("JSON 对话协议");
  expect(urls).toEqual([
    "https://gw.example.test/v1/systemone",
    "https://gw.example.test/v1/chat/completions",
  ]);
});

test("guardrail reviewer with chat LLM on decision slot calls chat completions JSON reviewer", async () => {
  const urls: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = requestUrl(input);
    urls.push(url);
    if (url.endsWith("/systemone")) return Promise.reject(new Error("no systemone"));
    const body = typeof init?.body === "string" ? init.body : "";
    expect(body).toContain("sports medicine safety classifier");
    return Promise.resolve(sseChatResponse('{"decision":"allow"}'));
  });
  try {
    const { pool } = createMockPgPool();
    const secretsKey = randomBytes(32).toString("base64");
    const routerCache = new ModelRouterCache(pool, secretsKey);
    const prov = await upsertProvider(pool, secretsKey, {
      name: "chat-gw", protocol: "openai", base_url: "https://chat.example.test/v1",
      api_key: "sk-1", capabilities: ["chat"],
    });
    await upsertBinding(pool, { purpose: "decision", provider_id: prov.id, model_id: "glm-4.5-air" });
    const reviewer = await createFastModelReviewer(routerCache, false);
    const out = await reviewer?.({
      message: "去年膝盖疼过，现在没事了", categoryKey: "joint_pain", notice: "notice", signal: new AbortController().signal,
    });
    expect(out).toBe("allow");
    expect(urls).toEqual(["https://chat.example.test/v1/chat/completions"]);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("editing provider without models preserves catalog; explicit [] clears it", async () => {
  const { pool } = createMockPgPool();
  const secretsKey = randomBytes(32).toString("base64");
  const model = {
    model_id: "m1", display_name: "M1", canonical_model_id: "m1", source: "manual" as const,
    capabilities: ["chat"] as const,
  };
  const created = await upsertProvider(pool, secretsKey, {
    name: "orig", protocol: "openai", base_url: "https://x.test/v1", api_key: "sk-123456",
    capabilities: ["chat"], models: [model],
  });
  const renamed = await upsertProvider(pool, secretsKey, {
    id: created.id, name: "renamed", protocol: "openai", base_url: "https://x.test/v1",
    capabilities: ["chat"],
  });
  expect(renamed.name).toBe("renamed");
  expect(renamed.models?.map((m) => m.model_id)).toEqual(["m1"]);

  const cleared = await upsertProvider(pool, secretsKey, {
    id: created.id, name: "renamed", protocol: "openai", base_url: "https://x.test/v1",
    capabilities: ["chat"], models: [],
  });
  expect(cleared.models).toEqual([]);
});

test("tryEmbedForChat cools down a failing embedding endpoint for 60s", async () => {
  let calls = 0;
  const failingFetch: typeof fetch = () => {
    calls += 1;
    return Promise.resolve(new Response("DEGRADED", { status: 400 }));
  };
  const first = await tryEmbedForChat(fakeBinding("emb-1"), "ping", failingFetch);
  const second = await tryEmbedForChat(fakeBinding("emb-1"), "ping again", failingFetch);
  expect(first).toBeNull();
  expect(second).toBeNull();
  expect(calls).toBe(1);
});

test("runAgentTurn does not discard a final answer on the last allowed turn", async () => {
  const { runAgentTurn, ActiveRunRegistry } = await import("../src/runtime/agent-runner.js");
  const { createFauxCore, fauxAssistantMessage, fauxToolCall } = await import("@earendil-works/pi-ai/providers/faux");
  const faux = createFauxCore({ provider: "faux", api: "openai-completions" });
  faux.setResponses([
    fauxAssistantMessage(fauxToolCall("search_sports_kb", { query: "热身" }), { stopReason: "toolUse" }),
    fauxAssistantMessage("建议先慢跑10分钟再加3组动态拉伸。"),
  ]);
  const route = {
    routeKind: "chat_primary" as const,
    binding: fakeBinding("faux-model"),
    model: faux.getModel(),
  };
  const deltas: string[] = [];
  const outcome = await runAgentTurn({
    sessionId: crypto.randomUUID(), route, systemPrompt: "sys", historyMessages: [], userText: "怎么热身",
    tools: [{ name: "search_sports_kb", label: "kb", description: "kb", parameters: { type: "object" }, execute: () => Promise.resolve({ content: [{ type: "text", text: "无结果" }], details: {} }) }],
    initialSkillName: null, initialSkillVersion: null,
    budgetLimits: { maxTurns: 2, maxToolCalls: 6, maxSeconds: 60, maxCostUsd: 1 },
    callbacks: { onTextDelta: (d) => { deltas.push(d); }, onUiCard: () => undefined, onToolStatus: () => undefined },
    streamFn: faux.streamSimple, modelOverride: faux.getModel(), fakeModel: false,
    requireCitationGrounding: false,
  }, new ActiveRunRegistry());
  expect(outcome.status).toBe("completed");
  expect(outcome.assistantText).toContain("动态拉伸");
  expect(deltas.join("")).toContain("动态拉伸");
});
