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

export class MobileApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "MobileApiError";
  }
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
  const baseUrl = await getApiBaseUrl();
  const cookie = await getAuthCookie();
  const url = `${baseUrl}/api/v1${path.startsWith("/") ? path : `/${path}`}`;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    ...(init.headers as Record<string, string> | undefined),
  };
  if (cookie) {
    headers.Cookie = cookie;
  }

  const response = await fetch(url, {
    ...init,
    headers,
    credentials: "include",
  });

  const nextCookie = extractCookies(response, cookie);
  if (nextCookie && nextCookie !== cookie) {
    await setAuthCookie(nextCookie);
  }

  if (response.status === 401 && allowRefresh && !path.startsWith("/auth/")) {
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
  await apiJson("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: email.trim(), password }),
  });
  await setSavedEmail(email.trim());
}

export async function logoutAccount(): Promise<void> {
  try {
    await rawRequest("/auth/logout", { method: "POST" }, false);
  } finally {
    await setAuthCookie(null);
  }
}

export async function fetchWithCache<T>(
  cacheKey: string,
  path: string,
): Promise<{ data: T; fromCache: boolean; updatedAt: number }> {
  try {
    const fresh = await apiJson<T>(path);
    await writeCache(cacheKey, fresh);
    return { data: fresh, fromCache: false, updatedAt: Date.now() };
  } catch (error) {
    const cached = await readCache<T>(cacheKey);
    if (cached) {
      return { data: cached.data, fromCache: true, updatedAt: cached.updatedAt };
    }
    throw error;
  }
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
  const pending = await listPendingMutations();
  let flushed = 0;
  for (const item of pending) {
    try {
      await apiJson(item.endpoint, {
        method: item.method,
        body: item.body,
      });
      await removeMutation(item.id);
      flushed += 1;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await markMutationError(item.id, msg);
    }
  }
  const rest = await listPendingMutations();
  return { flushed, remaining: rest.length };
}
