import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { expect, test } from "vitest";
import { createAgentServer } from "../src/entries/api-server.js";
import { AgentAuthVerifier, parseEd25519PublicKey } from "../src/gateway/auth.js";
import { GuardrailEngine } from "../src/gateway/guardrails.js";
import { AGENT_PROXY_ROUTES, AGENT_SERVICE_ENDPOINTS } from "../src/gateway/http-routes.js";
import { ActiveRunRegistry } from "../src/runtime/agent-runner.js";
import { ModelRouterCache } from "../src/runtime/model-router.js";
import { createMockPgPool } from "./helpers/mock-pg.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

function signToken(
  kp: ReturnType<typeof generateKeyPairSync>,
  opts: { kid: string; iss: string; actor: string; sub: string; scope: string[]; method: string; path: string; body: string },
): string {
  const opId = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const hdr = Buffer.from(JSON.stringify({ alg: "EdDSA", kid: opts.kid, typ: "JWT" })).toString("base64url");
  const clm = Buffer.from(JSON.stringify({
    type: "agent-service", iss: opts.iss, aud: "agent-api", act: { sub: opts.actor }, sub: opts.sub,
    scope: opts.scope, iat: now, exp: now + 120, jti: opId,
    request: { method: opts.method, path: opts.path, body_sha256: createHash("sha256").update(opts.body).digest("hex"), operation_id: opId },
  })).toString("base64url");
  return `${hdr}.${clm}.${sign(null, Buffer.from(`${hdr}.${clm}`), kp.privateKey).toString("base64url")}`;
}

test("TS agent HTTP server handles every proxy_route and service_endpoint declared in agent-http.yaml", async () => {
  const rawYaml = YAML.parse(await readFile(path.join(ROOT, "contracts/agent/v1/agent-http.yaml"), "utf-8")) as {
    proxy_routes: Array<{ path: string; methods: string[] }>;
    service_endpoints: Array<{ path: string; methods: string[] }>;
  };
  expect(AGENT_PROXY_ROUTES.map(([p, m]) => ({ path: p, methods: [...m] }))).toEqual(rawYaml.proxy_routes.map((r) => ({ path: r.path, methods: r.methods })));
  expect(AGENT_SERVICE_ENDPOINTS.map(([p, m]) => ({ path: p, methods: [...m] }))).toEqual(rawYaml.service_endpoints.map((r) => ({ path: r.path, methods: r.methods })));

  const { pool, state } = createMockPgPool();
  const seededAthlete = randomUUID();
  const seededSessId = randomUUID();
  const seededProviderId = randomUUID();
  const seededSourceId = randomUUID();
  const seededMemoryId = randomUUID();
  const seededDraftId = randomUUID();
  const seededJobId = randomUUID();
  const seededEventId = `evt-${randomUUID()}`;
  const seededEvalId = randomUUID();
  const nowIso = new Date().toISOString();
  state.drafts.set(seededDraftId, {
    id: seededDraftId, athlete_id: seededAthlete, session_id: seededSessId, goal_id: randomUUID(),
    scope: "daily_adjust", status: "pending", payload_bytes: "{}", payload_sha256: "a".repeat(64),
    diff_summary: ["降量恢复跑"], warnings_json: [], notes_json: [], affected_event_ids: ["evt-1"],
    rationale: "seeded", resolution_id: null, commit_deadline: null, revision_id: null,
    resolution_reason: null, violations_json: [],
    expires_at: new Date(Date.now() + 3600_000).toISOString(), resolved_at: null,
    created_at: nowIso, updated_at: nowIso,
  });
  state.memory.memories.set(seededMemoryId, {
    id: seededMemoryId, athlete_id: seededAthlete, memory_type: "standing_profile", category: "training_preference",
    content: "周二不做高强度间歇", status: "proposed", author: "agent", source_session_id: seededSessId,
    version: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });
  state.knowledge.sources.set(seededSourceId, {
    source_id: seededSourceId, slug: "seeded-kb", title: "Seeded KB", url: "", doi: "", license_note: "",
    evidence_level: 1, status: "active", imported_by: "test", imported_at: new Date().toISOString(), withdrawn_at: null,
  });
  state.sessions.set(seededSessId, {
    id: seededSessId, athlete_id: seededAthlete, title: "seeded", status: "active", active_run_id: null,
    lock_owner: null, lock_epoch: 0, lock_expires_at: null, context_summary: null,
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });
  state.providers.set(seededProviderId, {
    id: seededProviderId, name: "p", protocol: "openai", base_url: "", encrypted_api_key: "v1:x", api_key_last4: "1234",
    capabilities: ["chat", "decision"], models: [], input_cost_per_mtok: null, output_cost_per_mtok: null, cache_read_cost_per_mtok: null, enabled: true,
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });
  state.bindings.set("decision", {
    purpose: "decision", provider_id: seededProviderId, model_id: "decision-model",
    dimensions: null, enabled: true, updated_at: nowIso,
  });
  state.memory.jobs.set(seededJobId, {
    id: seededJobId, job_name: "proactive-coach", athlete_id: seededAthlete, payload_json: {},
    status: "failed", attempts: 1, max_attempts: 3, run_after: nowIso,
    locked_at: null, locked_by: null, last_error: "seeded", created_at: nowIso, updated_at: nowIso,
  });
  state.events.set(seededEventId, {
    event_id: seededEventId, event_type: "workout_synced", subject_id: seededAthlete,
    payload_json: { summary: "seeded" }, status: "failed",
    received_at: nowIso, processed_at: null, error_summary: "seeded",
  });
  state.evals.set(seededEvalId, {
    id: seededEvalId, run_id: randomUUID(), athlete_id: seededAthlete, skill_name: "chat",
    overall_score: 0.85, numeric_faithful: true, guardrail_compliant: true, citation_supported: true,
    dimensions_json: { overall: 0.85 }, review_status: "pending", reviewer_note: null,
    created_at: nowIso, updated_at: nowIso,
  });

  const apiKp = generateKeyPairSync("ed25519");
  const admKp = generateKeyPairSync("ed25519");
  const pub = (k: ReturnType<typeof generateKeyPairSync>["publicKey"]) => k.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
  const server = createAgentServer({
    pool,
    authVerifier: new AgentAuthVerifier(new Map([
      ["api-1", { publicKey: parseEd25519PublicKey(pub(apiKp.publicKey)), policy: { issuer: "running-man-api", audience: "agent-api", actor: "api-server", scopes: new Set(["agent:chat", "agent:draft:confirm", "agent:admin:read"]) } }],
      ["adm-1", { publicKey: parseEd25519PublicKey(pub(admKp.publicKey)), policy: { issuer: "running-man-api-admin", audience: "agent-api", actor: "api-admin", scopes: new Set(["agent:admin:write"]) } }],
    ])),
    routerCache: new ModelRouterCache(pool, ""), guardrails: new GuardrailEngine(path.join(ROOT, "contracts/agent/v1/guardrails.yaml")),
    activeRuns: new ActiveRunRegistry(), mcpConnector: null, skills: [], secretsKey: "", eventsSecret: "sec", sseRetryMs: 3000, lockLeaseMs: 60_000, fakeModel: true,
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
    expect((await fetch(`http://127.0.0.1:${port}/internal/events`, { method: "POST", body: "{}" })).status).not.toBe(404);
    for (const route of rawYaml.proxy_routes) {
      const concrete = route.path
        .replace("{session_id}", seededSessId)
        .replace("{provider_id}", seededProviderId)
        .replace("{source_id}", seededSourceId)
        .replace("{memory_id}", seededMemoryId)
        .replace("{draft_id}", seededDraftId)
        .replace("{job_id}", seededJobId)
        .replace("{event_id}", seededEventId)
        .replace("{eval_id}", seededEvalId)
        .replace("{purpose}", "decision");
      for (const method of route.methods) {
        const isWriteAdm = concrete.startsWith("/admin/") && method !== "GET";
        const isConfirm = method === "POST" && concrete.endsWith("/confirm");
        const scope = isWriteAdm ? ["agent:admin:write"] : [isConfirm ? "agent:draft:confirm" : (concrete.startsWith("/admin/") ? "agent:admin:read" : "agent:chat")];
        const body = method === "GET" ? "" : "{}";
        const tok = signToken(isWriteAdm ? admKp : apiKp, {
          kid: isWriteAdm ? "adm-1" : "api-1", iss: isWriteAdm ? "running-man-api-admin" : "running-man-api",
          actor: isWriteAdm ? "api-admin" : "api-server", sub: seededAthlete, scope,
          method, path: concrete.replace(/^\//, ""), body,
        });
        const res = await fetch(`http://127.0.0.1:${port}/v1${concrete}`, { method, headers: { "X-Agent-Service": tok }, ...(body ? { body } : {}) });
        expect(res.status, `${method} ${route.path} matched handler`).not.toBe(404);
      }
    }
    const unkTok = signToken(apiKp, { kid: "api-1", iss: "running-man-api", actor: "api-server", sub: seededAthlete, scope: ["agent:chat"], method: "GET", path: "undeclared", body: "" });
    expect((await fetch(`http://127.0.0.1:${port}/v1/undeclared`, { headers: { "X-Agent-Service": unkTok } })).status).toBe(404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => { resolve(); }));
  }
});
