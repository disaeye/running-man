import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { parseEd25519PublicKey, type AgentTrustedKey } from "../gateway/auth.js";

export interface AgentServerConfig {
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
  readonly mcpUrl: string;
  readonly secretsKey: string;
  readonly eventsSecret: string;
  readonly otlpEndpoint: string;
  readonly otlpServiceName: string;
  readonly guardrailsPath: string;
  readonly skillsDir: string;
  readonly sseRetryMs: number;
  readonly lockLeaseMs: number;
  readonly fakeModel: boolean;
  readonly inlineWorker: boolean;
  readonly listenNotifications: boolean;
  readonly horizonIntervalMs: number;
  readonly evalIntervalMs: number;
  readonly trustedKeys: ReadonlyMap<string, AgentTrustedKey>;
  readonly workerSigning?: { readonly kid: string; readonly seedBase64: string } | undefined;
}

const PostgresDsnSchema = z
  .string()
  .trim()
  .min(1, "DATABASE_URL is required")
  .refine((v) => v.startsWith("postgres://") || v.startsWith("postgresql://"), "DATABASE_URL must be a postgresql:// DSN");

const HttpUrlSchema = z
  .url("MCP_URL must be a valid URL")
  .trim()
  .refine((v) => v.startsWith("http://") || v.startsWith("https://"), "MCP_URL must use http or https");

const AgentEnvSchema = z.object({
  HOST: z.string().trim().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(31005),
  DATABASE_URL: PostgresDsnSchema,
  MCP_URL: HttpUrlSchema.default("http://127.0.0.1:31007/mcp"),
  AGENT_SECRETS_KEY: z.string().trim().default(""),
  AGENT_EVENTS_SECRET: z.string().trim().default(""),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().trim().default(""),
  OTEL_SERVICE_NAME: z.string().trim().min(1).default("running-man-agent"),
  AGENT_GUARDRAILS_PATH: z.string().trim().optional(),
  AGENT_SKILLS_DIR: z.string().trim().optional(),
  AGENT_SSE_RETRY_MS: z.coerce.number().int().min(100).max(60_000).default(3000),
  AGENT_LOCK_LEASE_MS: z.coerce.number().int().min(1000).max(300_000).default(60_000),
  FAKE_MODEL: z.enum(["0", "1"]).default("0"),
  AGENT_INLINE_WORKER: z.enum(["0", "1"]).default("1"),
  // PG LISTEN connections are kept open forever, which keeps a free-tier Neon
  // compute (and possibly a sleeping Railway service) awake. Single-process
  // cloud deployments disable them and invalidate caches in-process instead.
  AGENT_NOTIFY_LISTENERS: z.enum(["0", "1"]).default("1"),
  AGENT_HORIZON_INTERVAL_MS: z.coerce.number().int().min(60_000).max(86_400_000).default(60 * 60_000),
  AGENT_EVAL_INTERVAL_MS: z.coerce.number().int().min(60_000).max(86_400_000).default(60 * 60_000),
  AGENT_SIGNING_KID: z.string().trim().default(""),
  AGENT_SIGNING_PUBLIC_KEY: z.string().trim().default(""),
  AGENT_ADMIN_SIGNING_KID: z.string().trim().default(""),
  AGENT_ADMIN_SIGNING_PUBLIC_KEY: z.string().trim().default(""),
  AGENT_WORKER_KID: z.string().trim().default(""),
  AGENT_WORKER_SEED: z.string().trim().default(""),
});

function defaultPath(relFromEntries: string): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), relFromEntries);
}

function normalizeEmptyEnv(env: NodeJS.ProcessEnv): Record<string, string | undefined> {
  const clean: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) {
    clean[k] = typeof v === "string" && v.trim().length > 0 ? v.trim() : undefined;
  }
  return clean;
}

function addTrustedPair(
  keys: Map<string, AgentTrustedKey>,
  kid: string,
  pub: string,
  label: string,
  policy: AgentTrustedKey["policy"],
): void {
  if (Boolean(kid) !== Boolean(pub)) {
    throw new Error(`${label} requires both KID and PUBLIC_KEY when configured`);
  }
  if (kid && pub) {
    keys.set(kid, { publicKey: parseEd25519PublicKey(pub), policy });
  }
}

export function buildTrustedKeysFromEnv(env: NodeJS.ProcessEnv): ReadonlyMap<string, AgentTrustedKey> {
  const keys = new Map<string, AgentTrustedKey>();
  addTrustedPair(keys, env["AGENT_SIGNING_KID"]?.trim() ?? "", env["AGENT_SIGNING_PUBLIC_KEY"]?.trim() ?? "", "AGENT_SIGNING", {
    issuer: "running-man-api",
    audience: "agent-api",
    actor: "api-server",
    scopes: new Set(["agent:chat", "agent:draft:confirm", "agent:admin:read"]),
  });
  addTrustedPair(keys, env["AGENT_ADMIN_SIGNING_KID"]?.trim() ?? "", env["AGENT_ADMIN_SIGNING_PUBLIC_KEY"]?.trim() ?? "", "AGENT_ADMIN_SIGNING", {
    issuer: "running-man-api-admin", audience: "agent-api", actor: "api-admin", scopes: new Set(["agent:admin:write"]),
  });
  return keys;
}

function parseWorkerSigning(parsed: z.infer<typeof AgentEnvSchema>): AgentServerConfig["workerSigning"] {
  if (Boolean(parsed.AGENT_WORKER_KID) !== Boolean(parsed.AGENT_WORKER_SEED)) {
    throw new Error("AGENT_WORKER requires both KID and SEED when configured");
  }
  if (!parsed.AGENT_WORKER_KID || !parsed.AGENT_WORKER_SEED) return undefined;
  if (Buffer.from(parsed.AGENT_WORKER_SEED, "base64").length !== 32) {
    throw new Error("AGENT_WORKER_SEED must decode to 32 bytes");
  }
  return { kid: parsed.AGENT_WORKER_KID, seedBase64: parsed.AGENT_WORKER_SEED };
}

function assertProductionSecrets(parsed: z.infer<typeof AgentEnvSchema>): void {
  if (parsed.FAKE_MODEL === "1") return;
  if (!parsed.AGENT_SECRETS_KEY) {
    throw new Error("AGENT_SECRETS_KEY is required unless FAKE_MODEL=1");
  }
  if (!parsed.AGENT_EVENTS_SECRET) {
    throw new Error("AGENT_EVENTS_SECRET is required unless FAKE_MODEL=1");
  }
}

function parseAgentEnv(env: NodeJS.ProcessEnv): z.infer<typeof AgentEnvSchema> {
  const res = AgentEnvSchema.safeParse(normalizeEmptyEnv(env));
  if (!res.success) {
    const first = res.error.issues[0];
    throw new Error(`Invalid Agent configuration (${first?.path.join(".") || "env"}): ${first?.message ?? "validation failed"}`);
  }
  assertProductionSecrets(res.data);
  return res.data;
}

export function loadAgentConfig(env: NodeJS.ProcessEnv = process.env): AgentServerConfig {
  const parsed = parseAgentEnv(env);
  const trustedKeys = buildTrustedKeysFromEnv(env);
  const workerSigning = parseWorkerSigning(parsed);
  return {
    host: parsed.HOST, port: parsed.PORT, databaseUrl: parsed.DATABASE_URL, mcpUrl: parsed.MCP_URL,
    secretsKey: parsed.AGENT_SECRETS_KEY, eventsSecret: parsed.AGENT_EVENTS_SECRET,
    otlpEndpoint: parsed.OTEL_EXPORTER_OTLP_ENDPOINT, otlpServiceName: parsed.OTEL_SERVICE_NAME,
    guardrailsPath: parsed.AGENT_GUARDRAILS_PATH ?? defaultPath("../../../../contracts/agent/v1/guardrails.yaml"),
    skillsDir: parsed.AGENT_SKILLS_DIR ?? defaultPath("../../skills"),
    sseRetryMs: parsed.AGENT_SSE_RETRY_MS, lockLeaseMs: parsed.AGENT_LOCK_LEASE_MS,
    fakeModel: parsed.FAKE_MODEL === "1", inlineWorker: parsed.AGENT_INLINE_WORKER === "1",
    listenNotifications: parsed.AGENT_NOTIFY_LISTENERS === "1",
    horizonIntervalMs: parsed.AGENT_HORIZON_INTERVAL_MS, evalIntervalMs: parsed.AGENT_EVAL_INTERVAL_MS,
    trustedKeys,
    ...(workerSigning ? { workerSigning } : {}),
  };
}
