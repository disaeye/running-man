import { describe, expect, it } from "vitest";
import { appendOptimisticUserMessage } from "@features/agent/useAgentChat";
import type { AgentChatMessage } from "@features/agent/types";

describe("appendOptimisticUserMessage", () => {
  it("preserves liveMessages and does not duplicate user message on retry even when stale detailQuery data exists", () => {
    const staleDetail: AgentChatMessage[] = [
      { id: "prev-1", role: "user", content_text: "earlier", ui_cards_json: [], status: "committed", created_at: "2026-12-01T00:00:00Z" },
      { id: "prev-2", role: "assistant", content_text: "reply", ui_cards_json: [], status: "committed", created_at: "2026-12-01T00:00:05Z" },
    ];
    const msgId = "11111111-1111-4111-8111-111111111111";

    const firstAttempt = appendOptimisticUserMessage([], staleDetail, "新提问", msgId);
    expect(firstAttempt).toHaveLength(3);
    expect(firstAttempt.filter((m) => m.content_text === "新提问")).toHaveLength(1);

    // Retry with same client_message_id while detailQuery still holds old messages.
    const retryAttempt = appendOptimisticUserMessage(firstAttempt, staleDetail, "新提问", msgId);
    expect(retryAttempt).toHaveLength(3);
    expect(retryAttempt.filter((m) => m.content_text === "新提问")).toHaveLength(1);
  });

  it("also deduplicates when server detailQuery already contains matching client_message_id", () => {
    const msgId = "22222222-2222-4222-8222-222222222222";
    const syncedDetail: AgentChatMessage[] = [
      { id: "server-uuid", client_message_id: msgId, role: "user", content_text: "q", ui_cards_json: [], status: "failed", created_at: "2026-12-01T00:00:00Z" },
    ];
    const next = appendOptimisticUserMessage([], syncedDetail, "q", msgId);
    expect(next).toHaveLength(1);
  });
});
