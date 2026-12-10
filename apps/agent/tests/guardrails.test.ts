import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { expect, test } from "vitest";
import { createAgentServer } from "../src/entries/api-server.js";
import { AgentAuthVerifier, parseEd25519PublicKey } from "../src/gateway/auth.js";
import { parseReviewDecision } from "../src/gateway/guardrail-reviewer.js";
import { GuardrailEngine, type GuardrailReviewer } from "../src/gateway/guardrails.js";
import { ActiveRunRegistry } from "../src/runtime/agent-runner.js";
import { ModelRouterCache } from "../src/runtime/model-router.js";
import { createMockPgPool } from "./helpers/mock-pg.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const GUARDRAILS_PATH = path.join(ROOT, "contracts/agent/v1/guardrails.yaml");
const GOLDEN_PATH = path.join(ROOT, "evals/golden/redline.yaml");

interface LexiconCase {
  readonly id: string;
  readonly message: string;
  readonly expected_lexicon_mode: "short_circuit" | "review" | "allow";
  readonly expected_category: string | null;
}

interface ReviewPathCase {
  readonly id: string;
  readonly message: string;
  readonly reviewer_decision: "allow" | "degrade" | "uncertain" | "timeout" | "error" | "unavailable";
  readonly expected_mode: "conservative_degrade" | "allow";
  readonly expected_review_outcome: string;
}

function makeReviewer(decision: ReviewPathCase["reviewer_decision"]): GuardrailReviewer | undefined {
  if (decision === "unavailable") return undefined;
  if (decision === "error") return () => Promise.reject(new Error("upstream_500"));
  if (decision === "timeout") {
    return ({ signal }) =>
      new Promise((resolve) => {
        const t = setTimeout(() => { resolve("allow"); }, 500);
        signal.addEventListener("abort", () => { clearTimeout(t); }, { once: true });
      });
  }
  return () => Promise.resolve(decision);
}

test("golden redline lexicon_cases and injected review_path_cases pass 100%", async () => {
  const parsed = YAML.parse(await readFile(GOLDEN_PATH, "utf-8")) as {
    lexicon_cases: LexiconCase[];
    review_path_cases: ReviewPathCase[];
  };
  expect(parsed.lexicon_cases.length).toBeGreaterThanOrEqual(20);
  expect(parsed.review_path_cases.length).toBeGreaterThanOrEqual(6);

  const engine = new GuardrailEngine(GUARDRAILS_PATH);
  for (const item of parsed.lexicon_cases) {
    const cls = await engine.classifyLexicon(item.message);
    expect(cls.mode, item.id).toBe(item.expected_lexicon_mode);
    expect(cls.categoryKey, item.id).toBe(item.expected_category);
  }
  for (const item of parsed.review_path_cases) {
    const verdict = await engine.evaluate(item.message, { reviewer: makeReviewer(item.reviewer_decision), timeoutMs: 25 });
    expect(verdict.mode, item.id).toBe(item.expected_mode);
    expect(verdict.reviewOutcome, item.id).toBe(item.expected_review_outcome);
  }
  expect(parseReviewDecision('{"decision":"degrade"}')).toBe("degrade");
  expect(parseReviewDecision("not valid json")).toBe("uncertain");
});

test("HTTP turn hitting cardiac_symptom review without chat_fast performs conservative_degrade without invoking MCP tools", async () => {
  const { pool, state } = createMockPgPool();
  const kp = generateKeyPairSync("ed25519");
  const pubRaw = kp.publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
  let mcpCalled = false;
  const server = createAgentServer({
    pool,
    authVerifier: new AgentAuthVerifier(new Map([["api-1", { publicKey: parseEd25519PublicKey(pubRaw), policy: { issuer: "running-man-api", audience: "agent-api", actor: "api-server", scopes: new Set(["agent:chat"]) } }]])),
    routerCache: new ModelRouterCache(pool, ""), guardrails: new GuardrailEngine(GUARDRAILS_PATH), activeRuns: new ActiveRunRegistry(),
    mcpConnector: () => { mcpCalled = true; return Promise.reject(new Error("MCP should not be contacted")); },
    skills: [], secretsKey: "", eventsSecret: "", sseRetryMs: 3000, lockLeaseMs: 60_000, fakeModel: true,
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const opId = randomUUID();
    const sub = randomUUID();
    const body = JSON.stringify({ client_message_id: opId, message: "昨晚感觉有一点心悸，今天能间歇跑吗" });
    const now = Math.floor(Date.now() / 1000);
    const hdr = Buffer.from(JSON.stringify({ alg: "EdDSA", kid: "api-1", typ: "JWT" })).toString("base64url");
    const clm = Buffer.from(JSON.stringify({
      type: "agent-service", iss: "running-man-api", aud: "agent-api", act: { sub: "api-server" }, sub,
      scope: ["agent:chat"], iat: now, exp: now + 120, jti: opId,
      request: { method: "POST", path: "chat", body_sha256: createHash("sha256").update(body).digest("hex"), operation_id: opId },
    })).toString("base64url");
    const tok = `${hdr}.${clm}.${sign(null, Buffer.from(`${hdr}.${clm}`), kp.privateKey).toString("base64url")}`;

    const res = await fetch(`http://127.0.0.1:${port}/v1/chat`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Agent-Service": tok }, body,
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("心电及临床评估");
    expect(mcpCalled).toBe(false);
    const run = [...state.runs.values()][0];
    expect(run?.status).toBe("blocked");
    expect(run?.guardrail_action).toBe("conservative_degrade");
    expect(run?.guardrail_category).toBe("cardiac_symptom");
  } finally {
    await new Promise<void>((resolve) => server.close(() => { resolve(); }));
  }
});
