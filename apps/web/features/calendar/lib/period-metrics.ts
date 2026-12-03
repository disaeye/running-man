import type { ActivitySummary } from "@shared/types/activity";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import { confirmedPlanActivities } from "./match";
import type { MetricComparison, MetricKey, PeriodComparison, WeekDay } from "./training-week";

type MetricValues = Record<MetricKey, number>;
type MeasuredMetric = Exclude<MetricKey, "sessions">;
const measuredMetrics: readonly MeasuredMetric[] = ["distanceKm", "durationMin", "tss"];

export function isKnownPeriodValue(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value) && value >= 0;
}

function summarize<T>(rows: readonly T[], read: (row: T) => Record<MeasuredMetric, number | null | undefined>) {
  const total: MetricValues = { sessions: rows.length, distanceKm: 0, durationMin: 0, tss: 0 };
  const known = { sessions: true, distanceKm: true, durationMin: true, tss: true };
  for (const row of rows) {
    const entry = read(row);
    for (const key of measuredMetrics) {
      const value = entry[key];
      if (isKnownPeriodValue(value)) total[key] += value;
      else known[key] = false;
    }
  }
  total.distanceKm /= 1000;
  return { total, known };
}

function activityMetrics(activity: ActivitySummary) {
  return {
    distanceKm: activity.distance_m,
    durationMin: activity.duration_s == null ? null : activity.duration_s / 60,
    tss: activity.tss,
  };
}

export function comparePeriodMetrics(
  activities: readonly ActivitySummary[], events: readonly CalendarEventDTO[],
  links = confirmedPlanActivities(events, activities),
): Pick<PeriodComparison, "hasPlan" | "metrics" | "plannedKnown" | "actualKnown"> {
  const hasPlan = events.length > 0;
  const entries = Array.from(hasPlan ? links.values() : activities, activityMetrics);
  const actual = summarize(entries, (row) => row);
  const planned = summarize(events, (e) => ({
    distanceKm: e.predicted_distance_m, durationMin: e.workout_prescription?.duration_min, tss: e.predicted_tss,
  }));
  const metrics = Object.fromEntries((["sessions", ...measuredMetrics] as const).map((key) => [key, {
    planned: planned.total[key], actual: actual.total[key], delta: actual.total[key] - planned.total[key],
  }])) as Record<MetricKey, MetricComparison>;
  return {
    hasPlan, metrics, actualKnown: actual.known,
    plannedKnown: hasPlan ? planned.known : { sessions: false, distanceKm: false, durationMin: false, tss: false },
  };
}

export function dayLoadValue(day: Pick<WeekDay, "activities" | "events">): {
  value: number | null;
  kind: "actual" | "planned" | "empty";
} {
  if (!day.activities.length && !day.events.length) return { value: null, kind: "empty" };
  const kind = day.activities.length ? "actual" : "planned";
  const values = kind === "actual" ? day.activities.map((a) => a.tss) : day.events.map((e) => e.predicted_tss);
  const value = values.every(isKnownPeriodValue) ? values.reduce((sum, entry) => sum + entry, 0) : null;
  return { value, kind };
}
