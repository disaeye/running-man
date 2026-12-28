"use client";

import type { ReactNode } from "react";
import { SWRConfig, type Cache, type Middleware, type State } from "swr";
import { swrFetcher } from "@shared/lib/swr-fetcher";

const STORAGE_KEY = "rm:swr:v1";
const PERSIST_TTL_MS = 24 * 60 * 60 * 1000;
const PERSIST_PREFIXES = [
  "/home/summary",
  "/athletes/me",
  "/goals",
  "/marathons/passport",
  "/gear/shoes",
  "/readiness",
  "/integrations",
  "/calendar/events",
  "/activities",
  "/pmc",
];

interface PersistedEnvelope {
  readonly savedAt: number;
  readonly entries: readonly [string, State<unknown, unknown>][];
}

function shouldPersistKey(key: string): boolean {
  return PERSIST_PREFIXES.some((prefix) => key.includes(prefix));
}

function createPersistentCache(): Cache<unknown> {
  const map = new Map<string, State<unknown, unknown>>();
  if (typeof window === "undefined") {
    return map;
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedEnvelope>;
      if (
        typeof parsed.savedAt === "number" &&
        Date.now() - parsed.savedAt < PERSIST_TTL_MS &&
        Array.isArray(parsed.entries)
      ) {
        for (const [k, v] of parsed.entries) {
          if (typeof k === "string" && v && typeof v === "object" && "data" in v) {
            map.set(k, { data: v.data });
          }
        }
      }
    }
  } catch {
    // Ignore storage read / JSON errors in restricted browser modes.
  }

  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    flushTimer = null;
    try {
      const entries: [string, State<unknown, unknown>][] = [];
      for (const [k, v] of map.entries()) {
        if (shouldPersistKey(k) && v?.data !== undefined) {
          entries.push([k, { data: v.data }]);
        }
      }
      const payload: PersistedEnvelope = { savedAt: Date.now(), entries };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota / private-mode write failures.
    }
  };

  window.addEventListener("pagehide", flush);

  return {
    get: (key) => map.get(key),
    set: (key, value) => {
      map.set(key, value);
      if (shouldPersistKey(key) && value?.data !== undefined && !flushTimer) {
        flushTimer = setTimeout(flush, 400);
      }
    },
    delete: (key) => {
      map.delete(key);
    },
    keys: () => map.keys(),
  };
}

const presentPreviousData: Middleware = (useSWRNext) => (key, fetcher, config) => {
  const swr = useSWRNext(key, fetcher, config);
  const rawLoading = Object.getOwnPropertyDescriptor(swr, "isLoading");
  if (!rawLoading?.get) {
    throw new Error("SWR 响应缺少 isLoading 读取器，无法应用 presentPreviousData 中间件");
  }
  const readLoading = rawLoading.get;
  Object.defineProperty(swr, "isLoading", {
    configurable: true,
    enumerable: true,
    get: () => readLoading.call(swr) && swr.data === undefined,
  });
  return swr;
};

/**
 * Global SWR configuration with lightweight localStorage snapshot persistence
 * for instant tab switches and PWA cold starts while the API wakes in the background.
 */
export function SWRProvider({ children }: { children: ReactNode }) {
  return (
    <SWRConfig
      value={{
        provider: createPersistentCache,
        fetcher: swrFetcher,
        keepPreviousData: true,
        use: [presentPreviousData],
        revalidateOnFocus: false,
        dedupingInterval: 30000,
        refreshInterval: 0,
      }}
    >
      {children}
    </SWRConfig>
  );
}
