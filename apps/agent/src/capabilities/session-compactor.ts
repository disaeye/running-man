import { randomUUID } from "node:crypto";
import type pg from "pg";
import {
  acquireSessionLease,
  commitSessionCompaction,
  getSession,
  getSessionMessages,
  releaseSessionLease,
} from "../store/sessions.js";
import { isAccountDeleted } from "../store/tombstone.js";
import type { MessageRecord } from "../store/types.js";

export const DEFAULT_COMPACT_THRESHOLD_TOKENS = 16_000;
export const KEEP_RECENT_MESSAGES = 6;
const MAX_SUMMARY_CHARS = 2400;

export interface SessionCompactorDeps {
  readonly pool: pg.Pool;
  readonly lockLeaseMs?: number;
  readonly summarize?: (input: {
    readonly previousSummary: string | null;
    readonly messages: ReadonlyArray<MessageRecord>;
  }) => Promise<string>;
}

export interface CompactSessionResult {
  readonly compacted: boolean;
  readonly compactedCount: number;
  readonly lastCompactedMsgId: string | null;
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

function buildFallbackSummary(previousSummary: string | null, messages: ReadonlyArray<MessageRecord>): string {
  const bullets = messages.map((m) => `- [${m.role}] ${m.content_text.replace(/\s+/g, " ").trim().slice(0, 140)}`);
  const merged = [previousSummary?.trim(), ...bullets].filter(Boolean).join("\n");
  return merged.length <= MAX_SUMMARY_CHARS ? merged : merged.slice(-MAX_SUMMARY_CHARS);
}

function sliceUncompacted(
  messages: ReadonlyArray<MessageRecord>,
  lastCompactedId: string | null | undefined,
): MessageRecord[] {
  const committed = messages.filter((m) => m.status === "committed");
  if (!lastCompactedId) return committed;
  const idx = committed.findIndex((m) => m.id === lastCompactedId);
  return idx >= 0 ? committed.slice(idx + 1) : committed;
}

async function persistCompactedSummary(
  deps: SessionCompactorDeps,
  input: { readonly sessionId: string; readonly athleteId: string },
  summaryText: string,
  lastCompactedMsgId: string,
): Promise<void> {
  const lockOwner = `compactor-${randomUUID()}`;
  const lease = await acquireSessionLease(deps.pool, input.sessionId, input.athleteId, lockOwner, deps.lockLeaseMs ?? 30_000);
  try {
    await commitSessionCompaction(deps.pool, {
      sessionId: input.sessionId,
      athleteId: input.athleteId,
      lockOwner,
      lockEpoch: lease.lockEpoch,
      summaryText: summaryText.trim() || "（已滚动压缩早期对话）",
      lastCompactedMsgId,
    });
  } finally {
    await releaseSessionLease(deps.pool, input.sessionId, lease.lockEpoch, lockOwner).catch(() => undefined);
  }
}

export async function compactSessionIfNeeded(
  deps: SessionCompactorDeps,
  input: { readonly sessionId: string; readonly athleteId: string; readonly thresholdTokens?: number },
): Promise<CompactSessionResult> {
  if (await isAccountDeleted(deps.pool, input.athleteId)) {
    return { compacted: false, compactedCount: 0, lastCompactedMsgId: null };
  }
  const [session, messages] = await Promise.all([
    getSession(deps.pool, input.sessionId, input.athleteId),
    getSessionMessages(deps.pool, input.sessionId, input.athleteId, 200),
  ]);
  const uncompacted = sliceUncompacted(messages, session.last_compacted_msg_id);
  const threshold = input.thresholdTokens ?? DEFAULT_COMPACT_THRESHOLD_TOKENS;
  const totalTokens = uncompacted.reduce((acc, m) => acc + estimateTokens(m.content_text), 0);
  const tailMsg = uncompacted[uncompacted.length - KEEP_RECENT_MESSAGES - 1];
  if (uncompacted.length <= KEEP_RECENT_MESSAGES || totalTokens < threshold || !tailMsg) {
    return { compacted: false, compactedCount: 0, lastCompactedMsgId: session.last_compacted_msg_id ?? null };
  }
  const toCompact = uncompacted.slice(0, uncompacted.length - KEEP_RECENT_MESSAGES);
  const summaryText = deps.summarize
    ? await deps.summarize({ previousSummary: session.context_summary, messages: toCompact })
    : buildFallbackSummary(session.context_summary, toCompact);
  await persistCompactedSummary(deps, input, summaryText, tailMsg.id);
  return { compacted: true, compactedCount: toCompact.length, lastCompactedMsgId: tailMsg.id };
}
