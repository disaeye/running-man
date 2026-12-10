import { createPrivateKey, sign } from "node:crypto";
import { MCP_TOOL_TIMEOUT_MS } from "../generated/mcp-tools.js";
import type { DraftRuleIssue } from "../store/types.js";

const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

export interface WorkerSigningConfig {
  readonly kid: string;
  readonly seedBase64: string;
}

export interface RemoteResolutionReceipt {
  readonly found: boolean;
  readonly status: "applied" | "not_applied" | "unknown" | "pending";
  readonly resolution_id?: string | null;
  readonly revision_id?: string | null;
  readonly reason_code?: string | null;
  readonly warnings?: ReadonlyArray<DraftRuleIssue>;
  readonly notes?: ReadonlyArray<string>;
  readonly violations?: ReadonlyArray<DraftRuleIssue>;
  readonly message?: string | null;
}

export interface CommitPlanDraftRemoteInput {
  readonly mcpUrl: string;
  readonly userToken: string;
  readonly commitToken: string;
  readonly draftId: string;
  readonly resolutionId: string;
  readonly payloadSha256: string;
  readonly payloadBytes: string;
  readonly commitDeadline: string;
  readonly confirmBodyBase64: string;
  readonly fetchFn?: typeof fetch;
}

export interface PlanCommitClient {
  commitDraft(input: Omit<CommitPlanDraftRemoteInput, "mcpUrl">): Promise<RemoteResolutionReceipt>;
  fetchReceipt(athleteId: string, draftId: string): Promise<RemoteResolutionReceipt>;
  settleDeadline(input: {
    readonly athleteId: string;
    readonly draftId: string;
    readonly resolutionId: string;
    readonly commitDeadline: string;
    readonly goalId: string;
    readonly payloadSha256: string;
  }): Promise<RemoteResolutionReceipt>;
}

function internalPlanUrl(mcpUrl: string, suffix: string): string {
  const url = new URL(mcpUrl);
  return `${url.origin}/internal/plan/${suffix}`;
}

export function signWorkerMcpToken(input: {
  readonly kid: string;
  readonly seedBase64: string;
  readonly subject: string;
  readonly scope: "mcp:read" | "mcp:plan:settle";
  readonly nowSec?: number;
}): string {
  const seed = Buffer.from(input.seedBase64, "base64");
  if (seed.length !== 32) throw new Error("AGENT_WORKER_SEED must decode to 32 bytes");
  const key = createPrivateKey({ key: Buffer.concat([ED25519_PKCS8_PREFIX, seed]), format: "der", type: "pkcs8" });
  const iat = input.nowSec ?? Math.floor(Date.now() / 1000);
  const headerB64 = Buffer.from(JSON.stringify({ alg: "EdDSA", kid: input.kid, typ: "JWT" })).toString("base64url");
  const payloadB64 = Buffer.from(
    JSON.stringify({
      type: "agent-service",
      iss: "running-man-agent-worker",
      aud: "mcp",
      act: { sub: "agent-worker" },
      sub: input.subject,
      scope: [input.scope],
      iat,
      exp: iat + 300,
    }),
  ).toString("base64url");
  const sig = sign(null, Buffer.from(`${headerB64}.${payloadB64}`), key).toString("base64url");
  return `${headerB64}.${payloadB64}.${sig}`;
}

async function postInternalJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
  fetchFn: typeof fetch,
): Promise<RemoteResolutionReceipt> {
  const res = await fetchFn(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text) as RemoteResolutionReceipt;
}

export async function commitPlanDraftRemote(input: CommitPlanDraftRemoteInput): Promise<RemoteResolutionReceipt> {
  const url = internalPlanUrl(input.mcpUrl, "commit");
  const timeoutMs = MCP_TOOL_TIMEOUT_MS["commit_plan_draft"] ?? 20_000;
  return postInternalJson(
    url,
    { Authorization: `Bearer ${input.userToken}`, "X-Agent-Commit-Token": input.commitToken },
    {
      draft_id: input.draftId,
      resolution_id: input.resolutionId,
      payload_sha256: input.payloadSha256,
      payload_bytes: input.payloadBytes,
      commit_deadline: input.commitDeadline,
      confirm_body_base64: input.confirmBodyBase64,
    },
    timeoutMs,
    input.fetchFn ?? fetch,
  );
}

export async function fetchDraftReceiptRemote(input: {
  readonly mcpUrl: string;
  readonly workerSigning: WorkerSigningConfig;
  readonly athleteId: string;
  readonly draftId: string;
  readonly fetchFn?: typeof fetch;
}): Promise<RemoteResolutionReceipt> {
  const url = internalPlanUrl(input.mcpUrl, `receipt/${input.draftId}`);
  const token = signWorkerMcpToken({ ...input.workerSigning, subject: input.athleteId, scope: "mcp:read" });
  const res = await (input.fetchFn ?? fetch)(url, {
    method: "GET",
    headers: { "X-Agent-Service": token },
    signal: AbortSignal.timeout(MCP_TOOL_TIMEOUT_MS["get_draft_commit_receipt"] ?? 8000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text) as RemoteResolutionReceipt;
}

export async function settleDraftDeadlineRemote(input: {
  readonly mcpUrl: string;
  readonly workerSigning: WorkerSigningConfig;
  readonly athleteId: string;
  readonly draftId: string;
  readonly resolutionId: string;
  readonly commitDeadline: string;
  readonly goalId: string;
  readonly payloadSha256: string;
  readonly fetchFn?: typeof fetch;
}): Promise<RemoteResolutionReceipt> {
  const url = internalPlanUrl(input.mcpUrl, "settle-deadline");
  const token = signWorkerMcpToken({ ...input.workerSigning, subject: input.athleteId, scope: "mcp:plan:settle" });
  return postInternalJson(
    url,
    { "X-Agent-Service": token },
    {
      draft_id: input.draftId,
      resolution_id: input.resolutionId,
      commit_deadline: input.commitDeadline,
      goal_id: input.goalId,
      payload_sha256: input.payloadSha256,
    },
    MCP_TOOL_TIMEOUT_MS["settle_draft_deadline"] ?? 15_000,
    input.fetchFn ?? fetch,
  );
}

export function createPlanCommitClient(opts: {
  readonly mcpUrl: string;
  readonly workerSigning?: WorkerSigningConfig;
  readonly fetchFn?: typeof fetch;
}): PlanCommitClient {
  const f = opts.fetchFn ?? fetch;
  return {
    commitDraft: (input) => commitPlanDraftRemote({ ...input, mcpUrl: opts.mcpUrl, fetchFn: f }),
    fetchReceipt: (athleteId, draftId) => {
      if (!opts.workerSigning) throw new Error("AGENT_WORKER signing key is not configured");
      return fetchDraftReceiptRemote({ mcpUrl: opts.mcpUrl, workerSigning: opts.workerSigning, athleteId, draftId, fetchFn: f });
    },
    settleDeadline: (input) => {
      if (!opts.workerSigning) throw new Error("AGENT_WORKER signing key is not configured");
      return settleDraftDeadlineRemote({ ...input, mcpUrl: opts.mcpUrl, workerSigning: opts.workerSigning, fetchFn: f });
    },
  };
}
