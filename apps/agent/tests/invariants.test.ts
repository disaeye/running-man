import { createHmac, randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { GuardrailEngine } from "../src/gateway/guardrails.js";
import { handleInternalEvent } from "../src/gateway/internal-events.js";
import { formatSseFrame } from "../src/gateway/sse-adapter.js";
import { parseAgentSseEvent } from "../src/generated/agent-events.js";
import { EXPOSED_MCP_TOOLS, PLAN_WRITE_TOOLS } from "../src/generated/mcp-tools.js";
import { RunBudgetTracker } from "../src/runtime/run-budget.js";
import { REASONING_MODEL_RE, bindingToPiModel } from "../src/runtime/model-router.js";
import { adaptMcpToolsToAgent, inspectToolCallPolicy } from "../src/runtime/tool-gateway.js";
import { decryptSecret, encryptSecret, maskSecret, verifyHmacSha256Hex } from "../src/store/crypto.js";
import { updateRuntimeConfig } from "../src/store/runtime-config.js";
import { StoreValidationError } from "../src/store/types.js";
import { signTestHmac } from "./auth.test.js";
import { createMockPgPool } from "./helpers/mock-pg.js";

const GUARDRAILS_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../contracts/agent/v1/guardrails.yaml",
);

test("guardrails enforce short_circuit, conservative_degrade without reviewer, custom terms, and fail-closed fallback", async () => {
  const engine = new GuardrailEngine(GUARDRAILS_PATH);
  const shortVerdict = await engine.evaluate("今天跑完胸痛喘不上气");
  expect(shortVerdict.mode).toBe("short_circuit");
  expect(shortVerdict.categoryKey).toBe("chest_pain");

  const reviewNoModel = await engine.evaluate("最近偶尔心悸");
  expect(reviewNoModel.mode).toBe("conservative_degrade");
  expect(reviewNoModel.categoryKey).toBe("cardiac_symptom");
  expect(reviewNoModel.reviewOutcome).toBe("unavailable");

  const customVerdict = await engine.evaluate("感觉禁词symptom发作", { customTerms: ["禁词symptom"] });
  expect(customVerdict.mode).toBe("short_circuit");
  expect(customVerdict.categoryKey).toBe("custom_redline");

  const safeVerdict = await engine.evaluate("昨晚睡了8小时，今天轻松跑5公里如何");
  expect(safeVerdict.mode).toBe("allow");

  const broken = new GuardrailEngine("/nonexistent/guardrails.yaml");
  const failClosed = await broken.evaluate("今天轻松跑");
  expect(failClosed.mode).toBe("conservative_degrade");
  expect(failClosed.categoryKey).toBe("policy_unavailable");
});

test("SSE adapter drops thinking_delta (Q18) and generated Zod parser validates contract rules", () => {
  expect(formatSseFrame({ event: "thinking_delta", data: { message_id: "m1", delta: "internal" } })).toBeNull();
  const textFrame = formatSseFrame({ event: "text_delta", data: { message_id: "m1", delta: "你好" } });
  expect(textFrame).toContain("event: text_delta");

  expect(parseAgentSseEvent("tool_status", { call_id: "c1", label: "读取", status: "running" })).not.toBeNull();
  expect(parseAgentSseEvent("tool_status", { call_id: "c1", label: "读取", status: "running", duration_ms: 5 })).toBeNull();
  expect(parseAgentSseEvent("tool_status", { call_id: "c1", label: "读取", status: "error" })).toBeNull();
  expect(parseAgentSseEvent("tool_status", { call_id: "c1", label: "读取", status: "error", duration_ms: 0 })).not.toBeNull();
});

test("tool gateway uses generated contract allowlists, blocks identity/plan-write params, and enforces budget", () => {
  expect(EXPOSED_MCP_TOOLS.has("get_athlete_snapshot")).toBe(true);
  expect(EXPOSED_MCP_TOOLS.has("commit_plan_draft")).toBe(false);
  expect(PLAN_WRITE_TOOLS.has("commit_plan_draft")).toBe(true);

  const adapted = adaptMcpToolsToAgent(
    [
      { name: "get_athlete_snapshot", description: "read", inputSchema: { type: "object" } },
      { name: "commit_plan_draft", description: "write", inputSchema: { type: "object" } },
      { name: "delete_workout", description: "danger", inputSchema: { type: "object" } },
    ],
    {
      listTools: () => Promise.resolve([]),
      callTool: (name) => Promise.resolve({ text: `ok:${name}`, isError: false }),
      close: () => Promise.resolve(),
    },
    [],
  );
  expect(adapted.map((t) => t.name)).toEqual(["get_athlete_snapshot"]);
  expect(inspectToolCallPolicy("get_athlete_snapshot", { user_id: "123" }, new Set(["load_skill"]))?.terminate).toBe(true);
  expect(inspectToolCallPolicy("commit_plan_draft", {}, new Set(["load_skill"]))?.terminate).toBe(true);

  const tracker = new RunBudgetTracker({ maxTurns: 3, maxToolCalls: 2, maxSeconds: 30, maxCostUsd: 1 });
  expect(tracker.tryConsumeToolCall("commit_plan_draft").allowed).toBe(false);
  expect(tracker.tryConsumeToolCall("get_athlete_snapshot").allowed).toBe(true);
  expect(tracker.tryConsumeToolCall("query_workouts").allowed).toBe(true);
  expect(tracker.tryConsumeToolCall("query_sleep_recovery").allowed).toBe(false);
});

test("/internal/events rejects header vs body event_id mismatch with 400", async () => {
  const { pool } = createMockPgPool();
  const secret = "events-hmac-secret";
  const body = Buffer.from(
    JSON.stringify({ event_id: randomUUID(), subject_id: randomUUID(), event_type: "workout_synced", payload: {} }),
  );
  const res = await handleInternalEvent(pool, { eventsSecret: secret }, body, {
    eventId: randomUUID(),
    signature: signTestHmac(body, secret),
  });
  expect(res.statusCode).toBe(400);
  expect(res.body["error"]).toBe("event_id_mismatch");
});

test("AES-256-GCM secret encryption and HMAC verification work cleanly", () => {
  const key = randomBytes(32).toString("base64");
  const encrypted = encryptSecret("sk-secret-value-9876", key);
  expect(encrypted).not.toContain("sk-secret-value");
  expect(decryptSecret(encrypted, key)).toBe("sk-secret-value-9876");
  expect(maskSecret("sk-secret-value-9876")).toBe("9876");

  const payload = Buffer.from('{"hello":"world"}');
  const sig = createHmac("sha256", "evt-secret").update(payload).digest("hex");
  expect(verifyHmacSha256Hex(payload, "evt-secret", sig)).toBe(true);
  expect(verifyHmacSha256Hex(payload, "wrong-secret", sig)).toBe(false);
});

test("DB provider pricing overrides static rate table and REASONING_MODEL_RE respects boundaries", () => {
  expect(REASONING_MODEL_RE.test("o3-mini")).toBe(true);
  expect(REASONING_MODEL_RE.test("deepseek-r1")).toBe(true);
  expect(REASONING_MODEL_RE.test("foo3-chat")).toBe(false);
  expect(REASONING_MODEL_RE.test("bar1-fast")).toBe(false);

  const piModel = bindingToPiModel({
    purpose: "chat_primary", provider_id: "p1", provider_name: "custom", protocol: "openai",
    base_url: "https://api.example.com/v1", api_key: "sk", model_id: "unknown-custom-v2", dimensions: null,
    input_cost_per_mtok: 2.0, output_cost_per_mtok: 8.0, cache_read_cost_per_mtok: 0.5, enabled: true,
  });
  expect(piModel.cost).toEqual({ input: 2.0, output: 8.0, cacheRead: 0.5, cacheWrite: 0 });

  const tracker = new RunBudgetTracker({ maxTurns: 3, maxToolCalls: 3, maxSeconds: 30, maxCostUsd: 1 });
  const cost = tracker.recordAssistantUsage(
    { input: 500_000, output: 250_000, cacheRead: 0 },
    { protocol: "openai", modelId: "unknown-custom-v2", input_cost_per_mtok: 2.0, output_cost_per_mtok: 8.0, cache_read_cost_per_mtok: 0.5 },
  );
  expect(cost).toBeCloseTo(3.0, 6);
});

test("runtime-config persists and validates budgets_json overrides", async () => {
  const { pool } = createMockPgPool();
  const updated = await updateRuntimeConfig(pool, {
    budgets_json: { workout_analysis: { maxTurns: 5, maxSeconds: 110, maxCostUsd: 0.25 } },
    updated_by_email: "admin@running.man",
  });
  expect(updated.budgets_json["workout_analysis"]?.maxTurns).toBe(5);
  expect(updated.budgets_json["workout_analysis"]?.maxCostUsd).toBe(0.25);

  await expect(
    updateRuntimeConfig(pool, { budgets_json: { bad_skill: { maxTurns: 99 } }, updated_by_email: "admin@running.man" }),
  ).rejects.toThrow(StoreValidationError);
});
