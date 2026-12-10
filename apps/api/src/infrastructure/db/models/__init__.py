"""ORM models — re-exports from core and platform modules."""

from infrastructure.db.models import domain_constraints as domain_constraints
from infrastructure.db.models.athlete import Athlete, LoginAttempt, RevokedToken
from infrastructure.db.models.core import (
    ActivitySummary,
    HealthWellness,
    TrainingCalendar,
    UserIntegration,
    activity_streams_t,
)
from infrastructure.db.models.definitions import (
    SourceDefinition,
    SportDefinition,
    StreamMetricDefinition,
)
from infrastructure.db.models.derived_metrics import (
    ComputationRun,
    DerivedMetricFact,
    MetricDefinition,
    PublishedMetricResult,
)
from infrastructure.db.models.job_models import (
    ActivityRecomputeJob,
    AthleteThreshold,
    DerivedDirtyRange,
)
from infrastructure.db.models.plan_entities import (
    AgentRpeOperation,
    Goal,
    Milestone,
    PlanAdjustment,
    PlanDraftResolution,
    PlanRevision,
    TrainingPhase,
    WebhookEvent,
)
from infrastructure.db.models.platform import (
    ActivityLap,
    Notification,
    WorkoutTemplate,
    ZoneOverride,
)
from infrastructure.db.models.session_models import (
    ActivityInterval,
    SessionClassification,
)
from infrastructure.db.models.sharing import (
    GearAssignment,
    GearShoe,
    NotificationRule,
    ShareToken,
)
from infrastructure.db.models.strength import ExerciseLibrary, WorkoutExercise, WorkoutSet
from infrastructure.db.models.sync import IntegrationSyncError, IntegrationSyncRun, SourceRecord

__all__ = [
    "ActivityInterval",
    "ActivityLap",
    "ActivityRecomputeJob",
    "ActivitySummary",
    "AgentRpeOperation",
    "Athlete",
    "AthleteThreshold",
    "ComputationRun",
    "DerivedMetricFact",
    "ExerciseLibrary",
    "GearAssignment",
    "GearShoe",
    "Goal",
    "HealthWellness",
    "IntegrationSyncError",
    "IntegrationSyncRun",
    "LoginAttempt",
    "MetricDefinition",
    "Milestone",
    "Notification",
    "NotificationRule",
    "PlanAdjustment",
    "PlanDraftResolution",
    "PlanRevision",
    "PublishedMetricResult",
    "RevokedToken",
    "SessionClassification",
    "ShareToken",
    "SourceDefinition",
    "SourceRecord",
    "SportDefinition",
    "StreamMetricDefinition",
    "TrainingCalendar",
    "TrainingPhase",
    "UserIntegration",
    "WebhookEvent",
    "WorkoutExercise",
    "WorkoutSet",
    "WorkoutTemplate",
    "ZoneOverride",
    "activity_streams_t",
]
