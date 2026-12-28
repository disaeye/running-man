from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    Double,
    ForeignKey,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, TIMESTAMP, UUID

from infrastructure.db import Base


class WebhookEvent(Base):
    __tablename__ = "webhook_events"

    event_key = Column(Text, primary_key=True)
    event_type = Column(Text, nullable=False)
    athlete_id = Column(Text, nullable=True)
    received_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))


class DomainEvent(Base):
    """An outbound event, written with the change it describes (see the migration)."""

    __tablename__ = "domain_events"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'delivered', 'failed')", name="ck_domain_events_status"
        ),
        CheckConstraint(
            "data_class IN ('public_knowledge', 'athlete_fact', 'athlete_wellness', 'preference')",
            name="ck_domain_events_data_class",
        ),
    )

    event_id = Column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    athlete_id = Column(
        UUID(as_uuid=True), ForeignKey("athletes.id", ondelete="CASCADE"), nullable=True
    )
    subject_id = Column(UUID(as_uuid=True), nullable=False)
    event_type = Column(Text, nullable=False)
    payload = Column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    data_class = Column(Text, nullable=False)
    status = Column(Text, nullable=False, server_default="pending")
    attempts = Column(Integer, nullable=False, server_default="0")
    next_attempt_at = Column(
        TIMESTAMP(timezone=True), nullable=False, server_default=text("now()")
    )
    last_error = Column(Text, nullable=True)
    created_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))
    delivered_at = Column(TIMESTAMP(timezone=True), nullable=True)


class Goal(Base):
    __tablename__ = "goals"
    __table_args__ = (
        CheckConstraint(
            "race_distance_m IS NULL OR race_distance_m BETWEEN 1500 AND 1000000",
            name="ck_goals_race_distance_m",
        ),
        CheckConstraint(
            "race_target_time_s IS NULL OR race_target_time_s BETWEEN 180 AND 172800",
            name="ck_goals_race_target_time_s",
        ),
        CheckConstraint(
            "type IN ('event', 'distance', 'time', 'weight', 'consistency')",
            name="ck_goals_type",
        ),
        CheckConstraint(
            "direction IN ('increase', 'decrease')",
            name="ck_goals_direction",
        ),
    )

    goal_id = Column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    athlete_id = Column(UUID(as_uuid=True), ForeignKey("athletes.id"), nullable=False)
    type = Column(String, nullable=False)
    title = Column(Text, nullable=False)
    target_value = Column(Double, nullable=True)
    current_value = Column(Double, nullable=False, server_default="0")
    unit = Column(String, nullable=True)
    target_date = Column(Date, nullable=True)
    race_distance_m = Column(Double, nullable=True)
    race_target_time_s = Column(Integer, nullable=True)
    direction = Column(String, nullable=False, server_default="increase")
    start_date = Column(Date, nullable=True)
    sport_key = Column(String, nullable=True)
    is_primary = Column(Boolean, nullable=False, server_default=text("false"))
    baseline_value = Column(Double, nullable=True)
    race_actual_time_s = Column(Integer, nullable=True)
    race_activity_id = Column(Text, nullable=True)
    marathon_event_key = Column(Text, nullable=True)
    marathon_edition_id = Column(UUID(as_uuid=True), nullable=True)
    status = Column(String, nullable=False, server_default="active")
    # terminated_at：目标不再有效（放弃、达成、删除），计划随之停止。
    # deleted_at：目标从列表移除，历史保留。两者可同时存在。
    terminated_at = Column(TIMESTAMP(timezone=True), nullable=True)
    deleted_at = Column(TIMESTAMP(timezone=True), nullable=True)
    created_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))
    updated_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))


class PlanAdjustment(Base):
    """A suggested change to one planned session.

    The row is a proposal: the calendar row keeps its original prescription
    until the athlete accepts. ``status`` moves from ``pending`` to
    ``applied`` (accepted, the calendar was rewritten) or ``reverted`` (the
    athlete kept the original).
    """

    __tablename__ = "plan_adjustments"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'applied', 'reverted', 'cancelled')",
            name="ck_plan_adjustments_status",
        ),
    )

    adjustment_id = Column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    athlete_id = Column(
        UUID(as_uuid=True), ForeignKey("athletes.id", ondelete="CASCADE"), nullable=False
    )
    event_id = Column(Text, nullable=False)
    created_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))
    decided_at = Column(TIMESTAMP(timezone=True), nullable=True)
    trigger_type = Column(Text, nullable=False)
    trigger_summary = Column(Text, nullable=False)
    original_prescription = Column(JSONB, nullable=True)
    adjusted_prescription = Column(JSONB, nullable=True)
    load_delta_pct = Column(Double, nullable=True)
    status = Column(Text, nullable=False, server_default="pending")
    # The agent draft that superseded this proposal, when applicable.
    agent_draft_id = Column(UUID(as_uuid=True), nullable=True)


class PlanRevision(Base):
    """One whole-plan snapshot, written by each generation run."""

    __tablename__ = "plan_revisions"
    __table_args__ = (
        UniqueConstraint("agent_draft_id", name="uq_plan_revisions_agent_draft_id"),
    )

    revision_id = Column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    athlete_id = Column(
        UUID(as_uuid=True), ForeignKey("athletes.id", ondelete="CASCADE"), nullable=False
    )
    goal_id = Column(
        UUID(as_uuid=True), ForeignKey("goals.goal_id", ondelete="CASCADE"), nullable=False
    )
    reason = Column(String, nullable=False)
    events = Column(JSONB, nullable=False)
    phases = Column(JSONB, nullable=False)
    created_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))
    # Set when an agent draft was committed: retries return this receipt.
    agent_draft_id = Column(UUID(as_uuid=True), nullable=True)
    agent_receipt = Column(JSONB, nullable=True)
    agent_before_rows = Column(JSONB, nullable=True)


class Milestone(Base):
    __tablename__ = "milestones"

    milestone_id = Column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    goal_id = Column(
        UUID(as_uuid=True), ForeignKey("goals.goal_id", ondelete="CASCADE"), nullable=False
    )
    phase_id = Column(
        UUID(as_uuid=True),
        ForeignKey("training_phases.phase_id", ondelete="CASCADE"),
        nullable=True,
    )
    title = Column(Text, nullable=False)
    target_date = Column(Date, nullable=True)
    target_value = Column(Double, nullable=True)
    achieved = Column(Boolean, nullable=False, server_default=text("false"))
    achieved_at = Column(TIMESTAMP(timezone=True), nullable=True)


class TrainingPhase(Base):
    __tablename__ = "training_phases"

    phase_id = Column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    goal_id = Column(
        UUID(as_uuid=True), ForeignKey("goals.goal_id", ondelete="CASCADE"), nullable=False
    )
    athlete_id = Column(
        UUID(as_uuid=True), ForeignKey("athletes.id", ondelete="CASCADE"), nullable=False
    )
    name = Column(String, nullable=False)
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=False)
    target_weekly_tss = Column(Double, nullable=True)
    target_weekly_distance_m = Column(Double, nullable=True)
    # retired_at：阶段退出计划的时刻。阶段被里程碑引用，不能硬删；退休后行仍在，
    # 里程碑仍能指到它，但阶段不再在计划里，也不再自动核验里程碑。
    retired_at = Column(TIMESTAMP(timezone=True), nullable=True)


class PlanDraftResolution(Base):
    """Authoritative HITL resolution outcome persisted atomically with plan writes."""

    __tablename__ = "plan_draft_resolutions"
    __table_args__ = (
        CheckConstraint(
            "status IN ('applied', 'not_applied')",
            name="ck_plan_draft_resolutions_status",
        ),
        UniqueConstraint(
            "athlete_id",
            "draft_id",
            name="uq_plan_draft_resolutions_athlete_draft",
        ),
    )

    resolution_id = Column(UUID(as_uuid=True), primary_key=True)
    athlete_id = Column(
        UUID(as_uuid=True), ForeignKey("athletes.id", ondelete="CASCADE"), nullable=False
    )
    draft_id = Column(UUID(as_uuid=True), nullable=False)
    goal_id = Column(UUID(as_uuid=True), nullable=False)
    payload_sha256 = Column(Text, nullable=False)
    commit_deadline = Column(TIMESTAMP(timezone=True), nullable=False)
    status = Column(Text, nullable=False)
    reason_code = Column(Text, nullable=True)
    revision_id = Column(
        UUID(as_uuid=True),
        ForeignKey("plan_revisions.revision_id", ondelete="SET NULL"),
        nullable=True,
    )
    receipt_json = Column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    created_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))


class AgentRpeOperation(Base):
    """Idempotency ledger for agent-recorded session RPE updates."""

    __tablename__ = "agent_rpe_operations"
    __table_args__ = (
        CheckConstraint(
            "rpe IS NULL OR rpe BETWEEN 1 AND 10",
            name="ck_agent_rpe_operations_rpe",
        ),
    )

    operation_id = Column(UUID(as_uuid=True), primary_key=True)
    athlete_id = Column(
        UUID(as_uuid=True), ForeignKey("athletes.id", ondelete="CASCADE"), nullable=False
    )
    activity_id = Column(Text, nullable=False)
    rpe = Column(SmallInteger, nullable=True)
    source = Column(Text, nullable=False)
    created_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))
