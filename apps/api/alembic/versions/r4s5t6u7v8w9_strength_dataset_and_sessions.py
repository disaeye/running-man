"""strength dataset columns and runner core catalog

Revision ID: r4s5t6u7v8w9
Revises: q3r4s5t6u7v8
Create Date: 2026-11-26
"""

from collections.abc import Sequence

from alembic import op

revision: str = "r4s5t6u7v8w9"
down_revision: str | Sequence[str] | None = "q3r4s5t6u7v8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_RUNNER_CORE_EXERCISES: tuple[tuple[str, ...], ...] = (
    (
        "Single-Leg Calf Raise", "单腿提踵", "腿", "lower legs", "calves",
        "ARRAY['calves']", "ARRAY['soleus','tibialis posterior']",
        "自重", "提踵", "runner_core", "calf_ankle", "weight_reps", "true",
        "台阶边缘单脚前脚掌支撑，缓慢下放至跟腱充分伸展后用力提踵。",
    ),
    (
        "Seated Bent-Knee Calf Raise", "坐姿屈膝提踵（比目鱼肌）", "腿", "lower legs", "calves",
        "ARRAY['soleus']", "ARRAY['calves']",
        "器械", "提踵", "runner_core", "calf_ankle", "weight_reps", "false",
        "屈膝90度坐姿固定负重于膝上，专注比目鱼肌离心收缩与慢速控制。",
    ),
    (
        "Single-Leg Romanian Deadlift", "单腿罗马尼亚硬拉", "腿", "upper legs", "hamstrings",
        "ARRAY['hamstrings','glutes']", "ARRAY['core','calves']",
        "哑铃", "铰链", "runner_core", "posterior", "weight_reps", "true",
        "支撑腿微屈保持骨盆水平，髋主导后推折叠躯干至后链紧张后伸髋还原。",
    ),
    (
        "Barbell Hip Thrust", "杠铃臀推", "腿", "upper legs", "glutes",
        "ARRAY['glutes']", "ARRAY['hamstrings','core']",
        "杠铃", "铰链", "runner_core", "hip_glute", "weight_reps", "false",
        "肩胛下缘靠凳边缘，足跟发力推髋至躯干与大腿呈水平，顶峰夹臀不塌腰。",
    ),
    (
        "Single-Leg Glute Bridge", "单腿臀桥", "腿", "upper legs", "glutes",
        "ARRAY['glutes']", "ARRAY['hamstrings','core']",
        "自重", "铰链", "runner_core", "hip_glute", "reps_only", "true",
        "仰卧屈膝抬起一侧下肢，单侧足跟驱动髋部上挺，全程保持双侧髂前上棘齐平。",
    ),
    (
        "Clamshell", "蚌式开合", "腿", "upper legs", "abductors",
        "ARRAY['gluteus medius']", "ARRAY['glutes']",
        "弹力带", "核心", "runner_core", "hip_glute", "reps_only", "true",
        "侧卧屈髋屈膝45度，骨盆中立位外旋上方膝关节以激活臀中肌稳定性。",
    ),
    (
        "Lateral Band Walk", "弹力带侧向行走", "腿", "upper legs", "abductors",
        "ARRAY['gluteus medius']", "ARRAY['glutes','quads']",
        "弹力带", "蹲", "runner_core", "hip_glute", "reps_only", "false",
        "半蹲微屈膝将弹力带置于膝下或踝上，保持张力侧向跨步且膝盖不内扣。",
    ),
    (
        "Step-Up", "负重登阶", "腿", "upper legs", "quads",
        "ARRAY['quads','glutes']", "ARRAY['hamstrings','calves']",
        "哑铃", "蹲", "runner_core", "quad_knee", "weight_reps", "true",
        "一脚全掌踩实跳箱，前侧腿独立伸髋伸膝登起，避免后脚蹬地借力。",
    ),
    (
        "Side Plank", "侧桥支撑", "核心", "waist", "obliques",
        "ARRAY['obliques','gluteus medius']", "ARRAY['transverse abdominis']",
        "自重", "核心", "runner_core", "core_anti_rot", "duration", "true",
        "肘置于肩正下方撑起身体呈直线，稳定骨盆抗侧屈，左右交替计时。",
    ),
    (
        "Copenhagen Plank", "哥本哈根侧桥", "核心", "upper legs", "adductors",
        "ARRAY['adductors','obliques']", "ARRAY['gluteus medius']",
        "自重", "核心", "runner_core", "hip_glute", "duration", "true",
        "上方腿膝内侧或踝放于长凳，收紧内收肌群与核心维持身体平直。",
    ),
    (
        "Dead Bug", "死虫式抗伸展", "核心", "waist", "abs",
        "ARRAY['transverse abdominis']", "ARRAY['abs','hip flexors']",
        "自重", "核心", "runner_core", "core_anti_rot", "reps_only", "false",
        "仰卧腰背轻压地面，对侧手脚缓慢同步下放伸展，全程保持肋骨下沉不拱腰。",
    ),
    (
        "Farmer's Walk", "农夫行走", "全身", "waist", "core",
        "ARRAY['core','traps','forearms']", "ARRAY['gluteus medius']",
        "壶铃", "携带", "runner_core", "core_anti_rot", "duration", "false",
        "双手持重物挺胸沉肩，控制骨盆不左右摆动平稳直线行走。",
    ),
)

_UPGRADE_DDL = """
CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE exercise_library
    ADD COLUMN IF NOT EXISTS external_id TEXT,
    ADD COLUMN IF NOT EXISTS body_part TEXT,
    ADD COLUMN IF NOT EXISTS target_muscle TEXT,
    ADD COLUMN IF NOT EXISTS instruction_steps TEXT[],
    ADD COLUMN IF NOT EXISTS runner_tier TEXT NOT NULL DEFAULT 'general',
    ADD COLUMN IF NOT EXISTS runner_chain TEXT,
    ADD COLUMN IF NOT EXISTS metric_mode TEXT NOT NULL DEFAULT 'weight_reps',
    ADD COLUMN IF NOT EXISTS is_unilateral BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS thumb_path TEXT,
    ADD COLUMN IF NOT EXISTS gif_path TEXT,
    ADD COLUMN IF NOT EXISTS media_attribution TEXT,
    ADD COLUMN IF NOT EXISTS dataset_source TEXT NOT NULL DEFAULT 'builtin';

ALTER TABLE exercise_library
    ADD CONSTRAINT ck_exercise_library_runner_tier
        CHECK (runner_tier IN ('runner_core', 'runner_support', 'general'));
ALTER TABLE exercise_library
    ADD CONSTRAINT ck_exercise_library_runner_chain
        CHECK (runner_chain IS NULL OR runner_chain IN (
            'hip_glute', 'posterior', 'quad_knee', 'calf_ankle', 'core_anti_rot'
        ));
ALTER TABLE exercise_library
    ADD CONSTRAINT ck_exercise_library_metric_mode
        CHECK (metric_mode IN ('weight_reps', 'reps_only', 'duration', 'distance_carry'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_exercise_library_external_id
    ON exercise_library (external_id) WHERE external_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_exercise_library_name_cn_trgm
    ON exercise_library USING gin (name_cn gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_exercise_library_name_en_trgm
    ON exercise_library USING gin (name_en gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_exercise_library_catalog_filter
    ON exercise_library (runner_tier, category, equipment, id);

ALTER TABLE workout_sets
    ADD COLUMN IF NOT EXISTS duration_s INTEGER,
    ADD COLUMN IF NOT EXISTS is_per_side BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE workout_sets
    ADD CONSTRAINT ck_workout_sets_duration_s
        CHECK (duration_s IS NULL OR duration_s > 0);
"""

_BACKFILL_BUILTIN_SQL = """
UPDATE exercise_library SET runner_tier = 'runner_core', runner_chain = 'quad_knee'
WHERE name_en IN ('Squat', 'Front Squat', 'Leg Press');

UPDATE exercise_library SET runner_tier = 'runner_core', runner_chain = 'posterior'
WHERE name_en IN ('Romanian Deadlift', 'Deadlift', 'Leg Curl');

UPDATE exercise_library
SET runner_tier = 'runner_core', runner_chain = 'hip_glute', is_unilateral = true
WHERE name_en = 'Bulgarian Split Squat';

UPDATE exercise_library
SET runner_tier = 'runner_core', runner_chain = 'core_anti_rot', metric_mode = 'duration'
WHERE name_en = 'Plank';

UPDATE exercise_library
SET runner_tier = 'runner_support', runner_chain = 'core_anti_rot', metric_mode = 'reps_only'
WHERE name_en IN ('Crunch', 'Russian Twist');

UPDATE exercise_library
SET runner_tier = 'runner_support'
WHERE name_en IN (
    'Pull-up', 'Barbell Row', 'Overhead Press',
    'Dumbbell Shoulder Press', 'Seated Cable Row', 'Lat Pulldown'
);

UPDATE exercise_library
SET runner_tier = 'general'
WHERE name_en IN ('Bench Press', 'Dumbbell Bench Press', 'Dumbbell Curl', 'Tricep Dip');
"""

_DOWNGRADE_SQL = """
DELETE FROM exercise_library
WHERE dataset_source = 'builtin_runner'
  AND NOT EXISTS (
      SELECT 1 FROM workout_exercises we WHERE we.exercise_id = exercise_library.id
  );

ALTER TABLE workout_sets DROP CONSTRAINT IF EXISTS ck_workout_sets_duration_s;
ALTER TABLE workout_sets
    DROP COLUMN IF EXISTS is_per_side,
    DROP COLUMN IF EXISTS duration_s;

DROP INDEX IF EXISTS idx_exercise_library_catalog_filter;
DROP INDEX IF EXISTS idx_exercise_library_name_en_trgm;
DROP INDEX IF EXISTS idx_exercise_library_name_cn_trgm;
DROP INDEX IF EXISTS uq_exercise_library_external_id;

ALTER TABLE exercise_library DROP CONSTRAINT IF EXISTS ck_exercise_library_metric_mode;
ALTER TABLE exercise_library DROP CONSTRAINT IF EXISTS ck_exercise_library_runner_chain;
ALTER TABLE exercise_library DROP CONSTRAINT IF EXISTS ck_exercise_library_runner_tier;
ALTER TABLE exercise_library
    DROP COLUMN IF EXISTS dataset_source,
    DROP COLUMN IF EXISTS media_attribution,
    DROP COLUMN IF EXISTS gif_path,
    DROP COLUMN IF EXISTS thumb_path,
    DROP COLUMN IF EXISTS is_unilateral,
    DROP COLUMN IF EXISTS metric_mode,
    DROP COLUMN IF EXISTS runner_chain,
    DROP COLUMN IF EXISTS runner_tier,
    DROP COLUMN IF EXISTS instruction_steps,
    DROP COLUMN IF EXISTS target_muscle,
    DROP COLUMN IF EXISTS body_part,
    DROP COLUMN IF EXISTS external_id;
"""


def _seed_runner_core_exercises() -> None:
    for row in _RUNNER_CORE_EXERCISES:
        (
            name_en,
            name_cn,
            category,
            body_part,
            target_muscle,
            primary_sql,
            secondary_sql,
            equipment,
            pattern,
            tier,
            chain,
            mode,
            unilateral,
            instructions,
        ) = row
        escaped_en = name_en.replace("'", "''")
        op.execute(f"""
            INSERT INTO exercise_library (
                name_en, name_cn, category, body_part, target_muscle,
                primary_muscles, secondary_muscles, equipment, movement_pattern,
                runner_tier, runner_chain, metric_mode, is_unilateral,
                instructions, dataset_source
            ) VALUES (
                '{escaped_en}', '{name_cn}', '{category}', '{body_part}', '{target_muscle}',
                {primary_sql}, {secondary_sql}, '{equipment}', '{pattern}',
                '{tier}', '{chain}', '{mode}', {unilateral},
                '{instructions}', 'builtin_runner'
            )
            ON CONFLICT (name_en) DO UPDATE SET
                runner_tier = EXCLUDED.runner_tier,
                runner_chain = EXCLUDED.runner_chain,
                metric_mode = EXCLUDED.metric_mode,
                is_unilateral = EXCLUDED.is_unilateral,
                body_part = COALESCE(exercise_library.body_part, EXCLUDED.body_part),
                target_muscle = COALESCE(exercise_library.target_muscle, EXCLUDED.target_muscle),
                instructions = COALESCE(exercise_library.instructions, EXCLUDED.instructions);
        """)


def upgrade() -> None:
    op.execute(_UPGRADE_DDL)
    op.execute(_BACKFILL_BUILTIN_SQL)
    _seed_runner_core_exercises()


def downgrade() -> None:
    op.execute(_DOWNGRADE_SQL)
