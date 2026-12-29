import type {
  ActivityLap,
  ActivitySummary,
  ActivityWeather,
  CalendarEvent,
  GoalItem,
  HomeSummary,
  ShoeItem,
} from "./types";

type RawObj = Record<string, unknown>;

function asObj(v: unknown): RawObj {
  return v && typeof v === "object" ? (v as RawObj) : {};
}

function asStr(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function asNum(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function normalizeCalendarEvent(raw: unknown): CalendarEvent {
  const o = asObj(raw);
  const startTime = asStr(o.start_time);
  const scheduledDate = asStr(o.scheduled_date) ?? (startTime ? startTime.slice(0, 10) : "");
  const rx = o.prescription ?? o.workout_prescription ?? null;
  return {
    id: asStr(o.id) ?? asStr(o.event_id) ?? "",
    scheduled_date: scheduledDate,
    title: asStr(o.title) ?? asStr(o.name),
    workout_type: asStr(o.workout_type) ?? asStr(o.training_type) ?? asStr(o.category),
    description: asStr(o.description),
    target_distance_m: asNum(o.target_distance_m) ?? asNum(o.predicted_distance_m),
    target_duration_s: asNum(o.target_duration_s) ?? asNum(o.completed_duration_s),
    target_tss: asNum(o.target_tss) ?? asNum(o.predicted_tss),
    status: asStr(o.status),
    linked_activity_id: asStr(o.linked_activity_id),
    prescription: rx && typeof rx === "object" ? (rx as CalendarEvent["prescription"]) : null,
  };
}

export function normalizeActivity(raw: unknown): ActivitySummary {
  const o = asObj(raw);
  const rawWeather = o.weather && typeof o.weather === "object" ? (o.weather as ActivityWeather) : null;
  return {
    id: asStr(o.id) ?? asStr(o.activity_id) ?? "",
    name: asStr(o.name),
    sport_type: asStr(o.sport_type) ?? asStr(o.sport),
    start_time: asStr(o.start_time) ?? "",
    distance_m: asNum(o.distance_m),
    moving_time_s: asNum(o.moving_time_s) ?? asNum(o.duration_s),
    elapsed_time_s: asNum(o.elapsed_time_s) ?? asNum(o.duration_s),
    average_heartrate: asNum(o.average_heartrate) ?? asNum(o.avg_hr),
    max_heartrate: asNum(o.max_heartrate) ?? asNum(o.max_hr),
    average_speed: asNum(o.average_speed) ?? asNum(o.avg_speed),
    total_elevation_gain: asNum(o.total_elevation_gain) ?? asNum(o.elevation_gain_m),
    tss: asNum(o.tss),
    intensity_factor: asNum(o.intensity_factor),
    np: asNum(o.np),
    avg_power: asNum(o.avg_power),
    avg_cadence: asNum(o.avg_cadence),
    avg_stride_length_m: asNum(o.avg_stride_length_m),
    avg_lr_balance_pct: asNum(o.avg_lr_balance_pct),
    calories: asNum(o.calories),
    trimp: asNum(o.trimp),
    aerobic_te: asNum(o.aerobic_te),
    anaerobic_te: asNum(o.anaerobic_te),
    device_name: asStr(o.device_name),
    summary_polyline: asStr(o.summary_polyline),
    source: asStr(o.source),
    is_race: Boolean(o.is_race),
    is_bookmarked: Boolean(o.is_bookmarked),
    rpe: asNum(o.rpe),
    workout_type: asStr(o.workout_type),
    weather: rawWeather,
  };
}

export function normalizeLap(raw: unknown): ActivityLap {
  const o = asObj(raw);
  const avgPaceSecPerKm = asNum(o.avg_pace) ?? asNum(o.pace_s_per_km);
  const derivedSpeed =
    asNum(o.average_speed) ??
    asNum(o.avg_speed) ??
    (avgPaceSecPerKm && avgPaceSecPerKm > 0 ? 1000 / avgPaceSecPerKm : null);
  return {
    lap_index: asNum(o.lap_index) ?? undefined,
    name: asStr(o.name),
    distance_m: asNum(o.distance_m),
    moving_time_s: asNum(o.moving_time_s) ?? asNum(o.duration_s),
    average_speed: derivedSpeed,
    average_heartrate: asNum(o.average_heartrate) ?? asNum(o.avg_hr),
    max_heartrate: asNum(o.max_heartrate) ?? asNum(o.max_hr),
    avg_power: asNum(o.avg_power),
  };
}

export function normalizeGoal(raw: unknown): GoalItem {
  const o = asObj(raw);
  return {
    id: asStr(o.id) ?? asStr(o.goal_id) ?? "",
    name: asStr(o.name) ?? asStr(o.title) ?? "训练目标",
    target_date: asStr(o.target_date),
    distance_m: asNum(o.distance_m) ?? asNum(o.race_distance_m),
    target_time_s: asNum(o.target_time_s) ?? asNum(o.race_target_time_s),
    status: asStr(o.status),
    progress_pct: asNum(o.progress_pct),
  };
}

export function normalizeShoe(raw: unknown): ShoeItem {
  const o = asObj(raw);
  return {
    id: asStr(o.id) ?? "",
    name: asStr(o.name) ?? "跑鞋",
    brand: asStr(o.brand),
    distance_m: asNum(o.distance_m) ?? asNum(o.current_mileage_m) ?? asNum(o.mileage_m),
    max_distance_m: asNum(o.max_distance_m) ?? 800_000,
    retired: Boolean(o.retired ?? o.retired_at),
  };
}

export function normalizeHomeSummary(raw: unknown): HomeSummary {
  const o = asObj(raw);
  const p = asObj(o.profile);
  const lt = asObj(o.lifetime);
  const ab = asObj(o.ability);
  const latestVo2 = asObj(o.latest_vo2max);
  const ap = o.active_plan ? asObj(o.active_plan) : null;

  const weekPlannedDistM = ap ? asNum(ap.week_planned_distance_m) : null;
  const targetDistanceKm = ap
    ? asNum(ap.target_distance_km) ?? (weekPlannedDistM !== null ? Math.round((weekPlannedDistM / 1000) * 10) / 10 : null)
    : null;

  return {
    ...(o as unknown as HomeSummary),
    today: asStr(o.today) ?? new Date().toISOString().slice(0, 10),
    profile: o.profile
      ? {
          id: asStr(p.id) ?? undefined,
          name: asStr(p.name),
          email: asStr(p.email),
          timezone: asStr(p.timezone),
          max_hr: asNum(p.max_hr) ?? asNum(p.hr_max),
          resting_hr: asNum(p.resting_hr),
          lthr: asNum(p.lthr),
          threshold_pace_sec: asNum(p.threshold_pace_sec) ?? asNum(p.threshold_pace),
          weight_kg: asNum(p.weight_kg),
          height_cm: asNum(p.height_cm),
        }
      : undefined,
    lifetime: o.lifetime
      ? {
          total_distance_m: asNum(lt.total_distance_m),
          total_activities: asNum(lt.total_activities) ?? asNum(lt.activity_count),
          total_moving_time_s: asNum(lt.total_moving_time_s) ?? asNum(lt.total_duration_s),
        }
      : undefined,
    ability: o.ability || o.latest_vo2max
      ? {
          vdot: asNum(ab.vdot),
          threshold_pace_sec: asNum(ab.threshold_pace_sec) ?? asNum(ab.threshold_pace_s_per_km),
          vo2max: asNum(ab.vo2max) ?? asNum(latestVo2.value),
        }
      : undefined,
    today_activities: Array.isArray(o.today_activities)
      ? o.today_activities.map(normalizeActivity)
      : [],
    today_events: Array.isArray(o.today_events)
      ? o.today_events.map(normalizeCalendarEvent)
      : [],
    goals: Array.isArray(o.goals) ? o.goals.map(normalizeGoal) : [],
    shoes: Array.isArray(o.shoes) ? o.shoes.map(normalizeShoe) : [],
    active_plan: ap
      ? {
          goal_name: asStr(ap.goal_name) ?? asStr(ap.goal_title),
          current_phase: asStr(ap.current_phase),
          week_index: asNum(ap.week_index) ?? asNum(ap.phase_week_number),
          total_weeks: asNum(ap.total_weeks) ?? asNum(ap.phase_total_weeks),
          target_distance_km: targetDistanceKm,
          target_runs: asNum(ap.target_runs),
          target_strength: asNum(ap.target_strength),
          phases: Array.isArray(ap.phases)
            ? (ap.phases as HomeSummary["active_plan"] extends infer T
                ? T extends { phases?: infer P }
                  ? P
                  : never
                : never)
            : undefined,
        }
      : null,
  };
}
