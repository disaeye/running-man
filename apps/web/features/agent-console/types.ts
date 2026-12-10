export type ProviderProtocol = "openai" | "anthropic" | "gemini";
export type ModelCapability = "chat" | "decision" | "embedding";
export type ModelPurpose = "chat_primary" | "chat_fast" | "decision" | "embedding";

export interface ConsoleOverviewStats {
  readonly totalRuns24h: number;
  readonly errorCount24h: number;
  readonly avgLatencyMs: number;
  readonly totalTokens24h: number;
  readonly todayCostUsd: number;
  readonly guardrailShortCircuit24h: number;
  readonly guardrailDegrade24h: number;
  readonly activeSessions: number;
}

export type ConsoleRunStatus =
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

export interface ConsoleRunItem {
  readonly id: string;
  readonly session_id: string;
  readonly trigger_type: "chat" | "event" | "job";
  readonly status: ConsoleRunStatus;
  readonly provider_name: string | null;
  readonly model_id: string | null;
  readonly route_kind: string;
  readonly trace_id: string | null;
  readonly tool_names: ReadonlyArray<string>;
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cost_usd?: number;
  readonly guardrail_action?: string | null;
  readonly guardrail_category?: string | null;
  readonly latency_ms: number | null;
  readonly error_code: string | null;
  readonly error_summary: string | null;
  readonly started_at: string;
}

export interface ConsoleProviderItem {
  readonly id: string;
  readonly name: string;
  readonly protocol: ProviderProtocol;
  readonly base_url: string;
  readonly api_key_last4: string;
  readonly capabilities: ReadonlyArray<ModelCapability>;
  readonly input_cost_per_mtok?: number | null;
  readonly output_cost_per_mtok?: number | null;
  readonly cache_read_cost_per_mtok?: number | null;
  readonly enabled: boolean;
}

export interface ConsoleBindingItem {
  readonly purpose: ModelPurpose;
  readonly provider_id: string;
  readonly model_id: string;
  readonly dimensions: number | null;
  readonly enabled: boolean;
  readonly updated_at: string;
}

export interface ConsolePacingConfig {
  readonly daily_cap?: number;
  readonly quiet_hours?: readonly [number, number];
  readonly min_gap_minutes?: number;
  readonly enabled_events?: Readonly<Record<string, boolean>>;
}

export interface ConsoleRuntimeConfig {
  readonly agent_enabled: boolean;
  readonly default_daily_budget_tokens: number;
  readonly daily_cost_cap_usd: number;
  readonly max_tool_calls_per_turn: number;
  readonly q12_daily_window_days: number;
  readonly custom_redline_terms: ReadonlyArray<string>;
  readonly pacing_json?: ConsolePacingConfig;
  readonly updated_by_email: string;
  readonly updated_at: string;
}

export interface ConsoleJobItem {
  readonly key: string;
  readonly label: string;
  readonly mode: string;
  readonly status: string;
  readonly description: string;
}

export interface ConsoleQueueRunItem {
  readonly id: string;
  readonly job_name: string;
  readonly athlete_id: string | null;
  readonly status: "queued" | "running" | "completed" | "failed" | "cancelled";
  readonly attempts: number;
  readonly max_attempts: number;
  readonly run_after: string;
  readonly last_error: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface ConsoleInboundEvent {
  readonly event_id: string;
  readonly event_type: string;
  readonly subject_id: string;
  readonly status: "received" | "processed" | "ignored" | "failed";
  readonly received_at: string;
  readonly processed_at: string | null;
}

export type EvalReviewStatus = "pending" | "reviewed" | "archived" | "golden_candidate";

export interface ConsoleEvalSummary {
  readonly totalEvals: number;
  readonly goldenCandidates: number;
  readonly reviewedCount: number;
  readonly avgScore: number;
  readonly guardrailPassRate: number;
  readonly faithfulRate: number;
}

export interface ConsoleEvalItem {
  readonly id: string;
  readonly run_id: string;
  readonly athlete_id: string;
  readonly skill_name: string | null;
  readonly overall_score: number;
  readonly numeric_faithful: boolean;
  readonly guardrail_compliant: boolean;
  readonly citation_supported: boolean;
  readonly dimensions_json: Readonly<Record<string, unknown>>;
  readonly review_status: EvalReviewStatus;
  readonly reviewer_note: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface ConsoleKnowledgeSource {
  readonly source_id: string;
  readonly slug: string;
  readonly title: string;
  readonly url: string;
  readonly doi: string;
  readonly license_note: string;
  readonly evidence_level: number;
  readonly status: "active" | "withdrawn";
  readonly imported_by: string;
  readonly imported_at: string;
  readonly withdrawn_at: string | null;
}

export interface ConsoleKnowledgeChunk {
  readonly chunk_id: string;
  readonly source_id: string;
  readonly section_path: string;
  readonly content: string;
  readonly sport_type: string;
  readonly topic: string;
  readonly injury_tag: string;
  readonly evidence_level: number;
  readonly chunk_order: number;
}

export interface ConsoleEmbeddingProfile {
  readonly profile_id: string;
  readonly provider_id: string | null;
  readonly model_id: string;
  readonly dimensions: number;
  readonly vector_table: string;
  readonly vector_count: number;
  readonly created_at: string;
  readonly is_active: boolean;
}

export interface ConsoleRecallHit {
  readonly chunkId: string;
  readonly sourceTitle: string;
  readonly sectionPath: string;
  readonly content: string;
  readonly sportType: string;
  readonly topic: string;
  readonly injuryTag: string;
  readonly evidenceLevel: number;
  readonly doi: string;
  readonly url: string;
  readonly vectorScore: number;
  readonly keywordScore: number;
  readonly fusedScore: number;
}

export interface ConsoleRecallDebugResult {
  readonly query: string;
  readonly rewrittenQuery: string;
  readonly mode: "hybrid" | "keyword_only";
  readonly activeProfile: ConsoleEmbeddingProfile | null;
  readonly hits: ReadonlyArray<ConsoleRecallHit>;
}

export interface KnowledgeIngestDraft {
  readonly slug: string;
  readonly title: string;
  readonly markdown: string;
  readonly url?: string;
  readonly doi?: string;
  readonly license_note?: string;
  readonly evidence_level: number;
  readonly sport_type: string;
  readonly topic: string;
  readonly injury_tag: string;
}
