import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";
import type { HomeSummary } from "../core/types";
import { normalizeHomeSummary } from "../core/api-normalize";
import { addDaysIso, localTodayIso } from "../core/format";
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
import { syncHealthConnectSilently } from "../services/health-connect";
import { checkForAppUpdate } from "../services/apk-updater";
import type { UpdateCheckResult } from "../core/updater";

export interface SyncAllResult {
  readonly hcSyncedDays: number;
  readonly hcSleepDays: number;
  readonly icuQueued: boolean;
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
  readonly fromCache: boolean;
  readonly lastUpdatedAt: number | null;
  readonly revision: number;
  readonly pendingCount: number;
  readonly authRequired: boolean;
  readonly error: string | null;
  readonly updateInfo: UpdateCheckResult | null;
  readonly refresh: (opts?: RefreshOptions) => Promise<boolean>;
  readonly syncAllSources: () => Promise<SyncAllResult>;
  readonly checkUpdateSilent: () => Promise<void>;
  readonly setAuthRequired: (v: boolean) => void;
  readonly signOut: () => Promise<void>;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);
const BOOT_WATCHDOG_MS = 12_000;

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
  const [summary, setSummary] = useState<HomeSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [revision, setRevision] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [authRequired, setAuthRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const hasHydratedRef = useRef(false);
  const lastErrorRef = useRef<string | null>(null);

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
    lastAutoHcSyncRef.current = Date.now();
    const [hcRes, icuOk] = await Promise.all([
      syncHealthConnectSilently(14).catch(() => null),
      apiJson("/integrations/intervals_icu/sync", { method: "POST" })
        .then(() => true)
        .catch(() => false),
    ]);
    const refreshOk = await refresh({ silent: true, force: true });
    return {
      hcSyncedDays: hcRes?.synced_days ?? 0,
      hcSleepDays: hcRes?.sleep_days ?? 0,
      icuQueued: icuOk,
      refreshOk,
      errorMessage: refreshOk ? null : lastErrorRef.current,
    };
  }, [refresh]);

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
    await logoutAccount();
    await clearAllCache().catch(() => undefined);
    hasHydratedRef.current = false;
    setSummary(null);
    setFromCache(false);
    setLastUpdatedAt(null);
    setPendingCount(0);
    setError(null);
    setAuthRequired(true);
  }, []);

  const checkUpdateSilent = useCallback(async () => {
    try {
      const res = await checkForAppUpdate();
      setUpdateInfo(res);
    } catch {
      // Non-blocking background update check.
    }
  }, []);

  useEffect(() => {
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
      clearTimeout(watchdog);
      clearTimeout(updateTimer);
      if (prewarmTimer) clearTimeout(prewarmTimer);
    };
  }, [refresh, checkUpdateSilent, runSilentHcAutoSync]);

  const value = useMemo<AppDataContextValue>(
    () => ({
      summary,
      loading,
      refreshing,
      fromCache,
      lastUpdatedAt,
      revision,
      pendingCount,
      authRequired,
      error,
      updateInfo,
      refresh,
      syncAllSources,
      checkUpdateSilent,
      setAuthRequired,
      signOut,
    }),
    [
      summary,
      loading,
      refreshing,
      fromCache,
      lastUpdatedAt,
      revision,
      pendingCount,
      authRequired,
      error,
      updateInfo,
      refresh,
      syncAllSources,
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
