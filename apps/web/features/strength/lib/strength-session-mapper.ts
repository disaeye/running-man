import type {
  CatalogExerciseItem,
  DraftStrengthExercise,
  DraftStrengthSet,
  StrengthSessionDetailDTO,
  StrengthTemplateDTO,
} from "../types";

let uidSeq = 1;
export const nextStrengthUid = (prefix: string) => `${prefix}-${uidSeq++}`;

export function defaultStrengthSet(metricMode: string, isPerSide: boolean): DraftStrengthSet {
  return {
    localId: nextStrengthUid("set"),
    weight_kg: metricMode === "weight_reps" ? "20" : "0",
    reps: metricMode === "duration" ? "1" : "10",
    duration_s: metricMode === "duration" ? "35" : "",
    is_per_side: isPerSide,
    rpe: "7",
    completed: true,
  };
}

export function catalogToDraftExercise(
  item: Pick<
    CatalogExerciseItem,
    "id" | "name_cn" | "name_en" | "equipment" | "runner_chain" | "metric_mode" | "is_unilateral"
  >,
): DraftStrengthExercise {
  return {
    localId: nextStrengthUid("ex"),
    exercise_id: item.id,
    name_cn: item.name_cn,
    name_en: item.name_en,
    equipment: item.equipment,
    runner_chain: item.runner_chain,
    metric_mode: item.metric_mode,
    is_unilateral: item.is_unilateral,
    notes: "",
    sets: [
      defaultStrengthSet(item.metric_mode, item.is_unilateral),
      defaultStrengthSet(item.metric_mode, item.is_unilateral),
      defaultStrengthSet(item.metric_mode, item.is_unilateral),
    ],
  };
}

export function templateToDrafts(tpl: StrengthTemplateDTO): DraftStrengthExercise[] {
  return tpl.exercises.map((ex) => ({
    localId: nextStrengthUid("ex"),
    exercise_id: ex.exercise_id,
    name_cn: ex.name_cn,
    name_en: ex.name_en,
    equipment: ex.equipment,
    runner_chain: ex.runner_chain,
    metric_mode: ex.metric_mode,
    is_unilateral: ex.is_unilateral,
    notes: "",
    sets: Array.from({ length: ex.default_sets }, () => ({
      localId: nextStrengthUid("set"),
      weight_kg: String(ex.default_weight_kg ?? 0),
      reps: String(ex.default_reps),
      duration_s: ex.default_duration_s != null ? String(ex.default_duration_s) : "",
      is_per_side: ex.is_per_side,
      rpe: String(ex.default_rpe),
      completed: true,
    })),
  }));
}

export function sessionDetailToDrafts(detail: StrengthSessionDetailDTO): DraftStrengthExercise[] {
  return detail.exercises.map((ex) => ({
    localId: nextStrengthUid("ex"),
    exercise_id: ex.exercise_id,
    name_cn: ex.name_cn,
    name_en: ex.name_en,
    equipment: ex.equipment,
    runner_chain: ex.runner_chain,
    metric_mode: ex.metric_mode,
    is_unilateral: ex.is_unilateral,
    notes: ex.notes ?? "",
    sets: ex.sets.map((s) => ({
      localId: nextStrengthUid("set"),
      weight_kg: s.weight_kg != null ? String(s.weight_kg) : "0",
      reps: String(s.reps),
      duration_s: s.duration_s != null ? String(s.duration_s) : "",
      is_per_side: s.is_per_side,
      rpe: s.rpe != null ? String(s.rpe) : "7",
      completed: s.completed,
    })),
  }));
}

export function buildSaveSessionPayload(
  day: string,
  title: string,
  durationS: number,
  rpe: number,
  drafts: readonly DraftStrengthExercise[],
) {
  return {
    date: day,
    name: title.trim() || "跑者力量训练",
    duration_s: durationS,
    rpe,
    exercises: drafts.map((ex, idx) => ({
      exercise_id: ex.exercise_id,
      order_index: idx,
      notes: ex.notes.trim() || null,
      sets: ex.sets.map((s) => ({
        weight_kg: Number(s.weight_kg) || 0,
        reps: ex.metric_mode === "duration" ? 1 : Math.max(1, Number(s.reps) || 1),
        duration_s: ex.metric_mode === "duration" ? Math.max(5, Number(s.duration_s) || 30) : null,
        is_per_side: s.is_per_side,
        completed: s.completed,
      })),
    })),
  };
}
