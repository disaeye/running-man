"""Domain classification for runner strength tiers, kinetic chains, and metric modes."""

from __future__ import annotations

from dataclasses import dataclass

RunnerTier = str
RunnerChain = str
MetricMode = str

_UNILATERAL_KEYWORDS = (
    "single-leg",
    "single leg",
    "one-leg",
    "one leg",
    "single-arm",
    "single arm",
    "one-arm",
    "one arm",
    "split squat",
    "bulgarian",
    "lunge",
    "step-up",
    "step up",
    "clamshell",
    "side plank",
    "copenhagen",
    "pistol",
)

_DURATION_KEYWORDS = (
    "plank",
    "wall sit",
    "farmer",
    "carry",
    "static hold",
    "isometric",
    "dead hang",
    "bridge hold",
)

_CORE_RUNNING_PATTERNS = (
    "squat",
    "lunge",
    "step-up",
    "step up",
    "deadlift",
    "hip thrust",
    "glute bridge",
    "calf raise",
    "heel raise",
    "tibialis",
    "clamshell",
    "lateral band walk",
    "monster walk",
    "copenhagen",
    "side plank",
    "front plank",
    "plank",
    "dead bug",
    "pallof",
    "farmer",
    "nordic",
    "leg curl",
    "box jump",
    "single leg",
    "single-leg",
)


@dataclass(frozen=True, slots=True)
class ClassifiedExercise:
    runner_tier: RunnerTier
    runner_chain: RunnerChain | None
    metric_mode: MetricMode
    is_unilateral: bool
    movement_pattern: str


def _infer_runner_chain(name_lower: str, body_part: str, target: str) -> RunnerChain | None:
    if target in ("calves", "shins", "ankles", "soleus") or any(
        k in name_lower for k in ("calf", "soleus", "tibialis", "achilles", "heel raise")
    ):
        return "calf_ankle"
    if body_part == "waist" or target in ("abs", "obliques", "core") or any(
        k in name_lower
        for k in ("plank", "pallof", "dead bug", "crunch", "twist", "farmer", "carry")
    ):
        return "hypo_copenhagen" if "copenhagen" in name_lower else "core_anti_rot"
    if target in ("glutes", "abductors", "adductors") or any(
        k in name_lower
        for k in (
            "hip thrust",
            "glute",
            "clamshell",
            "lateral walk",
            "lateral band walk",
            "copenhagen",
            "abduction",
        )
    ):
        return "hip_glute"
    if target == "hamstrings" or any(
        k in name_lower
        for k in ("deadlift", "good morning", "leg curl", "hamstring", "nordic", "swing")
    ):
        return "posterior"
    if target == "quads" or body_part == "upper legs" or any(
        k in name_lower
        for k in ("squat", "lunge", "step-up", "step up", "leg press", "leg extension")
    ):
        return "quad_knee"
    return None


def _infer_metric_mode(text: str, equipment: str) -> MetricMode:
    if any(k in text for k in _DURATION_KEYWORDS) and "walkout" not in text:
        return "duration"
    if equipment in ("barbell", "dumbbell", "kettlebell", "cable", "ez barbell", "trap bar"):
        return "weight_reps"
    if "machine" in equipment or equipment in ("weighted", "sled machine"):
        return "weight_reps"
    if "calf raise" in text or "squat" in text or "deadlift" in text:
        return "weight_reps"
    return "reps_only"


def _infer_movement_pattern(text: str, body_part: str, chain: str | None) -> str:
    if chain == "calf_ankle":
        return "提踵"
    if any(k in text for k in ("carry", "farmer", "walk")) and chain == "core_anti_rot":
        return "携带"
    if any(k in text for k in ("deadlift", "thrust", "bridge", "hinge", "curl", "good morning")):
        return "铰链"
    if any(k in text for k in ("squat", "lunge", "step", "leg press", "extension")):
        return "蹲"
    if any(k in text for k in ("plank", "dead bug", "crunch", "twist", "pallof", "clamshell")):
        return "核心"
    if body_part in ("back", "upper arms") and any(k in text for k in ("row", "pull", "curl")):
        return "拉"
    if body_part in ("chest", "shoulders") or any(k in text for k in ("press", "push", "dip")):
        return "推"
    return "核心" if chain == "core_anti_rot" else "拉"


def classify_exercise(
    name_en: str,
    body_part: str | None,
    target: str | None,
    secondary_muscles: list[str] | tuple[str, ...],
    equipment: str | None,
) -> ClassifiedExercise:
    _ = secondary_muscles
    name_lower = name_en.lower()
    bp = (body_part or "").strip().lower()
    tgt = (target or "").strip().lower()
    eq = (equipment or "").strip().lower()

    is_unilateral = any(k in name_lower for k in _UNILATERAL_KEYWORDS)
    chain = _infer_runner_chain(name_lower, bp, tgt)
    if chain == "hypo_copenhagen":
        chain = "hip_glute"
    metric_mode = _infer_metric_mode(name_lower, eq)
    pattern = _infer_movement_pattern(name_lower, bp, chain)

    if any(k in name_lower for k in _CORE_RUNNING_PATTERNS) and (
        chain is not None or bp in ("upper legs", "lower legs", "waist")
    ):
        tier = "runner_core"
    elif chain is not None or bp in ("upper legs", "lower legs", "waist", "back"):
        tier = "runner_support"
    else:
        tier = "general"

    return ClassifiedExercise(
        runner_tier=tier,
        runner_chain=chain,
        metric_mode=metric_mode,
        is_unilateral=is_unilateral,
        movement_pattern=pattern,
    )
