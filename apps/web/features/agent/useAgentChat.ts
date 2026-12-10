"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { apiFetch } from "@shared/lib/api";
import { streamAgentSsePost } from "@shared/lib/sse";
import type {
  AgentChatMessage,
  AgentSessionSummary,
  AgentUiCard,
  ProactiveDeliveryItem,
  ToolStatusChip,
} from "@features/agent/types";
import {
  appendOptimisticUserMessage,
  buildHitlFallbackCard,
  patchHitlResolvedCards,
  toToolChip,
  upsertToolChip,
} from "@features/agent/chat-helpers";

export { appendOptimisticUserMessage };

interface SessionsResponse {
  readonly sessions: ReadonlyArray<AgentSessionSummary>;
}

interface SessionDetailResponse {
  readonly session: AgentSessionSummary;
  readonly messages: ReadonlyArray<AgentChatMessage>;
}

export interface InterruptedAttempt {
  readonly clientMessageId: string;
  readonly text: string;
  readonly sessionId: string | null;
}

export function useAgentChat(enabled: boolean) {
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [liveMessages, setLiveMessages] = useState<ReadonlyArray<AgentChatMessage>>([]);
  const [streamingText, setStreamingText] = useState("");
  const [streamingCards, setStreamingCards] = useState<ReadonlyArray<AgentUiCard>>([]);
  const [toolStatuses, setToolStatuses] = useState<ReadonlyArray<ToolStatusChip>>([]);
  const [streaming, setStreaming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [interruptedAttempt, setInterruptedAttempt] = useState<InterruptedAttempt | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeSessionRef = useRef<string | null>(null);

  const sessionsQuery = useSWR<SessionsResponse>(
    enabled ? "/agent/sessions" : null,
    (key: string) => apiFetch<SessionsResponse>(key),
    { revalidateOnFocus: false },
  );

  const detailQuery = useSWR<SessionDetailResponse>(
    enabled && selectedSessionId ? `/agent/sessions/${selectedSessionId}` : null,
    (key: string) => apiFetch<SessionDetailResponse>(key),
    { revalidateOnFocus: false },
  );
  const proactiveQuery = useSWR<{ items: ProactiveDeliveryItem[] }>(
    enabled ? "/agent/proactive" : null,
    (key: string) => apiFetch<{ items: ProactiveDeliveryItem[] }>(key),
    { revalidateOnFocus: false },
  );

  useEffect(() => {
    activeSessionRef.current = selectedSessionId;
  }, [selectedSessionId]);

  const resetViewState = useCallback((nextSessionId: string | null) => {
    abortRef.current?.abort();
    setSelectedSessionId(nextSessionId);
    setLiveMessages([]);
    setStreamingText("");
    setStreamingCards([]);
    setToolStatuses([]);
    setErrorMessage(null);
    setInterruptedAttempt(null);
  }, []);

  const startNewSession = useCallback(() => { resetViewState(null); }, [resetViewState]);
  const selectSession = useCallback((sessionId: string) => { resetViewState(sessionId); }, [resetViewState]);

  const stopGeneration = useCallback(async () => {
    abortRef.current?.abort();
    setInterruptedAttempt(null);
    const sessionId = activeSessionRef.current;
    if (sessionId) {
      await apiFetch("/agent/chat/steer", {
        method: "POST",
        body: JSON.stringify({ session_id: sessionId, action: "abort" }),
      }).catch(() => undefined);
    }
    setStreaming(false);
  }, []);

  const executeAttempt = useCallback(
    async (text: string, clientMessageId: string, sessionOverride: string | null) => {
      const targetSession = sessionOverride ?? selectedSessionId;
      setLiveMessages((prev) => appendOptimisticUserMessage(prev, detailQuery.data?.messages, text, clientMessageId));
      setStreaming(true);
      setStreamingText("");
      setStreamingCards([]);
      setToolStatuses([]);
      setErrorMessage(null);

      const controller = new AbortController();
      abortRef.current = controller;
      let accText = "";
      let accCards: AgentUiCard[] = [];
      let streamSessionId = targetSession;
      let assistantId: string | null = null;

      try {
        const { receivedDone } = await streamAgentSsePost(
          "/agent/chat",
          { ...(targetSession ? { session_id: targetSession } : {}), client_message_id: clientMessageId, message: text },
          {
            signal: controller.signal,
            onEvent: (frame) => {
              if (frame.event === "session") {
                streamSessionId = frame.data.session_id;
                activeSessionRef.current = streamSessionId;
                setSelectedSessionId(streamSessionId);
              } else if (frame.event === "tool_status") {
                setToolStatuses((prev) => upsertToolChip(prev, toToolChip(frame.data)));
              } else if (frame.event === "ui_card") {
                const card = frame.data.card as unknown as AgentUiCard;
                accCards = [...accCards, card];
                setStreamingCards(accCards);
              } else if (frame.event === "hitl_request") {
                const exists = accCards.some((c) => c.kind === "hitl_draft" && c.hitlDraft?.draft_id === frame.data.draft_id);
                if (!exists) {
                  accCards = [...accCards, buildHitlFallbackCard(frame.data)];
                  setStreamingCards(accCards);
                }
              } else if (frame.event === "hitl_resolved") {
                accCards = patchHitlResolvedCards(accCards, frame.data.draft_id, frame.data.status, frame.data.revision_id);
                setStreamingCards(accCards);
              } else if (frame.event === "text_delta") {
                assistantId = frame.data.message_id;
                accText += frame.data.delta;
                setStreamingText(accText);
              } else if (frame.event === "error") {
                setErrorMessage(frame.data.message);
              } else if (frame.event === "done" && frame.data.message_ids[1]) {
                assistantId = frame.data.message_ids[1];
              }
            },
          },
        );
        if (!receivedDone && !controller.signal.aborted) {
          setInterruptedAttempt({ clientMessageId, text, sessionId: streamSessionId });
          setErrorMessage("流式响应意外中断，可点击“重试发送”恢复本轮消息。");
          return;
        }
        setInterruptedAttempt(null);
        if (accText || accCards.length > 0) {
          setLiveMessages((prev) => [
            ...prev,
            { id: assistantId ?? crypto.randomUUID(), role: "assistant", content_text: accText, ui_cards_json: accCards, status: "committed", created_at: new Date().toISOString() },
          ]);
        }
        setStreamingText("");
        setStreamingCards([]);
        await sessionsQuery.mutate();
        if (streamSessionId) await detailQuery.mutate();
      } catch (err) {
        if (!(err instanceof Error && err.name === "AbortError")) {
          setInterruptedAttempt({ clientMessageId, text, sessionId: streamSessionId });
          setErrorMessage(err instanceof Error ? err.message : "发送消息失败，请稍后重试");
        }
      } finally {
        setStreaming(false);
        abortRef.current = null;
      }
    },
    [detailQuery, selectedSessionId, sessionsQuery],
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || streaming) return;
      await executeAttempt(text, crypto.randomUUID(), selectedSessionId);
    },
    [executeAttempt, selectedSessionId, streaming],
  );

  const retryLastAttempt = useCallback(async () => {
    if (!interruptedAttempt || streaming) return;
    await executeAttempt(interruptedAttempt.text, interruptedAttempt.clientMessageId, interruptedAttempt.sessionId);
  }, [executeAttempt, interruptedAttempt, streaming]);

  const steerMessage = useCallback(async (rawText: string) => {
    const text = rawText.trim();
    const sessionId = activeSessionRef.current;
    if (!text || !sessionId) return;
    await apiFetch("/agent/chat/steer", {
      method: "POST",
      body: JSON.stringify({ session_id: sessionId, action: "steer", message: text }),
    }).catch(() => undefined);
  }, []);

  const messages = streaming || liveMessages.length > 0 ? liveMessages : (detailQuery.data?.messages ?? []);

  return {
    sessions: sessionsQuery.data?.sessions ?? [],
    proactiveItems: proactiveQuery.data?.items ?? [],
    sessionsLoading: sessionsQuery.isLoading,
    selectedSessionId,
    messages,
    streaming,
    streamingText,
    streamingCards,
    toolStatuses,
    errorMessage,
    interruptedAttempt,
    selectSession,
    startNewSession,
    sendMessage,
    retryLastAttempt,
    steerMessage,
    stopGeneration,
  };
}
