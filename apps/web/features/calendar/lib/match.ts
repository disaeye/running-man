import type { CalendarEventDTO } from "../components/types";
import type { ActivitySummary } from "@shared/types/activity";
import { getSportConfig } from "@shared/config/sport-config";

export type DayEventStatus = "completed" | "partial" | "upcoming" | "missed";

export interface DayEventMatch {
  readonly status: DayEventStatus;
  readonly activityId: string | null;
}

export function sportMatches(planned: string | null | undefined, actual: string): boolean {
  if (!planned || !actual) return false;
  if (planned.toLowerCase() === actual.toLowerCase()) return true;
  const plannedFamily = getSportConfig(planned).family;
  return plannedFamily !== "unknown" && plannedFamily === getSportConfig(actual).family;
}

/** Allocate persisted, sport-compatible links once across the whole period. */
export function confirmedPlanActivities(
  events: readonly CalendarEventDTO[],
  activities: readonly ActivitySummary[],
): ReadonlyMap<string, ActivitySummary> {
  const byId = new Map(activities.map((activity) => [activity.activity_id, activity]));
  const assigned = new Set<string>();
  const links = new Map<string, ActivitySummary>();
  for (const event of events) {
    const id = event.linked_activity_id;
    if (event.status === "deleted" || !id || assigned.has(id) || links.has(event.event_id)) continue;
    const activity = byId.get(id);
    if (!activity || !sportMatches(event.sport_type, activity.sport)) continue;
    assigned.add(id);
    links.set(event.event_id, activity);
  }
  return links;
}

function resolveDurationStatus(event: CalendarEventDTO, activity: ActivitySummary): "completed" | "partial" {
  const planned = event.workout_prescription?.duration_min;
  if (planned == null || planned <= 0) return "completed";
  const actual = activity.duration_s;
  if (actual == null || !Number.isFinite(actual) || actual < 0) return "partial";
  return Math.abs(1 - actual / 60 / planned) <= 0.2 ? "completed" : "partial";
}

export function matchDayEvents(
  day: string,
  today: string,
  events: readonly CalendarEventDTO[],
  links: ReadonlyMap<string, ActivitySummary>,
): ReadonlyMap<string, DayEventMatch> {
  const entries = events.filter((event) => event.status !== "deleted").map((event) => {
    const activity = links.get(event.event_id);
    const status = activity ? resolveDurationStatus(event, activity) : day < today ? "missed" : "upcoming";
    return [event.event_id, { status, activityId: activity?.activity_id ?? null }] as const;
  });
  return new Map(entries);
}

/** 判断计划活动是否来自 Intervals.icu。 */
export function isIntervalsEvent(event: CalendarEventDTO): boolean {
  return !!event.external_id?.startsWith("intervals:");
}

/** 判断计划活动是否已经过期。 */
export function isPastPlanned(event: CalendarEventDTO, todayIso: string): boolean {
  const eventDay = event.start_time.slice(0, 10);
  return eventDay < todayIso && event.workout_prescription != null;
}
