import type { UserProfile } from "@shared/lib/auth";
import type { ActivitySummary } from "@shared/types/activity";
import type { ShoeWithStats } from "@shared/types/gear";
import type { Goal } from "@shared/types/goals";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import type { PlanAdjustment } from "@features/goals/hooks/usePlanAdjustments";
import type { ActivePlan } from "@features/goals/hooks/useActivePlan";
import type { WellnessPoint } from "@features/health/hooks/useWellness";
import type { IntensityPoint } from "@features/performance/components/PerformanceIntensity";
import type { PersonalRecord } from "@features/performance/components/PerformancePRs";
import type { PlanQualityResponse } from "@features/plan/hooks/usePlanQuality";
import type { ThresholdHistoryEntry } from "@features/settings/hooks/useThresholdHistory";
import type { AbilitySnapshot } from "../hooks/useAbility";
import type { CoachContext } from "../hooks/useCoachContext";
import type { KineticChainSummaryInput } from "./capability-pillars";
import type { AthleteGradePayload } from "./grade-label";

export interface VdotTrendPoint {
  readonly day: string;
  readonly vdot: number;
}

export interface HomeIntensityDto {
  readonly bucket: string;
  readonly zone_seconds?: readonly number[];
  readonly zoneSeconds?: readonly number[];
  readonly byZone?: Record<string, number>;
  readonly distribution_type?: string;
  readonly distributionType?: string;
}

export function normalizeIntensityPoints(rows: readonly HomeIntensityDto[] | undefined): IntensityPoint[] {
  return (rows ?? []).map((row) => {
    const z = row.zoneSeconds ?? row.zone_seconds ?? [];
    return {
      bucket: row.bucket,
      zoneSeconds: [z[0] ?? 0, z[1] ?? 0, z[2] ?? 0, z[3] ?? 0, z[4] ?? 0],
      byZone: row.byZone ?? {},
      distributionType: row.distributionType ?? row.distribution_type ?? "hr",
    };
  });
}

export interface HomeSummaryApiResponse {
  readonly today: string;
  readonly profile: UserProfile;
  readonly grade: AthleteGradePayload;
  readonly lifetime: {
    readonly total_distance_m: number | null;
    readonly activity_count: number | null;
  };
  readonly integration: {
    readonly status?: string;
    readonly connected?: boolean;
    readonly last_sync?: string | null;
    readonly last_sync_at?: string | null;
  };
  readonly ability: AbilitySnapshot;
  readonly thresholds: readonly ThresholdHistoryEntry[];
  readonly records: readonly PersonalRecord[];
  readonly coach_context: {
    readonly data_freshness: CoachContext["data_freshness"];
    readonly recent_load: CoachContext["recent_load"];
    readonly recovery_signals: CoachContext["recovery_signals"];
    readonly plan_adherence: CoachContext["plan_adherence"];
    readonly missing_data_caveats: CoachContext["missing_data_caveats"];
    readonly recommendation: CoachContext["recommendation"];
    readonly readiness: CoachContext["readiness"] & {
      readonly readings?: {
        readonly hrv?: HomeReadingDto | null;
        readonly resting_hr?: HomeReadingDto | null;
        readonly sleep_secs?: HomeReadingDto | null;
      };
    };
  };
  readonly wellness_90d: readonly WellnessPoint[];
  readonly latest_vo2max: { readonly value: number; readonly day: string } | null;
  readonly pmc_14d: readonly { readonly day: string; readonly tsb: number; readonly acwr: number | null }[];
  readonly today_activities: readonly ActivitySummary[];
  readonly today_events: readonly CalendarEventDTO[];
  readonly intensity_28d: readonly HomeIntensityDto[];
  readonly plan_quality_28d: PlanQualityResponse;
  readonly kinetic_chains_14d: KineticChainSummaryInput | null;
  readonly goals: readonly Goal[];
  readonly active_plan: ActivePlan;
  readonly prediction: {
    readonly predictions: readonly { readonly label: string; readonly distance_m: number; readonly time_s: number }[];
  };
  readonly shoes: readonly ShoeWithStats[];
  readonly adjustments: { readonly adjustments: readonly PlanAdjustment[] };
}

interface HomeReadingDto {
  readonly value: number;
  readonly unit: string;
  readonly baseline: number | null;
  readonly delta: number | null;
  readonly observed_on?: string | null;
  readonly observedOn?: string | null;
}

export function normalizeHomeReadings(raw: HomeSummaryApiResponse["coach_context"]["readiness"]["readings"]) {
  const mapOne = (item: HomeReadingDto | null | undefined) =>
    item
      ? {
          value: item.value,
          unit: item.unit,
          baseline: item.baseline ?? null,
          delta: item.delta ?? null,
          observedOn: item.observedOn ?? item.observed_on ?? null,
        }
      : null;
  return {
    hrv: mapOne(raw?.hrv),
    resting_hr: mapOne(raw?.resting_hr),
    sleep_secs: mapOne(raw?.sleep_secs),
  };
}
