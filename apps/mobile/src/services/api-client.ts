import {
  enqueueMutation,
  listPendingMutations,
  markMutationError,
  readCache,
  removeMutation,
  writeCache,
} from "../storage/db";
import { getApiBaseUrl, getAuthCookie, setAuthCookie, setSavedEmail } from "../storage/preferences";
import type { PendingMutation } from "../core/types";

const DEFAULT_TTL_MS = 120_000;
const CACHE_SCHEMA_VERSION = "v3_physio_all_";
const REQUEST_TIMEOUT_MS = 18_000;
const SYNC_TIMEOUT_MS = 60_000;
const MAX_MUTATION_RETRIES = 5;

export function versionedCacheKey(cacheKey: string): string {
  return CACHE_SCHEMA_VERSION + cacheKey;
}

export async function readVersionedCache<T>(
  cacheKey: string,
): Promise<{ data: T; updatedAt: number } | null> {
  const fresh = await readCache<T>(versionedCacheKey(cacheKey));
  if (fresh) return fresh;
  return readCache<T>(cacheKey);
}

interface MemCacheEntry {
  readonly data: unknown;
  readonly updatedAt: number;
}

const MEM_CACHE = new Map<string, MemCacheEntry>();
const IN_FLIGHT = new Map<string, Promise<{ data: unknown; fromCache: boolean; updatedAt: number }>>();

export function clearMemoryCache(): void {
  MEM_CACHE.clear();
  IN_FLIGHT.clear();
}

export class MobileApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "MobileApiError";
  }
}

function isAbortLikeError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === "AbortError" ||
    err.message === "Aborted" ||
    err.message.toLowerCase().includes("aborted")
  );
}

function extractCookies(response: Response, existing: string | null): string | null {
  const rawSetCookie = response.headers.get("set-cookie");
  if (!rawSetCookie) return existing;
  const jar = new Map<string, string>();
  if (existing) {
    for (const part of existing.split(";")) {
      const [k, ...rest] = part.trim().split("=");
      if (k && rest.length > 0) jar.set(k.trim(), rest.join("=").trim());
    }
  }
  const matches = rawSetCookie.matchAll(/(access_token|refresh_token)=([^;,\s]+)/g);
  for (const m of matches) {
    if (m[1] && m[2]) jar.set(m[1], m[2]);
  }
  if (jar.size === 0) return existing;
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

export async function rawRequest(
  path: string,
  init: RequestInit = {},
  allowRefresh = true,
): Promise<Response> {
  const [baseUrl, cookie] = await Promise.all([getApiBaseUrl(), getAuthCookie()]);
  const url = `${baseUrl}/api/v1${path.startsWith("/") ? path : `/${path}`}`;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    ...(init.headers as Record<string, string> | undefined),
  };
  if (cookie) {
    headers.Cookie = cookie;
  }

  const isLongSync = path.includes("/sync");
  const timeoutMs = isLongSync ? SYNC_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
  const controller = !init.signal && typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers,
      credentials: "include",
      signal: init.signal ?? controller?.signal,
    });
  } catch (err) {
    if (isAbortLikeError(err)) {
      throw new MobileApiError(408, "请求超时，请检查网络连接后重试");
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }

  const nextCookie = extractCookies(response, cookie);
  if (nextCookie && nextCookie !== cookie) {
    await setAuthCookie(nextCookie);
  }

  if (response.status === 401 && allowRefresh && cookie && !path.startsWith("/auth/")) {
    const refreshed = await rawRequest("/auth/refresh", { method: "POST" }, false);
    if (refreshed.ok) {
      return rawRequest(path, init, false);
    }
  }

  return response;
}

export async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await rawRequest(path, init);
  if (!response.ok) {
    let detail = `请求失败 (${response.status})`;
    try {
      const body = (await response.json()) as { detail?: string; error?: { message?: string } };
      detail = body.error?.message || body.detail || detail;
    } catch {
      // Ignore non-JSON error payloads.
    }
    throw new MobileApiError(response.status, detail);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function loginAccount(email: string, password: string): Promise<void> {
  clearMemoryCache();
  await apiJson("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: email.trim(), password }),
  });
  await setSavedEmail(email.trim());
}

export async function logoutAccount(): Promise<void> {
  clearMemoryCache();
  try {
    await rawRequest("/auth/logout", { method: "POST" }, false);
  } finally {
    await setAuthCookie(null);
  }
}

export interface FetchCacheOptions<T = unknown> {
  readonly forceNetwork?: boolean;
  readonly ttlMs?: number;
  readonly onUpdate?: (fresh: T) => void;
}

function startNetworkFetch<T>(
  cacheKey: string,
  path: string,
  onUpdate?: (fresh: T) => void,
): Promise<{ data: T; fromCache: boolean; updatedAt: number }> {
  const key = versionedCacheKey(cacheKey);
  const existing = IN_FLIGHT.get(key);
  if (existing) {
    if (onUpdate) {
      void existing.then((res) => onUpdate(res.data as T)).catch(() => undefined);
    }
    return existing as Promise<{ data: T; fromCache: boolean; updatedAt: number }>;
  }

  const req = (async () => {
    try {
      const fresh = await apiJson<T>(path);
      const ts = Date.now();
      MEM_CACHE.set(key, { data: fresh, updatedAt: ts });
      void writeCache(key, fresh).catch(() => undefined);
      onUpdate?.(fresh);
      return { data: fresh, fromCache: false, updatedAt: ts };
    } catch (error) {
      const mem = MEM_CACHE.get(key);
      if (mem) {
        return { data: mem.data as T, fromCache: true, updatedAt: mem.updatedAt };
      }
      const cached = await readCache<T>(key).catch(() => null);
      if (cached) {
        MEM_CACHE.set(key, { data: cached.data, updatedAt: cached.updatedAt });
        return { data: cached.data, fromCache: true, updatedAt: cached.updatedAt };
      }
      throw error;
    } finally {
      IN_FLIGHT.delete(key);
    }
  })();

  IN_FLIGHT.set(key, req);
  return req;
}

export async function fetchWithCache<T>(
  cacheKey: string,
  path: string,
  options: FetchCacheOptions<T> = {},
): Promise<{ data: T; fromCache: boolean; updatedAt: number }> {
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const now = Date.now();
  const key = versionedCacheKey(cacheKey);

  if (!options.forceNetwork) {
    const hit = MEM_CACHE.get(key);
    if (hit) {
      if (now - hit.updatedAt < ttlMs) {
        return { data: hit.data as T, fromCache: false, updatedAt: hit.updatedAt };
      }
      // Stale-while-revalidate: return memory snapshot immediately and refresh silently.
      void startNetworkFetch<T>(cacheKey, path, options.onUpdate).catch(() => undefined);
      return { data: hit.data as T, fromCache: true, updatedAt: hit.updatedAt };
    }

    // Cold memory cache: read local SQLite first so page opens are instant without blocking spinners.
    const cached = await readCache<T>(key).catch(() => null);
    if (cached) {
      MEM_CACHE.set(key, { data: cached.data, updatedAt: cached.updatedAt });
      if (now - cached.updatedAt >= ttlMs) {
        void startNetworkFetch<T>(cacheKey, path, options.onUpdate).catch(() => undefined);
      }
      return { data: cached.data, fromCache: true, updatedAt: cached.updatedAt };
    }
  }

  return startNetworkFetch<T>(cacheKey, path, options.onUpdate);
}

export async function mutateOrQueue(
  method: PendingMutation["method"],
  endpoint: string,
  body?: unknown,
): Promise<{ queued: boolean }> {
  try {
    await apiJson(endpoint, {
      method,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { queued: false };
  } catch (error) {
    if (error instanceof MobileApiError && error.status >= 400 && error.status < 500 && error.status !== 408) {
      throw error;
    }
    await enqueueMutation(method, endpoint, body ?? {});
    return { queued: true };
  }
}

export async function flushPendingMutations(): Promise<{ flushed: number; remaining: number }> {
  const pending = await listPendingMutations().catch(() => []);
  if (pending.length === 0) return { flushed: 0, remaining: 0 };
  let flushed = 0;
  for (const item of pending) {
    if (item.retry_count >= MAX_MUTATION_RETRIES) {
      await removeMutation(item.id).catch(() => undefined);
      continue;
    }
    try {
      await apiJson(item.endpoint, {
        method: item.method,
        body: item.body,
      });
      await removeMutation(item.id);
      flushed += 1;
    } catch (error) {
      if (
        error instanceof MobileApiError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 401 &&
        error.status !== 408
      ) {
        await removeMutation(item.id).catch(() => undefined);
        continue;
      }
      const msg = error instanceof Error ? error.message : String(error);
      await markMutationError(item.id, msg).catch(() => undefined);
    }
  }
  const rest = await listPendingMutations().catch(() => []);
  return { flushed, remaining: rest.length };
}
