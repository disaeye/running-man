import { activityLocalDay } from "@shared/lib/training-day";
import { confirmedPlanActivities, matchDayEvents } from "@features/calendar/lib/match";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import type { ActivitySummary } from "@shared/types/activity";

export function addIsoDays(day: string, amount: number): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, date + amount)).toISOString().slice(0, 10);
}

/** Match today's calendar workouts against today's activities without letting another sport hide pending plans. */
export function resolveTodayWorkoutState(
  events: readonly CalendarEventDTO[],
  todayActivities: readonly ActivitySummary[],
  timezone: string,
  todayKey: string,
) {
  const activeToday = events.filter(
    (event) =>
      event.status !== "deleted" &&
      event.training_type !== "race" &&
      activityLocalDay(event.start_time, timezone) === todayKey,
  );
  const links = confirmedPlanActivities(activeToday, todayActivities);
  const matches = matchDayEvents(todayKey, todayKey, activeToday, links);
  const pending = activeToday.find((event) => {
    const st = matches.get(event.event_id)?.status;
    return (st === "upcoming" || st === "missed") && event.workout_prescription;
  });
  if (pending) {
    return { todayEvent: pending, completedToday: null, otherCompletedCount: todayActivities.length };
  }
  const firstWithPrescription = activeToday.find((event) => event.workout_prescription) ?? null;
  const matchedActId = firstWithPrescription ? matches.get(firstWithPrescription.event_id)?.activityId : null;
  const matchedAct = matchedActId
    ? (todayActivities.find((a) => a.activity_id === matchedActId) ?? todayActivities[0] ?? null)
    : (todayActivities[0] ?? null);
  const remaining = matchedAct
    ? todayActivities.filter((a) => a.activity_id !== matchedAct.activity_id).length
    : 0;
  return { todayEvent: firstWithPrescription, completedToday: matchedAct, otherCompletedCount: remaining };
}
