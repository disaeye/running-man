export type AgentTone = "analytical" | "concise" | "encouraging";
export type MemoryType = "standing_profile" | "experience_note";
export type MemoryCategory =
  | "general"
  | "injury_history"
  | "training_preference"
  | "recovery_pattern"
  | "race_goal";
export type MemoryStatus = "active" | "proposed" | "archived";
export type MemoryAuthor = "user" | "agent";

export interface UserPreferencesRecord {
  readonly athlete_id: string;
  readonly agent_tone: AgentTone;
  readonly extra_constraints: ReadonlyArray<string>;
  readonly version: number;
  readonly updated_by: string;
  readonly updated_at: string;
}

export interface UserMemoryRecord {
  readonly id: string;
  readonly athlete_id: string;
  readonly memory_type: MemoryType;
  readonly category: MemoryCategory;
  readonly content: string;
  readonly status: MemoryStatus;
  readonly author: MemoryAuthor;
  readonly source_session_id: string | null;
  readonly version: number;
  readonly created_at: string;
  readonly updated_at: string;
}
