"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { apiFetch } from "@shared/lib/api";
import { getSportConfig, isProductSport } from "@shared/config/sport-config";
import { athleteToday, useAthleteTimezoneState } from "@shared/lib/training-day";
import { useActivities } from "@features/activity/hooks/useActivities";
import { useCalendarEvents } from "@features/calendar/hooks/useCalendarEvents";
import { useWellness } from "@features/health/hooks/useWellness";
import { useProfile } from "@shared/hooks/use-profile";
import { useSyncDetail } from "@features/data/hooks/useSyncDetail";
import { isJobActive, useSyncJob } from "@features/data/hooks/useSyncJobs";
import { invalidateDataCards, invalidatePlanDependents } from "@features/data/lib/invalidate-after-sync";
import { freshnessCaption, hasHistory, type ConnectionState } from "@features/today/lib/freshness-caption";
import { buildWeekModel, eventFamily, monthLabel, periodLabel } from "@features/calendar/lib/training-week";
import { monthRangeOf, monthScaleRangeOf, viewRange, weekRangeOf } from "@features/calendar/lib/view-range";
import type { CalendarView } from "@features/calendar/lib/calendar-view";
import type { CalendarSportFamily } from "@features/calendar/lib/calendar-url-state";

export function useHomeTraining(
  view: CalendarView,
  family: CalendarSportFamily,
  explicitAnchor: string | null,
  editingDate: string | null = null,
) {
  const { mutate } = useSWRConfig();
  const { timezone, resolved } = useAthleteTimezoneState();
  const today = athleteToday(timezone);
  const displayAnchor = explicitAnchor ?? today;
  const isLog = view === "log";
  const anchor = resolved && !isLog ? displayAnchor : "";
  const range = useMemo(
    () => (resolved && !isLog ? viewRange(view, anchor) : { from: "", to: "" }),
    [resolved, isLog, view, anchor],
  );
  const displayWeek = useMemo(() => weekRangeOf(displayAnchor), [displayAnchor]);

  const profileQuery = useProfile();
  const integration = useSyncDetail("intervals_icu");
  const syncJob = useSyncJob("intervals_icu");
  const activities = useActivities(range.from, range.to);
  const events = useCalendarEvents(range.from, range.to);
  const wellnessDay = resolved && editingDate ? editingDate : "";
  const wellness = useWellness(wellnessDay, wellnessDay);

  const scaleRange = useMemo(() => monthScaleRangeOf(today), [today]);
  const scaleActivities = useActivities(
    view === "month" && resolved ? scaleRange.from : "",
    view === "month" && resolved ? scaleRange.to : "",
  );
  const [postingSync, setPostingSync] = useState(false);

  const reloadAll = useCallback(() => {
    activities.reload();
    events.reload();
    if (editingDate) wellness.reload();
    void invalidateDataCards(mutate, "intervals_icu");
    profileQuery.reload();
  }, [activities, events, editingDate, wellness, mutate, profileQuery]);

  const seenRunning = useRef<string | null>(null);
  const jobRunning = isJobActive(syncJob.job);
  useEffect(() => {
    if (!syncJob.job) return;
    if (jobRunning) {
      seenRunning.current = syncJob.job.id;
      return;
    }
    if (seenRunning.current === syncJob.job.id) {
      seenRunning.current = null;
      if (syncJob.job.status === "success") reloadAll();
    }
  }, [syncJob.job, jobRunning, reloadAll]);

  const startSync = async () => {
    setPostingSync(true);
    try {
      await apiFetch<{ id: string }>("/integrations/intervals_icu/sync", { method: "POST" });
      await syncJob.reload();
    } finally {
      setPostingSync(false);
    }
  };

  const scopedActivities = useMemo(
    () =>
      activities.data.filter((a) =>
        family !== "all" ? getSportConfig(a.sport).family === family : isProductSport(a.sport),
      ),
    [activities.data, family],
  );
  const scopedEvents = useMemo(
    () =>
      events.events.filter((e) => {
        if (e.status === "deleted") return false;
        const cat = eventFamily(e);
        return cat === "all" || (family === "all" ? cat === "running" || cat === "strength" : cat === family);
      }),
    [events.events, family],
  );
  const periodRange = useMemo(
    () => (view === "month" && resolved ? monthRangeOf(anchor.slice(0, 7)) : range),
    [view, resolved, anchor, range],
  );
  const model = useMemo(
    () =>
      buildWeekModel({
        activities: scopedActivities,
        events: scopedEvents,
        timezone,
        from: periodRange.from,
        to: periodRange.to,
        today,
        family,
        includeEmptyDays: view === "week",
      }),
    [scopedActivities, scopedEvents, timezone, periodRange, today, family, view],
  );
  const isCurrentPeriod =
    view === "week"
      ? displayWeek.from <= today && today <= displayWeek.to
      : displayAnchor.slice(0, 7) === today.slice(0, 7);
  const periodTitle =
    view === "week"
      ? `${isCurrentPeriod ? "本周" : "该周"} · ${periodLabel(displayWeek.from, displayWeek.to)}`
      : monthLabel(displayAnchor.slice(0, 7));

  const latestActivityDay = activities.data[0]?.start_time?.slice(0, 10) ?? null;
  const asOf = integration.data?.last_sync?.slice(0, 10) ?? latestActivityDay;
  const connection: ConnectionState = integration.error
    ? "error"
    : integration.loading || !integration.data
      ? "loading"
      : integration.data.status === "connected"
        ? "connected"
        : "disconnected";

  return {
    resolved,
    timezone,
    today,
    anchor,
    displayWeek,
    profileQuery,
    integration,
    activities,
    events,
    wellness,
    scopedActivities,
    scopedEvents,
    scaleActivities,
    model,
    isCurrentPeriod,
    periodTitle,
    connection,
    syncCaption: freshnessCaption(asOf, connection),
    syncing: postingSync || jobRunning,
    hasData: hasHistory({
      asOf,
      activityCount: scopedActivities.length,
      wellnessCount: wellness.data.length,
    }),
    reloadAll,
    startSync,
    regeneratePlanDeps: () => invalidatePlanDependents(mutate),
  };
}
