import type { ServerResponse } from "node:http";
import type pg from "pg";
import type { HitlRequestPayload } from "../capabilities/hitl-drafts.js";
import type { ToolStatusPayload } from "../runtime/agent-runner.js";
import type { ReplayLookupResult } from "../store/messages.js";
import { listPlanDraftsByIds } from "../store/plan-drafts.js";
import type { MessageRecord, PlanDraftRecord, RunRecord, UiCardSpec } from "../store/types.js";

export type SseErrorCode = "MISSING" | "STALE" | "CONFLICT" | "FORBIDDEN" | "TRANSIENT" | "BUDGET_EXCEEDED";

export interface SseUsagePayload {
  readonly input: number;
  readonly output: number;
  readonly cache_read: number;
  readonly cost: number;
}

export type OutboundSseEvent =
  | { readonly event: "thinking_delta"; readonly data: { readonly message_id: string; readonly delta: string } }
  | { readonly event: "session"; readonly data: { readonly session_id: string; readonly run_id: string; readonly message_id: string } }
  | { readonly event: "text_delta"; readonly data: { readonly message_id: string; readonly delta: string } }
  | { readonly event: "tool_status"; readonly data: ToolStatusPayload }
  | { readonly event: "ui_card"; readonly data: { readonly call_id: string; readonly card: UiCardSpec } }
  | { readonly event: "hitl_request"; readonly data: HitlRequestPayload }
  | {
      readonly event: "hitl_resolved";
      readonly data: { readonly draft_id: string; readonly status: string; readonly revision_id?: string };
    }
  | {
      readonly event: "error";
      readonly data: {
        readonly message_id: string;
        readonly code: SseErrorCode;
        readonly message: string;
        readonly request_id: string;
      };
    }
  | {
      readonly event: "done";
      readonly data: {
        readonly usage: SseUsagePayload;
        readonly message_ids: ReadonlyArray<string>;
      };
    };

export function formatSseFrame(frame: OutboundSseEvent): string | null {
  // Q18: never emit raw internal thinking deltas over SSE to end users.
  if (frame.event === "thinking_delta") return null;
  return `event: ${frame.event}\ndata: ${JSON.stringify(frame.data)}\n\n`;
}

export class SseResponseWriter {
  private closed = false;

  constructor(private readonly res: ServerResponse, retryMs = 3000) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(`retry: ${retryMs}\n\n`);
    res.on("close", () => { this.closed = true; });
  }

  send(frame: OutboundSseEvent): void {
    if (this.closed) return;
    const serialized = formatSseFrame(frame);
    if (serialized !== null) this.res.write(serialized);
  }

  end(): void {
    if (!this.closed) {
      this.res.end();
      this.closed = true;
    }
  }
}

function mergeDraftIntoCard(card: UiCardSpec, draft: PlanDraftRecord | undefined): UiCardSpec {
  if (card.kind !== "hitl_draft" || !card.hitlDraft || !draft) return card;
  return {
    ...card,
    hitlDraft: {
      ...card.hitlDraft,
      status: draft.status,
      revision_id: draft.revision_id,
      resolution_reason: draft.resolution_reason,
      warnings: draft.warnings_json,
      violations: draft.violations_json,
    },
  };
}

export async function hydrateMessagesDraftCards(
  pool: pg.Pool,
  athleteId: string,
  messages: ReadonlyArray<MessageRecord>,
): Promise<ReadonlyArray<MessageRecord>> {
  const draftIds = messages.flatMap((m) =>
    m.ui_cards_json
      .filter((c) => c.kind === "hitl_draft" && c.hitlDraft?.draft_id)
      .map((c) => c.hitlDraft?.draft_id ?? ""),
  ).filter(Boolean);
  if (draftIds.length === 0) return messages;
  const draftMap = await listPlanDraftsByIds(pool, athleteId, draftIds);
  return messages.map((msg) => ({
    ...msg,
    ui_cards_json: msg.ui_cards_json.map((card) => mergeDraftIntoCard(card, card.hitlDraft ? draftMap.get(card.hitlDraft.draft_id) : undefined)),
  }));
}

function emitReplayAssistant(writer: SseResponseWriter, asst: MessageRecord | null): void {
  if (!asst) return;
  if (asst.content_text) writer.send({ event: "text_delta", data: { message_id: asst.id, delta: asst.content_text } });
  for (const card of asst.ui_cards_json) {
    writer.send({ event: "ui_card", data: { call_id: card.card_id, card } });
    if (card.kind === "hitl_draft" && card.hitlDraft && card.hitlDraft.status !== "pending") {
      writer.send({
        event: "hitl_resolved",
        data: {
          draft_id: card.hitlDraft.draft_id,
          status: card.hitlDraft.status,
          ...(card.hitlDraft.revision_id ? { revision_id: card.hitlDraft.revision_id } : {}),
        },
      });
    }
  }
}

function replayUsage(run: RunRecord | null): SseUsagePayload {
  return {
    input: run?.input_tokens ?? 0,
    output: run?.output_tokens ?? 0,
    cache_read: run?.cache_read_tokens ?? 0,
    cost: run?.cost_usd ?? 0,
  };
}

export function streamReplaySse(res: ServerResponse, sseRetryMs: number, replay: ReplayLookupResult, requestId = "replay"): void {
  const writer = new SseResponseWriter(res, sseRetryMs);
  const asst = replay.assistantMessage;
  const run = replay.run;
  writer.send({
    event: "session",
    data: { session_id: replay.userMessage.session_id, run_id: run?.id ?? replay.userMessage.run_id ?? "", message_id: replay.userMessage.id },
  });
  emitReplayAssistant(writer, asst);
  if (run?.status === "failed") {
    writer.send({
      event: "error",
      data: {
        message_id: replay.userMessage.id,
        code: run.error_code === "STALE" ? "STALE" : "TRANSIENT",
        message: run.error_summary ?? "会话执行失败，请重试",
        request_id: requestId,
      },
    });
  }
  writer.send({ event: "done", data: { usage: replayUsage(run), message_ids: [replay.userMessage.id, ...(asst ? [asst.id] : [])] } });
  writer.end();
}
