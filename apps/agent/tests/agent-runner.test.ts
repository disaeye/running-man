import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { createAgentServer } from "../src/entries/api-server.js";
import { AgentAuthVerifier, parseEd25519PublicKey } from "../src/gateway/auth.js";
import { GuardrailEngine } from "../src/gateway/guardrails.js";
import { digestRequestPayload } from "../src/store/crypto.js";
import { ActiveRunRegistry, runAgentTurn } from "../src/runtime/agent-runner.js";
import { ModelRouterCache } from "../src/runtime/model-router.js";
import { loadSkillsFromDir } from "../src/capabilities/skill-loader.js";
import { createMockPgPool } from "./helpers/mock-pg.js";

function signReq(opts: {
  privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"];
  kid: string;
  sub: string;
  method: string;
  path: string;
  body: string;
  opId: string;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "EdDSA", kid: opts.kid, typ: "JWT" })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({
    type: "agent-service", iss: "running-man-api", aud: "agent-api", act: { sub: "api-server" },
    sub: opts.sub, scope: ["agent:chat"], iat: now, exp: now + 120,
    request: { method: opts.method, path: opts.path, body_sha256: createHash("sha256").update(opts.body).digest("hex"), operation_id: opts.opId },
    jti: opts.opId,
  })).toString("base64url");
  return `${header}.${claims}.${sign(null, Buffer.from(`${header}.${claims}`), opts.privateKey).toString("base64url")}`;
}

function parseSseFrames(raw: string): Array<{ event: string; data: Record<string, unknown> }> {
  return raw
    .split("\n\n")
    .map((block) => block.trim())
    .filter((block) => block.includes("event:"))
    .map((block) => {
      const evLine = block.split("\n").find((l) => l.startsWith("event:")) ?? "event: unknown";
      const dataLine = block.split("\n").find((l) => l.startsWith("data:")) ?? "data: {}";
      return { event: evLine.slice(6).trim(), data: JSON.parse(dataLine.slice(5).trim()) as Record<string, unknown> };
    });
}

test("end-to-end SSE emits consistent message_id, usage, duration_ms, idempotent new-session replay, and terminal failed state", async () => {
  const { pool, state } = createMockPgPool();
  const kp = generateKeyPairSync("ed25519");
  const pubRaw = kp.publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
  const skills = await loadSkillsFromDir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../skills"));
  const server = createAgentServer({
    pool,
    authVerifier: new AgentAuthVerifier(new Map([["api-1", { publicKey: parseEd25519PublicKey(pubRaw), policy: { issuer: "running-man-api", audience: "agent-api", actor: "api-server", scopes: new Set(["agent:chat", "agent:admin:read"]) } }]])),
    routerCache: new ModelRouterCache(pool, ""),
    guardrails: new GuardrailEngine(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../contracts/agent/v1/guardrails.yaml")),
    activeRuns: new ActiveRunRegistry(),
    mcpConnector: () => Promise.resolve({
      listTools: () => Promise.resolve([{ name: "get_athlete_snapshot", description: "snapshot", inputSchema: { type: "object" } }]),
      callTool: () => Promise.resolve({
        text: '{"readiness":{"score":78,"level":"high"},"recent_load":{"current_ctl":45,"current_atl":40,"current_tsb":5,"acwr":1.05}}',
        structuredContent: { readiness: { score: 78, level: "high" }, recent_load: { current_ctl: 45, current_atl: 40, current_tsb: 5, acwr: 1.05 } },
        isError: false,
      }),
      close: () => Promise.resolve(),
    }),
    skills,
    secretsKey: "",
    eventsSecret: "",
    sseRetryMs: 3000,
    lockLeaseMs: 60_000,
    fakeModel: true,
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  try {
    const sub = randomUUID();
    const op1 = randomUUID();
    const body1 = JSON.stringify({ client_message_id: op1, message: "帮我复盘今天训练" });
    const headers1 = {
      "Content-Type": "application/json",
      "X-Agent-Service": signReq({ privateKey: kp.privateKey, kid: "api-1", sub, method: "POST", path: "chat", body: body1, opId: op1 }),
      "X-Agent-User-Token": "user-jwt",
      "X-Agent-Mcp-Token": "mcp-jwt",
    };
    const res1 = await fetch(`http://127.0.0.1:${port}/v1/chat`, { method: "POST", headers: headers1, body: body1 });
    expect(res1.status).toBe(200);
    const frames1 = parseSseFrames(await res1.text());
    const deltaMsgIds = frames1.filter((f) => f.event === "text_delta").map((f) => f.data["message_id"]);
    const doneFrame = frames1.find((f) => f.event === "done");
    const msgIds = (doneFrame?.data["message_ids"] ?? []) as string[];
    expect(deltaMsgIds.length).toBeGreaterThan(0);
    expect(deltaMsgIds[0]).toBe(msgIds[1]);
    expect(Object.keys(doneFrame?.data["usage"] ?? {})).toEqual(["input", "output", "cache_read", "cost"]);

    const runningTool = frames1.find((f) => f.event === "tool_status" && f.data["status"] === "running");
    const doneTool = frames1.find((f) => f.event === "tool_status" && f.data["status"] === "done");
    expect(runningTool?.data["duration_ms"]).toBeUndefined();
    expect(typeof doneTool?.data["duration_ms"]).toBe("number");
    expect((doneTool?.data["duration_ms"] as number) >= 0).toBe(true);

    const cardFrame = frames1.find((f) => f.event === "ui_card");
    const readinessCard = cardFrame?.data["card"] as Record<string, unknown>;
    expect(readinessCard["kind"]).toBe("readiness");
    expect((readinessCard["gauge"] as Record<string, unknown>)["valuePct"]).toBeCloseTo(52.5, 1);
    const metrics = readinessCard["metrics"] as Array<{ label: string; value: string }>;
    expect(metrics.map((m) => m.label)).toEqual(["就绪度", "体能 CTL", "疲劳 ATL", "ACWR"]);

    // Re-sending without session_id using identical client_message_id must NOT create a second session.
    const replayRes = await fetch(`http://127.0.0.1:${port}/v1/chat`, { method: "POST", headers: headers1, body: body1 });
    expect(replayRes.status).toBe(200);
    expect(state.sessions.size).toBe(1);
    const replayFrames = parseSseFrames(await replayRes.text());
    expect(replayFrames.find((f) => f.event === "text_delta")?.data["message_id"]).toBe(msgIds[1]);

    // Exception inside turn commits failed state so retry replays instead of permanent 409.
    const opFail = randomUUID();
    const bodyFail = JSON.stringify({ client_message_id: opFail, message: "今天状态如何" });
    const headersFail = {
      "Content-Type": "application/json",
      "X-Agent-Service": signReq({ privateKey: kp.privateKey, kid: "api-1", sub, method: "POST", path: "chat", body: bodyFail, opId: opFail }),
    };
    state.deletedAccounts.add(sub);
    // Simulate mid-turn DB error by temporarily forcing sessions lookup to throw only for a new athlete without deletion: use broken guardrails/pool query.
    state.deletedAccounts.delete(sub);
    const origGetSessionMessages = pool.query.bind(pool);
    let injected = false;
    pool.query = ((sql: string, vals?: unknown[]) => {
      const normalized = typeof sql === "string" ? sql.replaceAll(/\s+/g, " ").trim() : "";
      if (!injected && normalized.includes("FROM agent_messages WHERE session_id = $1 AND athlete_id = $2 ORDER")) {
        injected = true;
        return Promise.reject(new Error("simulated_db_glitch"));
      }
      return origGetSessionMessages(sql, vals);
    }) as typeof pool.query;

    const errRes = await fetch(`http://127.0.0.1:${port}/v1/chat`, { method: "POST", headers: headersFail, body: bodyFail });
    expect(errRes.status).toBe(200);
    expect(await errRes.text()).toContain("simulated_db_glitch");
    const retryAfterFail = await fetch(`http://127.0.0.1:${port}/v1/chat`, { method: "POST", headers: headersFail, body: bodyFail });
    expect(retryAfterFail.status).toBe(200);
    expect(await retryAfterFail.text()).toContain("event: error");

    // Lease-aware replay: active lease returns 409; expired lease settles run to failed instead of permanent 409.
    const sess = [...state.sessions.values()][0]!;
    const liveOp = randomUUID();
    state.runs.set(liveOp, {
      id: liveOp, session_id: sess.id, athlete_id: sub, trigger_type: "chat", client_message_id: liveOp,
      status: "running", provider_name: null, model_id: null, route_kind: "chat", trace_id: null, tool_names: [],
      input_tokens: 0, output_tokens: 0, tool_calls_count: 0, latency_ms: null, error_code: null, error_summary: null,
      started_at: new Date().toISOString(), finished_at: null,
    });
    const stuckBody = JSON.stringify({ client_message_id: liveOp, message: "卡住的消息" });
    state.messages.push({
      id: randomUUID(), session_id: sess.id, athlete_id: sub, role: "user", client_message_id: liveOp,
      request_digest: digestRequestPayload({ message: "卡住的消息" }), run_id: liveOp,
      content_text: "卡住的消息", ui_cards_json: [], status: "accepted", created_at: new Date().toISOString(),
    });
    const stuckHeaders = {
      "Content-Type": "application/json",
      "X-Agent-Service": signReq({ privateKey: kp.privateKey, kid: "api-1", sub, method: "POST", path: "chat", body: stuckBody, opId: liveOp }),
    };
    state.sessions.set(sess.id, { ...sess, lock_owner: "live-worker", lock_expires_ms: Date.now() + 30_000, active_run_id: liveOp });
    const inFlightRes = await fetch(`http://127.0.0.1:${port}/v1/chat`, { method: "POST", headers: stuckHeaders, body: stuckBody });
    expect(inFlightRes.status).toBe(409);
    expect((await inFlightRes.json() as Record<string, unknown>)["error"]).toBe("run_in_progress");

    state.sessions.set(sess.id, { ...sess, lock_owner: "dead-worker", lock_expires_ms: Date.now() - 5_000, active_run_id: liveOp });
    const expiredLeaseRes = await fetch(`http://127.0.0.1:${port}/v1/chat`, { method: "POST", headers: stuckHeaders, body: stuckBody });
    expect(expiredLeaseRes.status).toBe(200);
    expect(await expiredLeaseRes.text()).toContain("event: error");
    expect(state.runs.get(liveOp)?.status).toBe("failed");
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => { resolve(); });
    });
  }
});

test("blocked immediate tool error still carries non-negative duration_ms", async () => {
  const statuses: Array<{ status: string; duration_ms?: number }> = [];
  await runAgentTurn(
    {
      sessionId: randomUUID(),
      route: {
        routeKind: "chat_primary",
        binding: {
          purpose: "chat_primary", provider_id: "faux", provider_name: "faux", protocol: "openai",
          base_url: "https://example.invalid", api_key: "k", model_id: "faux-model", dimensions: null, enabled: true,
        },
        model: {
          id: "faux-model", name: "faux-model", api: "openai-completions", provider: "faux",
          baseUrl: "https://example.invalid", reasoning: false, input: ["text"],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 128_000, maxTokens: 4096,
        },
      },
      systemPrompt: "sys",
      historyMessages: [],
      userText: "check",
      tools: [{
        name: "get_athlete_snapshot",
        label: "snap",
        description: "snap",
        parameters: { type: "object" },
        execute: () => Promise.resolve({ content: [{ type: "text", text: "ok" }], details: {} }),
      }],
      initialSkillName: null,
      initialSkillVersion: null,
      budgetLimits: { maxTurns: 2, maxToolCalls: 0, maxSeconds: 15, maxCostUsd: 1 },
      fakeModel: true,
      callbacks: {
        onTextDelta: () => undefined,
        onUiCard: () => undefined,
        onToolStatus: (s) => statuses.push({ status: s.status, ...(s.duration_ms !== undefined ? { duration_ms: s.duration_ms } : {}) }),
      },
    },
    new ActiveRunRegistry(),
  );
  const errStatus = statuses.find((s) => s.status === "error");
  expect(errStatus).toBeDefined();
  expect(typeof errStatus?.duration_ms).toBe("number");
  expect((errStatus?.duration_ms ?? -1) >= 0).toBe(true);
});
