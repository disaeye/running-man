export interface AgentAccessState {
  readonly enabled: boolean;
  readonly is_admin: boolean;
}

export interface AgentSessionSummary {
  readonly id: string;
  readonly athlete_id: string;
  readonly title: string;
  readonly status: "active" | "archived";
  readonly created_at: string;
  readonly updated_at: string;
}

export interface UiCardGauge {
  readonly score: number | null;
  readonly level?: "high" | "moderate" | "recovery" | "rest" | null;
  readonly valuePct?: number | null;
  readonly leftLabel?: string;
  readonly centerLabel?: string;
  readonly rightLabel?: string;
}

export interface UiCardChart {
  readonly labels: ReadonlyArray<string>;
  readonly values: ReadonlyArray<number>;
  readonly unit?: string;
}

export interface AgentUiCard {
  readonly card_id: string;
  readonly kind?: string;
  readonly card_type?: string;
  readonly title: string;
  readonly summary: string;
  readonly metrics?: ReadonlyArray<{ readonly label: string; readonly value: string }>;
  readonly gauge?: UiCardGauge;
  readonly chart?: UiCardChart;
  readonly sources?: ReadonlyArray<{
    readonly title: string;
    readonly source: string;
    readonly chunk_id?: string;
    readonly section_path?: string;
    readonly evidence_level?: number;
    readonly doi?: string;
    readonly url?: string;
  }>;
  readonly preferenceProposal?: {
    readonly memory_id?: string;
    readonly summary: string;
    readonly constraint?: string;
  };
  readonly hitlDraft?: HitlDraftCardPayload;
  readonly link?: { readonly label: string; readonly href: string };
}

export interface DraftRuleIssue {
  readonly code: string;
  readonly severity: string;
  readonly message: string;
  readonly event_id?: string | null;
  readonly day?: string | null;
}

export type PlanDraftStatus = "pending" | "committing" | "applied" | "rejected" | "expired";

export interface HitlDraftCardPayload {
  readonly draft_id: string;
  readonly scope: string;
  readonly status: PlanDraftStatus;
  readonly payload_sha256: string;
  readonly diff_summary: ReadonlyArray<string>;
  readonly warnings: ReadonlyArray<DraftRuleIssue>;
  readonly notes?: ReadonlyArray<string>;
  readonly violations?: ReadonlyArray<DraftRuleIssue>;
  readonly expires_at: string;
  readonly rationale: string;
  readonly revision_id?: string | null;
  readonly resolution_reason?: string | null;
}

export interface ToolStatusChip {
  readonly call_id: string;
  readonly label: string;
  readonly status: "running" | "done" | "error";
  readonly duration_ms?: number;
}

export interface AgentChatMessage {
  readonly id: string;
  readonly client_message_id?: string | null;
  readonly role: "user" | "assistant" | "system" | "tool";
  readonly content_text: string;
  readonly ui_cards_json: ReadonlyArray<AgentUiCard>;
  readonly status: "accepted" | "streaming" | "committed" | "failed" | "aborted" | "cancelled";
  readonly created_at: string;
}

export interface ProactiveDeliveryItem {
  readonly id: string;
  readonly event_id: string;
  readonly event_type: string;
  readonly summary_text: string;
  readonly session_id: string | null;
  readonly delivered_at: string | null;
  readonly created_at: string;
}
