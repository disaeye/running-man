"use client";

import { useCallback, useMemo, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { isProductSport } from "@shared/config/sport-config";
import { apiFetch } from "@shared/lib/api";
import { activityLocalDay, athleteToday, useAthleteTimezoneState } from "@shared/lib/training-day";
import { invalidateDataCards } from "@features/data/lib/invalidate-after-sync";
import type { CoachContext } from "./useCoachContext";
import { buildAthleteCorridors } from "../lib/athlete-corridors";
import type { ConnectionState } from "../lib/freshness-caption";
import { resolveTodayWorkoutState } from "../lib/home-readings";
import { resolveHomeScenario } from "../lib/home-scenario";
import {
  normalizeHomeReadings,
  normalizeIntensityPoints,
  type HomeSummaryApiResponse,
  type VdotTrendPoint,
} from "../lib/home-summary-types";
import { assessReadiness } from "../lib/readiness-presentation";
import { vdotFromThresholdPace } from "../lib/vdot-equivalence";

export type { VdotTrendPoint };

export function useAthleteHome() {
  const { mutate } = useSWRConfig();
  const { timezone, resolved } = useAthleteTimezoneState();
  const clientToday = athleteToday(timezone);
  const [syncing, setSyncing] = useState(false);

  const summary = useSWR<HomeSummaryApiResponse>(
    resolved ? ["/home/summary", clientToday] : null,
    () => apiFetch<HomeSummaryApiResponse>(`/home/summary?date=${encodeURIComponent(clientToday)}`),
  );

  const data = summary.data ?? null;
  const today = data?.today ?? clientToday;
  const thresholds = useMemo(() => data?.thresholds ?? [], [data?.thresholds]);
  const ability = data?.ability ?? null;
  const profile = data?.profile ?? null;
  const records = useMemo(() => data?.records ?? [], [data?.records]);

  const thresholdPaceS = ability?.threshold_pace_s_per_km ?? profile?.threshold_pace ?? null;
  const latestThresholdVdot = useMemo(() => {
    const last = [...thresholds].reverse().find((e) => e.threshold_pace != null);
    return last?.threshold_pace != null ? vdotFromThresholdPace(last.threshold_pace) : null;
  }, [thresholds]);
  const vdot = ability?.vdot ?? latestThresholdVdot ?? null;

  const vdotSeries: VdotTrendPoint[] = useMemo(() => {
    const pts: VdotTrendPoint[] = [];
    for (const entry of thresholds) {
      if (entry.threshold_pace == null) continue;
      const val = vdotFromThresholdPace(entry.threshold_pace);
      if (val != null) pts.push({ day: entry.effective_from.slice(0, 10), vdot: val });
    }
    const sorted = pts.sort((a, b) => a.day.localeCompare(b.day)).slice(-12);
    if (vdot != null && (sorted.length === 0 || Math.abs(sorted[sorted.length - 1]!.vdot - vdot) >= 0.1)) {
      sorted.push({ day: today, vdot });
    }
    return sorted;
  }, [thresholds, vdot, today]);

  const wellness90d = useMemo(() => data?.wellness_90d ?? [], [data?.wellness_90d]);
  const fallbackVo2max = useMemo(() => {
    const found = [...wellness90d].reverse().find((w) => w.vo2max != null);
    return found?.vo2max != null ? { value: found.vo2max, day: found.day } : null;
  }, [wellness90d]);
  const vo2maxEntry = data?.latest_vo2max ?? fallbackVo2max;
  const vo2max = vo2maxEntry?.value ?? null;
  const vo2maxObservedOn = vo2maxEntry?.day ?? null;

  const lthr = profile?.lthr ?? [...thresholds].reverse().find((e) => e.lthr != null)?.lthr ?? null;

  const pmc14 = useMemo(() => data?.pmc_14d ?? [], [data?.pmc_14d]);
  const latestPmc = useMemo(
    () =>
      pmc14.length
        ? { tsb: pmc14[pmc14.length - 1]!.tsb, acwr: pmc14[pmc14.length - 1]!.acwr }
        : null,
    [pmc14],
  );

  const readiness: CoachContext["readiness"] | null = useMemo(() => {
    const raw = data?.coach_context?.readiness;
    if (!raw) return null;
    return {
      score: raw.score,
      level: raw.level,
      factors: raw.factors,
      recommendation: raw.recommendation,
      max_intensity: raw.max_intensity,
      readings: normalizeHomeReadings(raw.readings),
    };
  }, [data?.coach_context?.readiness]);

  const assessment = useMemo(() => assessReadiness(readiness), [readiness]);
  const assessedScore = assessment.available ? (readiness?.score ?? null) : null;
  const recentLoad = data?.coach_context?.recent_load ?? null;
  const corridors = useMemo(
    () =>
      buildAthleteCorridors({
        readiness,
        wellness90d,
        latestPmc,
        recentLoad,
      }),
    [readiness, wellness90d, latestPmc, recentLoad],
  );

  const primaryGoal = useMemo(() => {
    const list = data?.goals ?? [];
    return (
      list.find((g) => g.is_primary && g.status === "active") ??
      list.find((g) => g.status === "active") ??
      null
    );
  }, [data?.goals]);

  const intensity28d = useMemo(
    () => normalizeIntensityPoints(data?.intensity_28d),
    [data?.intensity_28d],
  );

  const todayProduct = useMemo(
    () =>
      (data?.today_activities ?? []).filter(
        (a) => isProductSport(a.sport) && activityLocalDay(a.start_time, timezone) === today,
      ),
    [data?.today_activities, timezone, today],
  );
  const { todayEvent, completedToday } = useMemo(
    () => resolveTodayWorkoutState(data?.today_events ?? [], todayProduct, timezone, today),
    [data?.today_events, todayProduct, timezone, today],
  );

  const activeShoe = useMemo(
    () =>
      [...(data?.shoes ?? [])]
        .filter((s) => !s.retired_at)
        .sort((a, b) => b.mileage_m - a.mileage_m)[0] ?? null,
    [data?.shoes],
  );

  const predictedTimeS = useMemo(() => {
    const preds = data?.prediction?.predictions;
    if (!primaryGoal?.race_distance_m || !preds) return null;
    const match = preds.find((p) => Math.abs(p.distance_m - primaryGoal.race_distance_m!) <= 50);
    return match?.time_s ?? null;
  }, [primaryGoal, data?.prediction?.predictions]);

  const pendingAdjustments = useMemo(
    () => (data?.adjustments?.adjustments ?? []).filter((a) => a.status === "pending"),
    [data?.adjustments?.adjustments],
  );

  const lastActivityDay = data?.coach_context?.data_freshness?.activities?.data_as_of?.slice(0, 10) ?? null;
  const lastWellnessDay = data?.coach_context?.data_freshness?.wellness?.data_as_of?.slice(0, 10) ?? null;
  const connected = data?.integration?.connected ?? data?.integration?.status === "connected";
  const connection: ConnectionState = summary.error
    ? "error"
    : !data
      ? "loading"
      : connected
        ? "connected"
        : "disconnected";

  const hasData = Boolean(
    lastActivityDay ||
      lastWellnessDay ||
      ability?.data_available ||
      (data?.lifetime?.activity_count ?? 0) > 0 ||
      wellness90d.length > 0 ||
      records.length > 0,
  );

  const scenarioState = useMemo(
    () =>
      resolveHomeScenario({
        today,
        hasData,
        lastActivityDay,
        lastWellnessDay,
        assessedScore,
        readiness,
        decision: data?.coach_context?.recommendation ?? null,
        corridors,
        latestPmc,
        recentLoad,
        todayEvent,
        completedToday,
        activePlan: data?.active_plan ?? null,
        pendingAdjustments,
      }),
    [
      today,
      hasData,
      lastActivityDay,
      lastWellnessDay,
      assessedScore,
      readiness,
      data?.coach_context?.recommendation,
      corridors,
      latestPmc,
      recentLoad,
      todayEvent,
      completedToday,
      data?.active_plan,
      pendingAdjustments,
    ],
  );

  const reloadHome = useCallback(async () => {
    await summary.mutate();
  }, [summary]);

  const syncAction = useCallback(async () => {
    setSyncing(true);
    try {
      await apiFetch("/integrations/intervals_icu/sync", { method: "POST" });
      await invalidateDataCards(mutate, "intervals_icu");
    } finally {
      setSyncing(false);
    }
  }, [mutate]);

  const errorMessage = summary.error
    ? summary.error instanceof Error
      ? summary.error.message
      : String(summary.error)
    : null;

  return {
    today,
    loading: !resolved || summary.isLoading,
    error: errorMessage,
    hasData,
    scenarioState,
    syncing,
    connection,
    lastSync: data?.integration?.last_sync_at ?? data?.integration?.last_sync ?? null,
    profile,
    grade: data?.grade ?? null,
    ability,
    vdot,
    vdotSeries,
    thresholdPaceS,
    vo2max,
    vo2maxObservedOn,
    lthr,
    readiness,
    assessedScore,
    decision: data?.coach_context?.recommendation ?? null,
    corridors,
    pmc14,
    latestPmc,
    wellness90d,
    recentLoad,
    recentLoadTss7d: recentLoad?.d7_tss ?? null,
    recentActivities: data?.today_activities ?? [],
    intensity28d,
    todayEvent,
    completedToday,
    primaryGoal,
    predictedTimeS,
    activeShoe,
    pendingAdjustments,
    reloadHome,
    syncAction,
  };
}
