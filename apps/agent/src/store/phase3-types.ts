export interface PacingConfigOverride {
  readonly daily_cap?: number | undefined;
  readonly quiet_hours?: readonly [number, number] | undefined;
  readonly min_gap_minutes?: number | undefined;
  readonly enabled_events?: Readonly<Record<string, boolean>> | undefined;
}

export interface ProactiveDeliveryRecord {
  readonly id: string;
  readonly athlete_id: string;
  readonly event_id: string;
  readonly event_type: string;
  readonly status: "delivered" | "suppressed";
  readonly suppression_reason: string | null;
  readonly channel: string;
  readonly session_id: string | null;
  readonly message_id: string | null;
  readonly summary_text: string;
  readonly delivered_at: string | null;
  readonly created_at: string;
}

export type EvalReviewStatus = "pending" | "reviewed" | "archived" | "golden_candidate";

export interface AgentEvalRecord {
  readonly id: string;
  readonly run_id: string;
  readonly athlete_id: string;
  readonly skill_name: string | null;
  readonly overall_score: number;
  readonly numeric_faithful: boolean;
  readonly guardrail_compliant: boolean;
  readonly citation_supported: boolean;
  readonly dimensions_json: Record<string, unknown>;
  readonly review_status: EvalReviewStatus;
  readonly reviewer_note: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}
