export interface AthleteProfile {
  readonly id?: string;
  readonly name?: string | null;
  readonly email?: string | null;
  readonly timezone?: string | null;
  readonly max_hr?: number | null;
  readonly resting_hr?: number | null;
  readonly lthr?: number | null;
  readonly threshold_pace_sec?: number | null;
  readonly weight_kg?: number | null;
  readonly height_cm?: number | null;
}

export interface ActivityWeather {
  readonly avg_temp?: number | null;
  readonly min_temp?: number | null;
  readonly max_temp?: number | null;
  readonly feels_like?: number | null;
  readonly wind_speed?: number | null;
  readonly wind_gust?: number | null;
  readonly headwind_pct?: number | null;
  readonly tailwind_pct?: number | null;
  readonly clouds_pct?: number | null;
  readonly max_rain?: number | null;
  readonly max_snow?: number | null;
}

export interface ActivitySummary {
  readonly id: string;
  readonly name?: string | null;
  readonly sport_type?: string | null;
  readonly start_time: string;
  readonly distance_m?: number | null;
  readonly moving_time_s?: number | null;
  readonly elapsed_time_s?: number | null;
  readonly average_heartrate?: number | null;
  readonly max_heartrate?: number | null;
  readonly average_speed?: number | null;
  readonly total_elevation_gain?: number | null;
  readonly tss?: number | null;
  readonly intensity_factor?: number | null;
  readonly np?: number | null;
  readonly avg_power?: number | null;
  readonly avg_cadence?: number | null;
  readonly avg_stride_length_m?: number | null;
  readonly avg_lr_balance_pct?: number | null;
  readonly calories?: number | null;
  readonly trimp?: number | null;
  readonly aerobic_te?: number | null;
  readonly anaerobic_te?: number | null;
  readonly device_name?: string | null;
  readonly summary_polyline?: string | null;
  readonly source?: string | null;
  readonly is_race?: boolean;
  readonly is_bookmarked?: boolean;
  readonly rpe?: number | null;
  readonly workout_type?: string | null;
  readonly weather?: ActivityWeather | null;
}

export interface ActivityLap {
  readonly lap_index?: number;
  readonly name?: string | null;
  readonly distance_m?: number | null;
  readonly moving_time_s?: number | null;
  readonly average_speed?: number | null;
  readonly average_heartrate?: number | null;
  readonly max_heartrate?: number | null;
  readonly avg_power?: number | null;
}

export interface HrZoneResidence {
  readonly zone: number;
  readonly seconds: number;
  readonly pct: number;
  readonly min_bpm?: number | null;
  readonly max_bpm?: number | null;
}

export interface ActivityBiomechanics {
  readonly avg_cadence_spm?: number | null;
  readonly avg_stride_length_m?: number | null;
  readonly avg_vertical_oscillation_cm?: number | null;
  readonly avg_ground_contact_time_ms?: number | null;
  readonly avg_lr_balance_pct?: number | null;
}

export interface ActivityAnalysis {
  readonly laps?: readonly ActivityLap[];
  readonly summary?: {
    readonly np?: number | null;
    readonly if?: number | null;
    readonly tss?: number | null;
    readonly decoupling_pct?: number | null;
  } | null;
  readonly pace_variation_s?: number | null;
  readonly fastest_lap_index?: number | null;
  readonly zone_residence?: readonly HrZoneResidence[];
  readonly dominant_zone?: number | null;
  readonly biomechanics?: ActivityBiomechanics | null;
  readonly classification?: {
    readonly primary_type?: string | null;
    readonly label?: string | null;
    readonly summary?: string | null;
    readonly confidence?: string | null;
    readonly execution_quality?: string | null;
  } | null;
  readonly insights?: readonly string[];
}

export interface CalendarEvent {
  readonly id: string;
  readonly scheduled_date: string;
  readonly title?: string | null;
  readonly workout_type?: string | null;
  readonly description?: string | null;
  readonly target_distance_m?: number | null;
  readonly target_duration_s?: number | null;
  readonly target_tss?: number | null;
  readonly status?: string | null;
  readonly linked_activity_id?: string | null;
  readonly prescription?: {
    readonly steps?: readonly {
      readonly phase?: string;
      readonly label?: string;
      readonly duration_min?: number | null;
      readonly distance_km?: number | null;
      readonly target_pace?: string | null;
      readonly target_hr?: string | null;
      readonly notes?: string | null;
    }[];
  } | null;
}

export interface WellnessEntry {
  readonly day: string;
  readonly sleep_secs?: number | null;
  readonly hrv?: number | null;
  readonly resting_hr?: number | null;
  readonly weight_kg?: number | null;
  readonly readiness_score?: number | null;
}

export interface PmcPoint {
  readonly day: string;
  readonly ctl?: number | null;
  readonly atl?: number | null;
  readonly tsb?: number | null;
  readonly tss?: number | null;
  readonly acwr?: number | null;
}

export interface GoalItem {
  readonly id: string;
  readonly name: string;
  readonly target_date?: string | null;
  readonly distance_m?: number | null;
  readonly target_time_s?: number | null;
  readonly status?: string | null;
  readonly progress_pct?: number | null;
}

export interface ShoeItem {
  readonly id: string;
  readonly name: string;
  readonly brand?: string | null;
  readonly distance_m?: number | null;
  readonly max_distance_m?: number | null;
  readonly retired?: boolean;
}

export interface PlanAdjustment {
  readonly id: string;
  readonly status?: string | null;
  readonly reason?: string | null;
  readonly summary?: string | null;
  readonly load_delta_pct?: number | null;
  readonly changes?: readonly {
    readonly date?: string;
    readonly original_title?: string | null;
    readonly proposed_title?: string | null;
  }[];
}

export interface HomeSummary {
  readonly today: string;
  readonly profile?: AthleteProfile;
  readonly lifetime?: {
    readonly total_distance_m?: number | null;
    readonly total_activities?: number | null;
    readonly total_moving_time_s?: number | null;
  };
  readonly integration?: {
    readonly connected?: boolean;
    readonly last_sync_at?: string | null;
    readonly last_sync_status?: string | null;
  };
  readonly ability?: {
    readonly vdot?: number | null;
    readonly threshold_pace_sec?: number | null;
    readonly vo2max?: number | null;
  };
  readonly records?: readonly {
    readonly distance_label?: string;
    readonly distance_m?: number;
    readonly best_time_s?: number;
    readonly achieved_at?: string | null;
  }[];
  readonly coach_context?: {
    readonly readiness?: {
      readonly score?: number | null;
      readonly band?: string | null;
      readonly label?: string | null;
      readonly summary?: string | null;
    };
    readonly recommendation?: {
      readonly action?: string | null;
      readonly headline?: string | null;
      readonly rationale?: string | null;
    };
    readonly recent_load?: {
      readonly weekly_distance_km?: number | null;
      readonly weekly_target_km?: number | null;
      readonly weekly_runs?: number | null;
      readonly ctl?: number | null;
      readonly atl?: number | null;
      readonly tsb?: number | null;
      readonly acwr?: number | null;
    };
    readonly recovery_signals?: {
      readonly sleep_hours?: number | null;
      readonly hrv?: number | null;
      readonly resting_hr?: number | null;
    };
  };
  readonly wellness_90d?: readonly WellnessEntry[];
  readonly pmc_14d?: readonly PmcPoint[];
  readonly today_activities?: readonly ActivitySummary[];
  readonly today_events?: readonly CalendarEvent[];
  readonly intensity_28d?: readonly {
    readonly bucket: string;
    readonly zone_seconds: readonly number[];
  }[];
  readonly goals?: readonly GoalItem[];
  readonly active_plan?: {
    readonly goal_name?: string | null;
    readonly current_phase?: string | null;
    readonly week_index?: number | null;
    readonly total_weeks?: number | null;
    readonly target_distance_km?: number | null;
    readonly target_runs?: number | null;
    readonly target_strength?: number | null;
    readonly phases?: readonly {
      readonly name: string;
      readonly status?: string;
      readonly weeks?: number;
    }[];
  } | null;
  readonly prediction?: {
    readonly predictions?: readonly {
      readonly distance_label: string;
      readonly predicted_time_s: number;
    }[];
  } | null;
  readonly shoes?: readonly ShoeItem[];
  readonly adjustments?: {
    readonly items?: readonly PlanAdjustment[];
    readonly adjustments?: readonly PlanAdjustment[];
  } | null;
}

export interface PendingMutation {
  readonly id: number;
  readonly method: "POST" | "PUT" | "PATCH" | "DELETE";
  readonly endpoint: string;
  readonly body: string;
  readonly created_at: number;
  readonly retry_count: number;
  readonly last_error: string | null;
}

export interface AgentMessage {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly content: string;
  readonly createdAt: string;
  readonly draftId?: string | null;
}

export interface UpdateRelease {
  readonly tagName: string;
  readonly version: string;
  readonly buildNumber: number;
  readonly releaseNotes: string;
  readonly publishedAt: string;
  readonly apkUrl: string;
  readonly apkName: string;
  readonly apkSizeBytes: number;
}
