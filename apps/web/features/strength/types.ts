export interface CatalogExerciseItem {
  readonly id: number;
  readonly name_cn: string;
  readonly name_en: string;
  readonly category: string;
  readonly primary_muscles: readonly string[];
  readonly equipment: string | null;
  readonly target_muscle: string | null;
  readonly runner_tier: string;
  readonly runner_chain: string | null;
  readonly metric_mode: string;
  readonly is_unilateral: boolean;
  readonly has_media: boolean;
}

export interface ExerciseCatalogPage {
  readonly items: readonly CatalogExerciseItem[];
  readonly total_matching: number;
  readonly runner_count: number;
  readonly all_count: number;
  readonly offset: number;
  readonly limit: number;
}

export interface ExerciseDetailDTO {
  readonly id: number;
  readonly external_id: string | null;
  readonly name_cn: string;
  readonly name_en: string;
  readonly category: string;
  readonly body_part: string | null;
  readonly target_muscle: string | null;
  readonly primary_muscles: readonly string[];
  readonly secondary_muscles: readonly string[] | null;
  readonly equipment: string | null;
  readonly movement_pattern: string | null;
  readonly instructions: string | null;
  readonly instruction_steps: readonly string[] | null;
  readonly runner_tier: string;
  readonly runner_chain: string | null;
  readonly metric_mode: string;
  readonly is_unilateral: boolean;
  readonly thumb_url: string | null;
  readonly gif_url: string | null;
  readonly media_attribution: string | null;
}

export interface PresetTemplateExerciseDTO {
  readonly exercise_id: number;
  readonly name_cn: string;
  readonly name_en: string;
  readonly equipment: string | null;
  readonly runner_chain: string | null;
  readonly metric_mode: string;
  readonly is_unilateral: boolean;
  readonly default_sets: number;
  readonly default_reps: number;
  readonly default_duration_s: number | null;
  readonly default_weight_kg: number | null;
  readonly default_rpe: number;
  readonly is_per_side: boolean;
}

export interface StrengthTemplateDTO {
  readonly template_key: string;
  readonly title: string;
  readonly subtitle: string;
  readonly focus_chains: readonly string[];
  readonly estimated_minutes: number;
  readonly exercises: readonly PresetTemplateExerciseDTO[];
}

export interface DraftStrengthSet {
  readonly localId: string;
  readonly weight_kg: string;
  readonly reps: string;
  readonly duration_s: string;
  readonly is_per_side: boolean;
  readonly rpe: string;
  readonly completed: boolean;
}

export interface DraftStrengthExercise {
  readonly localId: string;
  readonly exercise_id: number;
  readonly name_cn: string;
  readonly name_en: string;
  readonly equipment: string | null;
  readonly runner_chain: string | null;
  readonly metric_mode: string;
  readonly is_unilateral: boolean;
  readonly notes: string;
  readonly sets: readonly DraftStrengthSet[];
}

export interface StrengthSessionDetailDTO {
  readonly activity_id: string;
  readonly start_time: string;
  readonly sport: string;
  readonly source: string;
  readonly name: string | null;
  readonly duration_s: number | null;
  readonly avg_hr: number | null;
  readonly rpe: number | null;
  readonly source_training_load: number | null;
  readonly notes: string | null;
  readonly exercises: readonly {
    readonly id: number;
    readonly exercise_id: number;
    readonly order_index: number;
    readonly notes: string | null;
    readonly name_cn: string;
    readonly name_en: string;
    readonly category: string;
    readonly equipment: string | null;
    readonly runner_tier: string;
    readonly runner_chain: string | null;
    readonly metric_mode: string;
    readonly is_unilateral: boolean;
    readonly sets: readonly {
      readonly id: number;
      readonly set_number: number;
      readonly weight_kg: number | null;
      readonly reps: number;
      readonly duration_s: number | null;
      readonly is_per_side: boolean;
      readonly rpe: number | null;
      readonly completed: boolean;
      readonly estimated_1rm_kg: number | null;
    }[];
  }[];
}

export const RUNNER_CHAIN_LABEL: Readonly<Record<string, string>> = {
  hip_glute: "臀髋稳定",
  posterior: "后链腘绳",
  quad_knee: "股四头抗冲",
  calf_ankle: "小腿跟腱",
  core_anti_rot: "核心抗旋",
};
