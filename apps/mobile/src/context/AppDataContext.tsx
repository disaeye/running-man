import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { HomeSummary } from "../core/types";
import { normalizeHomeSummary } from "../core/api-normalize";
import { clearAllCache, listPendingMutations, readCache } from "../storage/db";
import {
  fetchWithCache,
  flushPendingMutations,
  logoutAccount,
  MobileApiError,
} from "../services/api-client";
import { checkForAppUpdate } from "../services/apk-updater";
import type { UpdateCheckResult } from "../core/updater";

interface AppDataContextValue {
  readonly summary: HomeSummary | null;
  readonly loading: boolean;
  readonly refreshing: boolean;
  readonly fromCache: boolean;
  readonly lastUpdatedAt: number | null;
  readonly pendingCount: number;
  readonly authRequired: boolean;
  readonly error: string | null;
  readonly updateInfo: UpdateCheckResult | null;
  readonly refresh: () => Promise<void>;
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
  const [pendingCount, setPendingCount] = useState(0);
  const [authRequired, setAuthRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      await flushPendingMutations();
      const result = await fetchWithCache<HomeSummary>("home_summary", "/home/summary");
      setSummary(normalizeHomeSummary(result.data));
      setFromCache(result.fromCache);
      setLastUpdatedAt(result.updatedAt);
      setAuthRequired(false);
    } catch (err) {
      if (err instanceof MobileApiError && err.status === 401) {
        setAuthRequired(true);
      } else {
        setError(err instanceof Error ? err.message : "同步失败，请稍后重试");
      }
    } finally {
      const pending = await listPendingMutations().catch(() => []);
      setPendingCount(pending.length);
      setLoading(false);
      setRefreshing(false);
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
    void (async () => {
      const cached = await readCache<HomeSummary>("home_summary").catch(() => null);
      if (cached) {
        setSummary(cached.data);
        setFromCache(true);
        setLastUpdatedAt(cached.updatedAt);
        setLoading(false);
      }
      await refresh();
      await checkUpdateSilent();
    })();
  }, [refresh, checkUpdateSilent]);

  return (
    <AppDataContext.Provider
      value={{
        summary,
        loading,
        refreshing,
        fromCache,
        lastUpdatedAt,
        pendingCount,
        authRequired,
        error,
        updateInfo,
        refresh,
        checkUpdateSilent,
        setAuthRequired,
        signOut,
      }}
    >
      {children}
    </AppDataContext.Provider>
  );
}

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error("useAppData must be used inside AppDataProvider");
  return ctx;
}
