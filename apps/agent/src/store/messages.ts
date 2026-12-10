import { randomUUID } from "node:crypto";
import type pg from "pg";
import { withTransaction, type QueryExecutor } from "./pg.js";
import { assertSessionFence } from "./sessions.js";
import { acquireAthleteSharedLock, assertNotDeleted } from "./tombstone.js";
import {
  StoreConflictError,
  StoreNotFoundError,
  type MessageRecord,
  type MessageStatus,
  type RunRecord,
  type RunStatus,
  type UiCardSpec,
} from "./types.js";

const MESSAGE_COLUMNS = `
  id::text AS id, session_id::text AS session_id, athlete_id::text AS athlete_id,
  role, client_message_id::text AS client_message_id, request_digest,
  run_id::text AS run_id, content_text, ui_cards_json, status,
  created_at::text AS created_at
`;

const RUN_COLUMNS = `
  id::text AS id, session_id::text AS session_id, athlete_id::text AS athlete_id,
  trigger_type, client_message_id::text AS client_message_id, status,
  provider_name, model_id, route_kind, trace_id, tool_names,
  input_tokens, output_tokens, cache_read_tokens, cost_usd,
  tool_calls_count, latency_ms, skill_name, guardrail_action, guardrail_category,
  error_code, error_summary, started_at::text AS started_at,
  finished_at::text AS finished_at
`;

export interface PrepareMessageInput {
  readonly sessionId: string;
  readonly athleteId: string;
  readonly clientMessageId: string;
  readonly requestDigest: string;
  readonly contentText: string;
}

export type PrepareMessageResult =
  | { readonly kind: "created"; readonly userMessage: MessageRecord; readonly run: RunRecord }
  | {
      readonly kind: "replay";
      readonly userMessage: MessageRecord;
      readonly assistantMessage: MessageRecord | null;
      readonly run: RunRecord | null;
      readonly sessionLeaseActive: boolean;
    };

async function queryReplayArtifacts(client: QueryExecutor, sessionId: string, runId: string | null) {
  if (!runId) return { run: null, asst: null };
  const [runRes, asstRes] = await Promise.all([
    client.query<RunRecord>(`SELECT ${RUN_COLUMNS} FROM agent_runs WHERE id = $1`, [runId]),
    client.query<MessageRecord>(
      `SELECT ${MESSAGE_COLUMNS} FROM agent_messages WHERE session_id = $1 AND run_id = $2 AND role = 'assistant' ORDER BY created_at DESC LIMIT 1`,
      [sessionId, runId],
    ),
  ]);
  return { run: runRes.rows[0] ?? null, asst: asstRes.rows[0] ?? null };
}

async function findReplayState(client: QueryExecutor, sessionId: string, userMessage: MessageRecord): Promise<ReplayLookupResult> {
  const [artifacts, leaseRes] = await Promise.all([
    queryReplayArtifacts(client, sessionId, userMessage.run_id),
    client.query<{ lease_active: boolean }>("SELECT (lock_owner IS NOT NULL AND lock_expires_at > clock_timestamp()) AS lease_active FROM agent_sessions WHERE id = $1", [sessionId]),
  ]);
  return { kind: "replay", userMessage, assistantMessage: artifacts.asst, run: artifacts.run, sessionLeaseActive: Boolean(leaseRes.rows[0]?.lease_active) };
}

async function insertMessageAndRun(client: QueryExecutor, input: PrepareMessageInput): Promise<PrepareMessageResult> {
  const runId = randomUUID();
  const titleHint = input.contentText.trim().slice(0, 60);
  const runRes = await client.query<RunRecord>(
    `INSERT INTO agent_runs (id, session_id, athlete_id, trigger_type, client_message_id, status)
     VALUES ($1, $2, $3, 'chat', $4, 'running')
     RETURNING ${RUN_COLUMNS}`,
    [runId, input.sessionId, input.athleteId, input.clientMessageId],
  );
  const msgRes = await client.query<MessageRecord>(
    `INSERT INTO agent_messages
       (session_id, athlete_id, role, client_message_id, request_digest, run_id, content_text, status)
     VALUES ($1, $2, 'user', $3, $4, $5, $6, 'accepted')
     RETURNING ${MESSAGE_COLUMNS}`,
    [input.sessionId, input.athleteId, input.clientMessageId, input.requestDigest, runId, input.contentText],
  );
  await client.query(
    "UPDATE agent_sessions SET active_run_id = $2, title = CASE WHEN title = '' THEN $3 ELSE title END, updated_at = now() WHERE id = $1",
    [input.sessionId, runId, titleHint],
  );
  const [userMessage, run] = [msgRes.rows[0], runRes.rows[0]];
  if (!userMessage || !run) throw new Error("Failed to persist user message and run");
  return { kind: "created", userMessage, run };
}

export type ReplayLookupResult = Extract<PrepareMessageResult, { kind: "replay" }>;

export async function findReplayByAthleteClientMessageId(
  db: QueryExecutor,
  athleteId: string,
  clientMessageId: string,
  requestDigest: string,
): Promise<ReplayLookupResult | null> {
  const res = await db.query<MessageRecord>(
    `SELECT ${MESSAGE_COLUMNS} FROM agent_messages
      WHERE athlete_id = $1 AND client_message_id = $2
      LIMIT 1`,
    [athleteId, clientMessageId],
  );
  const prev = res.rows[0];
  if (!prev) return null;
  if (prev.request_digest !== requestDigest) {
    throw new StoreConflictError("client_message_id already exists with different payload");
  }
  return findReplayState(db, prev.session_id, prev);
}

export async function findReplayByClientMessageId(
  db: QueryExecutor,
  sessionId: string,
  athleteId: string,
  clientMessageId: string,
  requestDigest: string,
): Promise<ReplayLookupResult | null> {
  const existing = await db.query<MessageRecord>(
    `SELECT ${MESSAGE_COLUMNS} FROM agent_messages
      WHERE session_id = $1 AND athlete_id = $2 AND client_message_id = $3`,
    [sessionId, athleteId, clientMessageId],
  );
  const prev = existing.rows[0];
  if (!prev) return null;
  if (prev.request_digest !== requestDigest) {
    throw new StoreConflictError("client_message_id already exists with different payload");
  }
  return findReplayState(db, sessionId, prev);
}

export async function prepareUserMessageAndRun(pool: pg.Pool, input: PrepareMessageInput): Promise<PrepareMessageResult> {
  return withTransaction(pool, async (client) => {
    await acquireAthleteSharedLock(client, input.athleteId);
    await assertNotDeleted(client, input.athleteId);
    const sessRes = await client.query("SELECT id FROM agent_sessions WHERE id = $1 AND athlete_id = $2", [input.sessionId, input.athleteId]);
    if ((sessRes.rowCount ?? 0) === 0) throw new StoreNotFoundError(`Session ${input.sessionId} not found`);
    const replay = await findReplayByClientMessageId(client, input.sessionId, input.athleteId, input.clientMessageId, input.requestDigest);
    return replay ?? insertMessageAndRun(client, input);
  });
}

export interface CommitAssistantTurnInput {
  readonly sessionId: string;
  readonly athleteId: string;
  readonly lockOwner: string;
  readonly lockEpoch: number;
  readonly userMessageId: string;
  readonly assistantMessageId?: string;
  readonly runId: string;
  readonly assistantText: string;
  readonly uiCards: ReadonlyArray<UiCardSpec>;
  readonly status: "completed" | "produced" | "blocked" | "short_circuited" | "failed" | "aborted" | "cancelled";
  readonly providerName: string | null;
  readonly modelId: string | null;
  readonly routeKind: string;
  readonly traceId: string | null;
  readonly toolNames: ReadonlyArray<string>;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens?: number;
  readonly costUsd?: number;
  readonly toolCallsCount: number;
  readonly latencyMs: number;
  readonly skillName?: string | null;
  readonly skillVersion?: number | null;
  readonly guardrailAction?: string | null;
  readonly guardrailCategory?: string | null;
  readonly budgetJson?: Record<string, unknown>;
  readonly spentJson?: Record<string, unknown>;
  readonly errorCode?: string;
  readonly errorSummary?: string;
}

function messageStatusForRun(runStatus: CommitAssistantTurnInput["status"]): MessageStatus {
  if (runStatus === "aborted" || runStatus === "cancelled") return "aborted";
  if (runStatus === "failed") return "failed";
  return "committed";
}

function nullableOrDefault<T>(val: T | undefined, fallback: T): T {
  return val === undefined ? fallback : val;
}

function buildRunParams(input: CommitAssistantTurnInput): unknown[] {
  return [
    input.runId, input.status, input.providerName, input.modelId, input.routeKind,
    input.traceId, [...input.toolNames], input.inputTokens, input.outputTokens,
    nullableOrDefault(input.cacheReadTokens, 0), nullableOrDefault(input.costUsd, 0), input.toolCallsCount,
    input.latencyMs, input.lockEpoch, input.skillName ?? null, input.skillVersion ?? null,
    input.guardrailAction ?? null, input.guardrailCategory ?? null,
    JSON.stringify(nullableOrDefault(input.budgetJson, {})), JSON.stringify(nullableOrDefault(input.spentJson, {})),
    input.errorCode ?? null, input.errorSummary ?? null,
  ];
}

async function finalizeRunRecord(client: QueryExecutor, input: CommitAssistantTurnInput): Promise<void> {
  await client.query(
    `UPDATE agent_runs
        SET status = $2, provider_name = $3, model_id = $4, route_kind = $5,
            trace_id = $6, tool_names = $7, input_tokens = $8, output_tokens = $9,
            cache_read_tokens = $10, cost_usd = $11, tool_calls_count = $12,
            latency_ms = $13, lock_epoch = $14, skill_name = $15, skill_version = $16,
            guardrail_action = $17, guardrail_category = $18, budget_json = $19::jsonb,
            spent_json = $20::jsonb, error_code = $21, error_summary = $22, finished_at = now()
      WHERE id = $1`,
    buildRunParams(input),
  );
}

export async function commitAssistantTurnWithFence(pool: pg.Pool, input: CommitAssistantTurnInput): Promise<MessageRecord | null> {
  return withTransaction(pool, async (client) => {
    await assertSessionFence(client, input.sessionId, input.athleteId, input.lockOwner, input.lockEpoch);
    const msgStatus = messageStatusForRun(input.status);
    await client.query("UPDATE agent_messages SET status = $2 WHERE id = $1", [input.userMessageId, msgStatus]);
    await finalizeRunRecord(client, input);
    if (!input.assistantText && input.uiCards.length === 0) return null;
    const msgId = input.assistantMessageId ?? randomUUID();
    const res = await client.query<MessageRecord>(
      `INSERT INTO agent_messages (id, session_id, athlete_id, role, run_id, content_text, ui_cards_json, status)
       VALUES ($1, $2, $3, 'assistant', $4, $5, $6::jsonb, $7)
       RETURNING ${MESSAGE_COLUMNS}`,
      [msgId, input.sessionId, input.athleteId, input.runId, input.assistantText, JSON.stringify(input.uiCards), msgStatus],
    );
    return res.rows[0] ?? null;
  });
}

export async function markRunTerminalFallback(
  pool: pg.Pool,
  input: { readonly runId: string; readonly userMessageId: string; readonly status: Extract<RunStatus, "failed" | "cancelled">; readonly errorCode: string; readonly errorSummary: string; readonly latencyMs: number },
): Promise<void> {
  await withTransaction(pool, async (client) => {
    await client.query("UPDATE agent_runs SET status = $2, error_code = $3, error_summary = $4, latency_ms = $5, finished_at = now() WHERE id = $1 AND status IN ('queued', 'accepted', 'running')", [input.runId, input.status, input.errorCode, input.errorSummary, input.latencyMs]);
    await client.query("UPDATE agent_messages SET status = $2 WHERE id = $1 AND status IN ('accepted', 'streaming')", [input.userMessageId, input.status === "cancelled" ? "cancelled" : "failed"]);
    await client.query("UPDATE agent_sessions SET lock_owner = NULL, lock_expires_at = NULL, active_run_id = NULL WHERE active_run_id = $1 AND (lock_owner IS NULL OR lock_expires_at <= clock_timestamp())", [input.runId]);
  });
}
