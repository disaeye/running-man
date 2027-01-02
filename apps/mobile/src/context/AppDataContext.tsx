import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";
import type { HomeSummary } from "../core/types";
import { normalizeHomeSummary } from "../core/api-normalize";
import { addDaysIso, localTodayIso } from "../core/format";
import { isSyncJobActive, type SyncJob } from "../core/sync-progress";
import {
  formatFullSyncFeedback,
  formatHealthConnectFeedback,
  formatSyncJobCompletionFeedback,
} from "../core/sync-feedback";
import { clearAllCache, listPendingMutations } from "../storage/db";
import { getAuthCookie } from "../storage/preferences";
import {
  apiJson,
  clearMemoryCache,
  fetchWithCache,
  flushPendingMutations,
  logoutAccount,
  MobileApiError,
  readVersionedCache,
} from "../services/api-client";
import {
  syncHealthConnectSilently,
  syncHealthConnectToBackend,
  type HealthConnectSyncResult,
} from "../services/health-connect";
import { checkForAppUpdate } from "../services/apk-updater";
import type { UpdateCheckResult } from "../core/updater";
import { useToast } from "../components/motion/ToastProvider";

export interface SyncAllResult {
  readonly hcSyncedDays: number;
  readonly hcSleepDays: number;
  readonly icuQueued: boolean;
  readonly icuJobId?: string | null;
  readonly refreshOk: boolean;
  readonly errorMessage?: string | null;
}

interface RefreshOptions {
  readonly silent?: boolean;
  readonly force?: boolean;
}

interface AppDataContextValue {
  readonly summary: HomeSummary | null;
  readonly loading: boolean;
  readonly refreshing: boolean;
  readonly syncing: boolean;
  readonly activeSyncJob: SyncJob | null;
  readonly fromCache: boolean;
  readonly lastUpdatedAt: number | null;
  readonly revision: number;
  readonly pendingCount: number;
  readonly authRequired: boolean;
  readonly error: string | null;
  readonly updateInfo: UpdateCheckResult | null;
  readonly refresh: (opts?: RefreshOptions) => Promise<boolean>;
  readonly syncAllSources: () => Promise<SyncAllResult>;
  readonly startIntervalsSync: () => Promise<SyncJob | null>;
  readonly syncHealthConnect: (days?: number) => Promise<HealthConnectSyncResult | null>;
  readonly refreshActiveSyncJob: () => Promise<SyncJob | null>;
  readonly cancelActiveSyncJob: (jobId: string) => Promise<SyncJob | null>;
  readonly retryActiveSyncJob: (jobId: string) => Promise<{ retried: number; failed: number } | null>;
  readonly checkUpdateSilent: () => Promise<void>;
  readonly setAuthRequired: (v: boolean) => void;
  readonly signOut: () => Promise<void>;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);
const BOOT_WATCHDOG_MS = 12_000;
const JOB_POLL_INTERVAL_MS = 1_200;

function prewarmCoreEndpoints(todayIso: string): void {
  const actFrom = addDaysIso(todayIso, -90);
  const targets: readonly [string, string][] = [
    ["insights_zones", "/insights/zones"],
    ["athlete_thresholds", "/athletes/me/thresholds"],
    ["insights_ability_series", "/insights/ability"],
    ["activities_recent", `/activities?from=${actFrom}&to=${todayIso}`],
    [`personal_range_90_${todayIso}`, "/insights/personal-range?window_days=90"],
  ];
  for (const [key, path] of targets) {
    void fetchWithCache(key, path).catch(() => undefined);
  }
}

export function AppDataProvider({ children }: { readonly children: React.ReactNode }) {
  const { showToast } = useToast();
  const [summary, setSummary] = useState<HomeSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [localSyncing, setLocalSyncing] = useState(false);
  const [activeSyncJob, setActiveSyncJob] = useState<SyncJob | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [revision, setRevision] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [authRequired, setAuthRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);

  const hasHydratedRef = useRef(false);
  const lastErrorRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollingJobIdRef = useRef<string | null>(null);
  const localSyncingRef = useRef(false);
  const activeJobRef = useRef<SyncJob | null>(null);

  useEffect(() => {
    activeJobRef.current = activeSyncJob;
  }, [activeSyncJob]);

  const stopJobPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    pollingJobIdRef.current = null;
  }, []);

  const refresh = useCallback(async (opts: RefreshOptions = {}): Promise<boolean> => {
    const silent = opts.silent ?? false;
    const force = opts.force ?? !silent;
    if (!silent) setRefreshing(true);
    setError(null);
    lastErrorRef.current = null;
    try {
      if (force) clearMemoryCache();
      const result = await fetchWithCache<HomeSummary>("home_summary", "/home/summary", {
        forceNetwork: force,
      });
      const normalized = normalizeHomeSummary(result.data);
      setSummary(normalized);
      setFromCache(result.fromCache);
      setLastUpdatedAt(result.updatedAt);
      if (force || !silent || !hasHydratedRef.current) {
        setRevision((r) => r + 1);
      }
      hasHydratedRef.current = true;
      setAuthRequired(false);
      // Flush offline mutations in background so they never stall initial loading.
      void flushPendingMutations()
        .then((res) => setPendingCount(res.remaining))
        .catch(() => undefined);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "同步失败，请稍后重试";
      lastErrorRef.current = msg;
      if (err instanceof MobileApiError && err.status === 401) {
        setAuthRequired(true);
      } else if (!silent || !hasHydratedRef.current) {
        setError(msg);
      }
      return false;
    } finally {
      const pending = await listPendingMutations().catch(() => []);
      setPendingCount(pending.length);
      setLoading(false);
      if (!silent) setRefreshing(false);
    }
  }, []);

  const pollJob = useCallback(
    async (jobId: string) => {
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      pollingJobIdRef.current = jobId;
      try {
        const job = await apiJson<SyncJob>(`/integrations/intervals_icu/jobs/${jobId}`);
        if (!mountedRef.current) return;
        setActiveSyncJob(job);

        if (isSyncJobActive(job.status)) {
          pollTimerRef.current = setTimeout(() => {
            void pollJob(jobId);
          }, JOB_POLL_INTERVAL_MS);
          return;
        }

        pollingJobIdRef.current = null;
        await Promise.all([
          flushPendingMutations().catch(() => null),
          refresh({ silent: true, force: true }),
        ]);
        if (!mountedRef.current) return;
        const feedback = formatSyncJobCompletionFeedback(job);
        showToast(feedback.message, feedback.tone);
      } catch (err) {
        pollingJobIdRef.current = null;
        if (!mountedRef.current) return;
        showToast(err instanceof Error ? err.message : "云端同步进度拉取中断", "error");
      }
    },
    [refresh, showToast],
  );

  const startPollingIfNeeded = useCallback(
    (job: SyncJob | null) => {
      if (!job || !isSyncJobActive(job.status)) return;
      if (pollingJobIdRef.current === job.id && pollTimerRef.current) return;
      pollTimerRef.current = setTimeout(() => {
        void pollJob(job.id);
      }, JOB_POLL_INTERVAL_MS);
      pollingJobIdRef.current = job.id;
    },
    [pollJob],
  );

  const refreshActiveSyncJob = useCallback(async (): Promise<SyncJob | null> => {
    try {
      const cur = await apiJson<SyncJob | null>("/integrations/intervals_icu/jobs/current");
      if (!mountedRef.current) return null;
      if (cur) {
        setActiveSyncJob(cur);
        startPollingIfNeeded(cur);
      }
      return cur;
    } catch {
      return null;
    }
  }, [startPollingIfNeeded]);

  const lastAutoHcSyncRef = useRef<number>(0);

  const runSilentHcAutoSync = useCallback(
    async (minIntervalMs = 5 * 60 * 1000) => {
      const now = Date.now();
      if (now - lastAutoHcSyncRef.current < minIntervalMs) return null;
      lastAutoHcSyncRef.current = now;
      const res = await syncHealthConnectSilently(14).catch(() => null);
      if (res && res.synced_days > 0) {
        await refresh({ silent: true, force: true });
      }
      return res;
    },
    [refresh],
  );

  const syncAllSources = useCallback(async (): Promise<SyncAllResult> => {
    if (localSyncingRef.current) {
      showToast("正在同步中，请稍候…", "info");
      return {
        hcSyncedDays: 0,
        hcSleepDays: 0,
        icuQueued: Boolean(activeJobRef.current && isSyncJobActive(activeJobRef.current.status)),
        icuJobId: activeJobRef.current?.id ?? null,
        refreshOk: true,
        errorMessage: null,
      };
    }

    localSyncingRef.current = true;
    setLocalSyncing(true);
    lastAutoHcSyncRef.current = Date.now();

    try {
      const alreadyRunningIcu = Boolean(activeJobRef.current && isSyncJobActive(activeJobRef.current.status));
      let icuJob: SyncJob | null = alreadyRunningIcu ? activeJobRef.current : null;
      let icuError: string | null = null;

      const [hcRes] = await Promise.all([
        syncHealthConnectSilently(14).catch(() => null),
        alreadyRunningIcu
          ? Promise.resolve(null)
          : apiJson<SyncJob>("/integrations/intervals_icu/sync", {
              method: "POST",
              body: "{}",
            })
              .then((job) => {
                icuJob = job;
              })
              .catch((err: unknown) => {
                if (err instanceof MobileApiError && err.status === 404) {
                  // Intervals.icu not connected for this account; skip quietly.
                  return;
                }
                icuError = err instanceof Error ? err.message : "云端同步触发失败";
              }),
      ]);

      const icuActive = Boolean(icuJob && isSyncJobActive(icuJob.status));
      if (icuJob && mountedRef.current) {
        setActiveSyncJob(icuJob);
        if (icuActive) {
          startPollingIfNeeded(icuJob);
        }
      }

      const refreshOk = await refresh({ silent: true, force: true });
      const hcSyncedDays = hcRes?.synced_days ?? 0;
      const hcSleepDays = hcRes?.sleep_days ?? 0;

      const feedback = formatFullSyncFeedback({
        hcSyncedDays,
        hcSleepDays,
        icuJobQueued: icuActive,
        icuError,
        refreshOk,
        refreshError: refreshOk ? null : lastErrorRef.current,
      });
      if (mountedRef.current) {
        showToast(feedback.message, feedback.tone);
      }

      return {
        hcSyncedDays,
        hcSleepDays,
        icuQueued: icuActive,
        icuJobId: icuJob?.id ?? null,
        refreshOk,
        errorMessage: refreshOk ? icuError : lastErrorRef.current,
      };
    } finally {
      localSyncingRef.current = false;
      if (mountedRef.current) setLocalSyncing(false);
    }
  }, [refresh, showToast, startPollingIfNeeded]);

  const startIntervalsSync = useCallback(async (): Promise<SyncJob | null> => {
    if (activeJobRef.current && isSyncJobActive(activeJobRef.current.status)) {
      showToast("云端同步正在进行中，请稍候…", "info");
      startPollingIfNeeded(activeJobRef.current);
      return activeJobRef.current;
    }
    if (localSyncingRef.current) {
      showToast("正在同步中，请稍候…", "info");
      return null;
    }

    localSyncingRef.current = true;
    setLocalSyncing(true);
    try {
      const job = await apiJson<SyncJob>("/integrations/intervals_icu/sync", {
        method: "POST",
        body: "{}",
      });
      if (!mountedRef.current) return job;
      setActiveSyncJob(job);
      if (isSyncJobActive(job.status)) {
        showToast("云端同步进行中，完成后将自动刷新", "info");
        void pollJob(job.id);
      } else {
        await refresh({ silent: true, force: true });
        const feedback = formatSyncJobCompletionFeedback(job);
        showToast(feedback.message, feedback.tone);
      }
      return job;
    } catch (err) {
      if (mountedRef.current) {
        showToast(err instanceof Error ? err.message : "启动云端同步失败，请检查网络或连接状态", "error");
      }
      return null;
    } finally {
      localSyncingRef.current = false;
      if (mountedRef.current) setLocalSyncing(false);
    }
  }, [pollJob, refresh, showToast, startPollingIfNeeded]);

  const syncHealthConnect = useCallback(
    async (days = 14): Promise<HealthConnectSyncResult | null> => {
      if (localSyncingRef.current) {
        showToast("正在同步中，请稍候…", "info");
        return null;
      }
      localSyncingRef.current = true;
      setLocalSyncing(true);
      lastAutoHcSyncRef.current = Date.now();
      try {
        const res = await syncHealthConnectToBackend(days);
        await refresh({ silent: true, force: true });
        if (mountedRef.current) {
          const feedback = formatHealthConnectFeedback(res, days);
          showToast(feedback.message, feedback.tone);
        }
        return res;
      } catch (err) {
        if (mountedRef.current) {
          showToast(err instanceof Error ? err.message : "健康连接同步失败", "error");
        }
        return null;
      } finally {
        localSyncingRef.current = false;
        if (mountedRef.current) setLocalSyncing(false);
      }
    },
    [refresh, showToast],
  );

  const cancelActiveSyncJob = useCallback(
    async (jobId: string): Promise<SyncJob | null> => {
      try {
        const updated = await apiJson<SyncJob>(`/integrations/intervals_icu/jobs/${jobId}/cancel`, {
          method: "POST",
          body: "{}",
        });
        stopJobPolling();
        if (mountedRef.current) {
          setActiveSyncJob(updated);
          showToast("云端同步任务已取消", "info");
        }
        return updated;
      } catch (err) {
        if (mountedRef.current) {
          showToast(err instanceof Error ? err.message : "取消同步失败", "error");
        }
        return null;
      }
    },
    [showToast, stopJobPolling],
  );

  const retryActiveSyncJob = useCallback(
    async (jobId: string): Promise<{ retried: number; failed: number } | null> => {
      try {
        const res = await apiJson<{ kind?: string; retried?: number; failed?: number }>(
          `/integrations/intervals_icu/jobs/${jobId}/retry`,
          { method: "POST", body: "{}" },
        );
        await Promise.all([refresh({ silent: true, force: true }), refreshActiveSyncJob()]);
        const retried = res.retried ?? 0;
        const failed = res.failed ?? 0;
        if (mountedRef.current) {
          showToast(
            failed > 0 ? `已重试 ${retried} 项，仍有 ${failed} 项失败` : `重试完成：成功恢复 ${retried} 项`,
            failed > 0 ? "error" : "success",
          );
        }
        return { retried, failed };
      } catch (err) {
        if (mountedRef.current) {
          showToast(err instanceof Error ? err.message : "重试失败", "error");
        }
        return null;
      }
    },
    [refresh, refreshActiveSyncJob, showToast],
  );

  useEffect(() => {
    const onAppState = (next: AppStateStatus) => {
      if (next === "active" && !authRequired) {
        void runSilentHcAutoSync(5 * 60 * 1000);
      }
    };
    const sub = AppState.addEventListener("change", onAppState);
    return () => sub.remove();
  }, [authRequired, runSilentHcAutoSync]);

  const signOut = useCallback(async () => {
    stopJobPolling();
    await logoutAccount();
    await clearAllCache().catch(() => undefined);
    hasHydratedRef.current = false;
    setSummary(null);
    setActiveSyncJob(null);
    setLocalSyncing(false);
    localSyncingRef.current = false;
    setFromCache(false);
    setLastUpdatedAt(null);
    setPendingCount(0);
    setError(null);
    setAuthRequired(true);
  }, [stopJobPolling]);

  const checkUpdateSilent = useCallback(async () => {
    try {
      const res = await checkForAppUpdate();
      setUpdateInfo(res);
    } catch {
      // Non-blocking background update check.
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    let prewarmTimer: ReturnType<typeof setTimeout> | null = null;
    // Hard watchdog: never stay trapped on the boot spinner forever.
    const watchdog = setTimeout(() => {
      if (active && !hasHydratedRef.current) {
        setError((prev) => prev || "连接服务器较慢，请检查网络或重新登录");
        setLoading(false);
      }
    }, BOOT_WATCHDOG_MS);

    void (async () => {
      const [cached, cookie] = await Promise.all([
        readVersionedCache<HomeSummary>("home_summary").catch(() => null),
        getAuthCookie().catch(() => null),
      ]);
      if (active && cached) {
        const normalized = normalizeHomeSummary(cached.data);
        setSummary(normalized);
        setFromCache(true);
        setLastUpdatedAt(cached.updatedAt);
        hasHydratedRef.current = true;
        setLoading(false);
      }
      // Fresh install / signed-out device: go straight to Login in 0ms instead of hanging on 401.
      if (!cookie && !cached) {
        if (active) {
          setAuthRequired(true);
          setLoading(false);
        }
        return;
      }
      const ok = await refresh({ silent: true, force: true });
      if (active && ok) {
        void runSilentHcAutoSync(0);
        void refreshActiveSyncJob();
        prewarmTimer = setTimeout(() => {
          if (active) prewarmCoreEndpoints(localTodayIso());
        }, 400);
      }
    })();
    const updateTimer = setTimeout(() => {
      void checkUpdateSilent();
    }, 1500);
    return () => {
      active = false;
      mountedRef.current = false;
      stopJobPolling();
      clearTimeout(watchdog);
      clearTimeout(updateTimer);
      if (prewarmTimer) clearTimeout(prewarmTimer);
    };
  }, [refresh, checkUpdateSilent, runSilentHcAutoSync, refreshActiveSyncJob, stopJobPolling]);

  const syncing = localSyncing || Boolean(activeSyncJob && isSyncJobActive(activeSyncJob.status));

  const value = useMemo<AppDataContextValue>(
    () => ({
      summary,
      loading,
      refreshing,
      syncing,
      activeSyncJob,
      fromCache,
      lastUpdatedAt,
      revision,
      pendingCount,
      authRequired,
      error,
      updateInfo,
      refresh,
      syncAllSources,
      startIntervalsSync,
      syncHealthConnect,
      refreshActiveSyncJob,
      cancelActiveSyncJob,
      retryActiveSyncJob,
      checkUpdateSilent,
      setAuthRequired,
      signOut,
    }),
    [
      summary,
      loading,
      refreshing,
      syncing,
      activeSyncJob,
      fromCache,
      lastUpdatedAt,
      revision,
      pendingCount,
      authRequired,
      error,
      updateInfo,
      refresh,
      syncAllSources,
      startIntervalsSync,
      syncHealthConnect,
      refreshActiveSyncJob,
      cancelActiveSyncJob,
      retryActiveSyncJob,
      checkUpdateSilent,
      signOut,
    ],
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error("useAppData must be used inside AppDataProvider");
  return ctx;
}
