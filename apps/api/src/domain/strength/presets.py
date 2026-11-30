"""Built-in runner strength preset templates resolved against exercise_library."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class PresetExerciseSpec:
    name_en: str
    default_sets: int
    default_reps: int
    default_duration_s: int | None
    default_weight_kg: float | None
    default_rpe: float
    is_per_side: bool


@dataclass(frozen=True, slots=True)
class PresetTemplateSpec:
    template_key: str
    title: str
    subtitle: str
    focus_chains: tuple[str, ...]
    estimated_minutes: int
    exercises: tuple[PresetExerciseSpec, ...]


RUNNER_PRESET_TEMPLATES: tuple[PresetTemplateSpec, ...] = (
    PresetTemplateSpec(
        template_key="runner_injury_prevention",
        title="跑者防伤核心 20min",
        subtitle="臀中肌稳定 + 核心抗旋，适合轻松跑后",
        focus_chains=("hip_glute", "core_anti_rot", "calf_ankle"),
        estimated_minutes=20,
        exercises=(
            PresetExerciseSpec("Clamshell", 3, 15, None, 0.0, 7.0, True),
            PresetExerciseSpec("Single-Leg Glute Bridge", 3, 12, None, 0.0, 7.5, True),
            PresetExerciseSpec("Dead Bug", 3, 12, None, 0.0, 7.0, False),
            PresetExerciseSpec("Side Plank", 3, 1, 35, 0.0, 7.5, True),
            PresetExerciseSpec("Single-Leg Calf Raise", 3, 15, None, 0.0, 7.5, True),
        ),
    ),
    PresetTemplateSpec(
        template_key="runner_max_strength",
        title="最大力量与跑步经济性",
        subtitle="下肢大肌群高张力输出，提升步幅与刚度",
        focus_chains=("quad_knee", "posterior", "hip_glute"),
        estimated_minutes=45,
        exercises=(
            PresetExerciseSpec("Squat", 4, 5, None, 60.0, 8.0, False),
            PresetExerciseSpec("Romanian Deadlift", 3, 6, None, 50.0, 8.0, False),
            PresetExerciseSpec("Bulgarian Split Squat", 3, 8, None, 16.0, 8.0, True),
            PresetExerciseSpec("Farmer's Walk", 3, 1, 40, 24.0, 7.5, False),
        ),
    ),
    PresetTemplateSpec(
        template_key="runner_calf_achilles",
        title="小腿跟腱与足踝强化",
        subtitle="离心控制与比目鱼肌耐力，预防胫痛与跟腱炎",
        focus_chains=("calf_ankle", "quad_knee"),
        estimated_minutes=25,
        exercises=(
            PresetExerciseSpec("Single-Leg Calf Raise", 4, 12, None, 8.0, 8.0, True),
            PresetExerciseSpec("Seated Bent-Knee Calf Raise", 3, 15, None, 30.0, 8.0, False),
            PresetExerciseSpec("Step-Up", 3, 10, None, 12.0, 7.5, True),
        ),
    ),
    PresetTemplateSpec(
        template_key="runner_hip_stability",
        title="单腿与骨盆稳定",
        subtitle="改善落地骨盆下沉与膝盖内扣",
        focus_chains=("hip_glute", "posterior"),
        estimated_minutes=30,
        exercises=(
            PresetExerciseSpec("Barbell Hip Thrust", 3, 8, None, 60.0, 8.0, False),
            PresetExerciseSpec("Single-Leg Romanian Deadlift", 3, 8, None, 16.0, 7.5, True),
            PresetExerciseSpec("Lateral Band Walk", 3, 16, None, 0.0, 7.0, False),
            PresetExerciseSpec("Copenhagen Plank", 3, 1, 25, 0.0, 8.0, True),
        ),
    ),
)
