import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { HomeSummary } from "../core/types";
import { normalizeHomeSummary } from "../core/api-normalize";
import { clearAllCache, listPendingMutations, readCache } from "../storage/db";
import {
  clearMemoryCache,
  fetchWithCache,
  flushPendingMutations,
  logoutAccount,
  MobileApiError,
} from "../services/api-client";
import { checkForAppUpdate } from "../services/apk-updater";
import type { UpdateCheckResult } from "../core/updater";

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
  readonly refresh: (opts?: RefreshOptions) => Promise<void>;
  readonly checkUpdateSilent: () => Promise<void>;
  readonly setAuthRequired: (v: boolean) => void;
  readonly signOut: () => Promise<void>;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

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

  const refresh = useCallback(async (opts: RefreshOptions = {}) => {
    const silent = opts.silent ?? false;
    const force = opts.force ?? !silent;
    if (!silent) setRefreshing(true);
    setError(null);
    try {
      await flushPendingMutations();
      if (force) clearMemoryCache();
      const result = await fetchWithCache<HomeSummary>("home_summary", "/home/summary", {
        forceNetwork: force,
      });
      setSummary(normalizeHomeSummary(result.data));
      setFromCache(result.fromCache);
      setLastUpdatedAt(result.updatedAt);
      setRevision((r) => r + 1);
      setAuthRequired(false);
    } catch (err) {
      if (err instanceof MobileApiError && err.status === 401) {
        setAuthRequired(true);
      } else if (!silent) {
        setError(err instanceof Error ? err.message : "同步失败，请稍后重试");
      }
    } finally {
      const pending = await listPendingMutations().catch(() => []);
      setPendingCount(pending.length);
      setLoading(false);
      if (!silent) setRefreshing(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    await logoutAccount();
    await clearAllCache().catch(() => undefined);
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
    void (async () => {
      const cached = await readCache<HomeSummary>("home_summary").catch(() => null);
      if (active && cached) {
        setSummary(normalizeHomeSummary(cached.data));
        setFromCache(true);
        setLastUpdatedAt(cached.updatedAt);
        setLoading(false);
      }
      // Silent background refresh on startup: never triggers pull-to-refresh or dual spinners.
      await refresh({ silent: true, force: true });
    })();
    const updateTimer = setTimeout(() => {
      void checkUpdateSilent();
    }, 1500);
    return () => {
      active = false;
      clearTimeout(updateTimer);
    };
  }, [refresh, checkUpdateSilent]);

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
