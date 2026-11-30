"""计算任务与阈值历史：活动补算队列和按日期版本的运动员阈值。"""

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Column,
    Date,
    Double,
    ForeignKey,
    Index,
    Integer,
    PrimaryKeyConstraint,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import TIMESTAMP, UUID

from infrastructure.db import Base


class ActivityRecomputeJob(Base):
    __tablename__ = "activity_recompute_jobs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'running', 'failed', 'succeeded')",
            name="ck_activity_recompute_jobs_status",
        ),
        CheckConstraint("attempts >= 0", name="ck_activity_recompute_jobs_attempts"),
    )

    athlete_id = Column(UUID(as_uuid=True), ForeignKey("athletes.id"), primary_key=True)
    status = Column(Text, nullable=False, server_default="pending")
    trigger = Column(Text, nullable=False)
    requested_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))
    available_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))
    generation = Column(Integer, nullable=False, server_default=text("1"))
    claimed_generation = Column(Integer, nullable=True)
    claimed_token = Column(UUID(as_uuid=True), nullable=True)
    attempts = Column(Integer, nullable=False, server_default=text("0"))
    claimed_at = Column(TIMESTAMP(timezone=True), nullable=True)
    finished_at = Column(TIMESTAMP(timezone=True), nullable=True)
    last_error = Column(Text, nullable=True)


class DerivedDirtyRange(Base):
    """Which derived numbers a raw change invalidated.

    Written inside the change's own transaction, so a committed change always
    leaves the note behind and a rolled-back change never does.
    """

    __tablename__ = "derived_dirty_ranges"
    __table_args__ = (
        CheckConstraint(
            "scope IN ('activity_load', 'physiology', 'classification', "
            "'goal_progress', 'plan_adjustment')",
            name="ck_derived_dirty_scope",
        ),
        CheckConstraint(
            "day_from IS NULL OR day_to IS NULL OR day_from <= day_to",
            name="ck_derived_dirty_range",
        ),
        Index("idx_derived_dirty_athlete", "athlete_id", "scope"),
        Index(
            "uq_derived_dirty_range", "athlete_id", "scope", "day_from", "day_to",
            unique=True, postgresql_where=text("day_from IS NOT NULL AND day_to IS NOT NULL"),
        ),
        Index(
            "uq_derived_dirty_unbounded", "athlete_id", "scope",
            unique=True, postgresql_where=text("day_from IS NULL OR day_to IS NULL"),
        ),
    )

    dirty_id = Column(BigInteger, primary_key=True, autoincrement=True)
    athlete_id = Column(
        UUID(as_uuid=True), ForeignKey("athletes.id", ondelete="CASCADE"), nullable=False
    )
    scope = Column(Text, nullable=False)
    day_from = Column(Date, nullable=True)
    day_to = Column(Date, nullable=True)
    created_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))


class AthleteThreshold(Base):
    """Time-versioned athlete thresholds (see domain.thresholds.resolver).

    Replaces the former ``ftp_history`` table, which carried ``lthr`` despite
    being named for a cycling metric, and left ``threshold_pace`` — the primary
    running threshold — with no history at all.
    """

    __tablename__ = "athlete_thresholds"
    __table_args__ = (PrimaryKeyConstraint("athlete_id", "effective_from"),)

    athlete_id = Column(UUID(as_uuid=True), ForeignKey("athletes.id"), nullable=False)
    effective_from = Column(Date, nullable=False)
    hr_max = Column(Integer, nullable=True)
    resting_hr = Column(Integer, nullable=True)
    lthr = Column(Integer, nullable=True)
    threshold_pace = Column(Double, nullable=True)
    source = Column(Text, nullable=False, server_default="manual")
    algorithm_version = Column(Text, nullable=True)
    computation_run_id = Column(
        UUID(as_uuid=True), ForeignKey("computation_runs.id"), nullable=True
    )
