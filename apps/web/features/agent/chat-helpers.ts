import type {
  AgentChatMessage,
  AgentUiCard,
  DraftRuleIssue,
  PlanDraftStatus,
  ToolStatusChip,
} from "@features/agent/types";

export function upsertToolChip(prev: ReadonlyArray<ToolStatusChip>, chip: ToolStatusChip): ReadonlyArray<ToolStatusChip> {
  const idx = prev.findIndex((item) => item.call_id === chip.call_id);
  return idx < 0 ? [...prev, chip] : prev.map((item, i) => (i === idx ? chip : item));
}

export function toToolChip(data: { call_id: string; label: string; status: string; duration_ms?: number }): ToolStatusChip {
  const status: ToolStatusChip["status"] =
    data.status === "done" || data.status === "error" ? data.status : "running";
  return {
    call_id: data.call_id,
    label: data.label,
    status,
    ...(data.duration_ms !== undefined ? { duration_ms: data.duration_ms } : {}),
  };
}

export function buildHitlFallbackCard(data: {
  readonly call_id: string;
  readonly draft_id: string;
  readonly scope: string;
  readonly diff: Record<string, unknown>;
  readonly expires_at: string;
}): AgentUiCard {
  const summaryLines = Array.isArray(data.diff.summary)
    ? data.diff.summary.filter((x): x is string => typeof x === "string")
    : [];
  const warnings = Array.isArray(data.diff.warnings) ? (data.diff.warnings as DraftRuleIssue[]) : [];
  const notes = Array.isArray(data.diff.notes)
    ? data.diff.notes.filter((x): x is string => typeof x === "string")
    : [];
  const payloadSha256 = typeof data.diff.payload_sha256 === "string" ? data.diff.payload_sha256 : "";
  const rationale = typeof data.diff.rationale === "string" ? data.diff.rationale : "";
  return {
    card_id: data.call_id,
    kind: "hitl_draft",
    title: "课表调整草案（待确认）",
    summary: summaryLines.join("；") || rationale,
    hitlDraft: {
      draft_id: data.draft_id,
      scope: data.scope,
      status: "pending",
      payload_sha256: payloadSha256,
      diff_summary: summaryLines,
      warnings,
      notes,
      expires_at: data.expires_at,
      rationale,
    },
  };
}

export function patchHitlResolvedCards(
  cards: ReadonlyArray<AgentUiCard>,
  draftId: string,
  status: string,
  revisionId?: string,
): AgentUiCard[] {
  const nextStatus: PlanDraftStatus =
    status === "applied" || status === "rejected" || status === "expired" || status === "committing" ? status : "pending";
  return cards.map((card) => {
    if (card.kind !== "hitl_draft" || card.hitlDraft?.draft_id !== draftId) return card;
    return {
      ...card,
      hitlDraft: {
        ...card.hitlDraft,
        status: nextStatus,
        ...(revisionId ? { revision_id: revisionId } : {}),
      },
    };
  });
}

export function appendOptimisticUserMessage(
  liveMessages: ReadonlyArray<AgentChatMessage>,
  detailMessages: ReadonlyArray<AgentChatMessage> | undefined,
  text: string,
  clientMessageId: string,
): ReadonlyArray<AgentChatMessage> {
  const baseHistory = liveMessages.length > 0 ? liveMessages : (detailMessages ?? []);
  const hasUserAlready = baseHistory.some((m) => m.id === clientMessageId || m.client_message_id === clientMessageId);
  if (hasUserAlready) {
    return baseHistory;
  }
  return [
    ...baseHistory,
    { id: clientMessageId, client_message_id: clientMessageId, role: "user", content_text: text, ui_cards_json: [], status: "accepted", created_at: new Date().toISOString() },
  ];
}
