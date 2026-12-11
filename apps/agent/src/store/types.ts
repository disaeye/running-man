import type { PacingConfigOverride } from "./phase3-types.js";
export type {
  AgentEvalRecord,
  EvalReviewStatus,
  PacingConfigOverride,
  ProactiveDeliveryRecord,
} from "./phase3-types.js";

export type ProviderProtocol = "openai" | "anthropic" | "gemini";
export type ModelCapability = "chat" | "decision" | "embedding";
export type ModelPurpose = "chat_primary" | "chat_fast" | "decision" | "embedding";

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

export interface UiCardSourceItem {
  readonly title: string;
  readonly source: string;
  readonly chunk_id?: string;
  readonly section_path?: string;
  readonly evidence_level?: number;
  readonly doi?: string;
  readonly url?: string;
}

export type PlanDraftScope = "daily_adjust" | "weekly_replan" | "macro_cycle";
export type PlanDraftStatus = "pending" | "committing" | "applied" | "rejected" | "expired";

export interface DraftRuleIssue {
  readonly code: string;
  readonly message: string;
  readonly date: string | null;
  readonly event_id: string | null;
  readonly severity: "error" | "warning";
}

export interface HitlDraftCardPayload {
  readonly draft_id: string;
  readonly scope: PlanDraftScope;
  readonly status: PlanDraftStatus;
  readonly payload_sha256: string;
  readonly diff_summary: ReadonlyArray<string>;
  readonly warnings: ReadonlyArray<DraftRuleIssue>;
  readonly notes: ReadonlyArray<string>;
  readonly expires_at: string;
  readonly rationale?: string;
  readonly revision_id?: string | null;
  readonly resolution_reason?: string | null;
  readonly violations?: ReadonlyArray<DraftRuleIssue>;
}

export interface PlanDraftRecord {
  readonly id: string;
  readonly athlete_id: string;
  readonly session_id: string | null;
  readonly goal_id: string;
  readonly scope: PlanDraftScope;
  readonly status: PlanDraftStatus;
  readonly payload_bytes: string;
  readonly payload_sha256: string;
  readonly diff_summary: ReadonlyArray<string>;
  readonly warnings_json: ReadonlyArray<DraftRuleIssue>;
  readonly notes_json: ReadonlyArray<string>;
  readonly affected_event_ids: ReadonlyArray<string>;
  readonly rationale: string;
  readonly resolution_id: string | null;
  readonly commit_deadline: string | null;
  readonly revision_id: string | null;
  readonly resolution_reason: string | null;
  readonly violations_json: ReadonlyArray<DraftRuleIssue>;
  readonly expires_at: string;
  readonly resolved_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface UiCardSpec {
  readonly card_id: string;
  readonly kind: string;
  readonly title: string;
  readonly summary: string;
  readonly metrics?: ReadonlyArray<{ readonly label: string; readonly value: string }>;
  readonly gauge?: UiCardGauge;
  readonly chart?: UiCardChart;
  readonly sources?: ReadonlyArray<UiCardSourceItem>;
  readonly hitlDraft?: HitlDraftCardPayload;
  readonly link?: { readonly label: string; readonly href: string };
}

export interface SessionRecord {
  readonly id: string;
  readonly athlete_id: string;
  readonly title: string;
  readonly status: "active" | "archived";
  readonly active_run_id: string | null;
  readonly lock_owner: string | null;
  readonly lock_epoch: number;
  readonly lock_expires_at: string | null;
  readonly context_summary: string | null;
  readonly last_compacted_msg_id?: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export type MessageStatus = "accepted" | "streaming" | "committed" | "failed" | "aborted" | "cancelled";

export interface MessageRecord {
  readonly id: string;
  readonly session_id: string;
  readonly athlete_id: string;
  readonly role: "user" | "assistant" | "system" | "tool";
  readonly client_message_id: string | null;
  readonly request_digest: string | null;
  readonly run_id: string | null;
  readonly content_text: string;
  readonly ui_cards_json: ReadonlyArray<UiCardSpec>;
  readonly status: MessageStatus;
  readonly created_at: string;
}

export type RunStatus =
  | "queued"
  | "accepted"
  | "running"
  | "awaiting_input"
  | "produced"
  | "blocked"
  | "completed"
  | "failed"
  | "aborted"
  | "cancelled"
  | "short_circuited";

export interface RunRecord {
  readonly id: string;
  readonly session_id: string;
  readonly athlete_id: string;
  readonly trigger_type: "chat" | "event" | "job";
  readonly client_message_id: string | null;
  readonly status: RunStatus;
  readonly provider_name: string | null;
  readonly model_id: string | null;
  readonly route_kind: string;
  readonly trace_id: string | null;
  readonly tool_names: ReadonlyArray<string>;
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cache_read_tokens?: number;
  readonly cost_usd?: number;
  readonly tool_calls_count: number;
  readonly latency_ms: number | null;
  readonly skill_name?: string | null;
  readonly guardrail_action?: string | null;
  readonly guardrail_category?: string | null;
  readonly error_code: string | null;
  readonly error_summary: string | null;
  readonly started_at: string;
  readonly finished_at: string | null;
}

export interface InboundEventRecord {
  readonly event_id: string;
  readonly event_type: string;
  readonly subject_id: string;
  readonly payload_json: Record<string, unknown>;
  readonly status: "received" | "processed" | "ignored" | "failed";
  readonly received_at: string;
  readonly processed_at: string | null;
  readonly error_summary: string | null;
}

export interface ProviderModelEntry {
  readonly model_id: string;
  readonly display_name: string;
  readonly canonical_model_id: string;
  readonly source: "manual" | "models.dev";
  readonly context_length?: number | null | undefined;
  readonly max_output_tokens?: number | null | undefined;
  readonly input_modalities?: ReadonlyArray<string> | undefined;
  readonly output_modalities?: ReadonlyArray<string> | undefined;
  readonly reasoning?: boolean | null | undefined;
  readonly tool_call?: boolean | null | undefined;
  readonly input_cost_per_mtok?: number | null | undefined;
  readonly output_cost_per_mtok?: number | null | undefined;
  readonly cache_read_cost_per_mtok?: number | null | undefined;
  readonly capabilities: ReadonlyArray<ModelCapability>;
}

export interface PublicProviderSummary {
  readonly id: string;
  readonly name: string;
  readonly protocol: ProviderProtocol;
  readonly base_url: string;
  readonly api_key_last4: string;
  readonly capabilities: ReadonlyArray<ModelCapability>;
  readonly models: ReadonlyArray<ProviderModelEntry>;
  readonly input_cost_per_mtok?: number | null;
  readonly output_cost_per_mtok?: number | null;
  readonly cache_read_cost_per_mtok?: number | null;
  readonly enabled: boolean;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface ResolvedModelBinding {
  readonly purpose: ModelPurpose;
  readonly provider_id: string;
  readonly provider_name: string;
  readonly protocol: ProviderProtocol;
  readonly base_url: string;
  readonly api_key: string;
  readonly model_id: string;
  readonly dimensions: number | null;
  readonly input_cost_per_mtok?: number | null;
  readonly output_cost_per_mtok?: number | null;
  readonly cache_read_cost_per_mtok?: number | null;
  readonly enabled: boolean;
}

export interface ModelBindingRecord {
  readonly purpose: ModelPurpose;
  readonly provider_id: string;
  readonly model_id: string;
  readonly dimensions: number | null;
  readonly enabled: boolean;
  readonly updated_at: string;
}

export interface SkillBudgetOverride {
  readonly maxTurns?: number | undefined;
  readonly maxToolCalls?: number | undefined;
  readonly maxSeconds?: number | undefined;
  readonly maxCostUsd?: number | undefined;
}

export interface RuntimeConfigRecord {
  readonly agent_enabled: boolean;
  readonly default_daily_budget_tokens: number;
  readonly daily_cost_cap_usd: number;
  readonly max_tool_calls_per_turn: number;
  readonly q12_daily_window_days: number;
  readonly custom_redline_terms: ReadonlyArray<string>;
  readonly budgets_json: Readonly<Record<string, SkillBudgetOverride>>;
  readonly pacing_json?: PacingConfigOverride;
  readonly updated_by_email: string;
  readonly updated_at: string;
}

export class StoreConflictError extends Error {
  readonly statusCode = 409;
  readonly code = "conflict";
}

export class SessionLockError extends Error {
  readonly statusCode = 409;
  readonly code = "session_locked";
}

export class AccountDeletedError extends Error {
  readonly statusCode = 410;
  readonly code = "account_deleted";
}

export class StoreValidationError extends Error {
  readonly statusCode = 400;
  readonly code = "validation_error";
}

export class StoreNotFoundError extends Error {
  readonly statusCode = 404;
  readonly code = "not_found";
}
