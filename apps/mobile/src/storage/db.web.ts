import type { PendingMutation } from "../core/types";

const cacheStore = new Map<string, { payload: string; updatedAt: number }>();
let queueStore: PendingMutation[] = [];
let nextId = 1;

export async function readCache<T>(key: string): Promise<{ data: T; updatedAt: number } | null> {
  const entry = cacheStore.get(key);
  if (!entry) return null;
  try {
    return { data: JSON.parse(entry.payload) as T, updatedAt: entry.updatedAt };
  } catch {
    return null;
  }
}

export async function writeCache(key: string, data: unknown): Promise<void> {
  cacheStore.set(key, { payload: JSON.stringify(data), updatedAt: Date.now() });
}

export async function clearAllCache(): Promise<void> {
  cacheStore.clear();
}

export async function getCacheStats(): Promise<{ keys: number; lastUpdatedAt: number | null }> {
  let maxTs: number | null = null;
  for (const v of cacheStore.values()) {
    if (maxTs === null || v.updatedAt > maxTs) maxTs = v.updatedAt;
  }
  return { keys: cacheStore.size, lastUpdatedAt: maxTs };
}

export async function enqueueMutation(
  method: PendingMutation["method"],
  endpoint: string,
  body: unknown,
): Promise<void> {
  queueStore.push({
    id: nextId++,
    method,
    endpoint,
    body: JSON.stringify(body ?? {}),
    created_at: Date.now(),
    retry_count: 0,
    last_error: null,
  });
}

export async function listPendingMutations(): Promise<PendingMutation[]> {
  return [...queueStore];
}

export async function removeMutation(id: number): Promise<void> {
  queueStore = queueStore.filter((item) => item.id !== id);
}

export async function markMutationError(id: number, message: string): Promise<void> {
  queueStore = queueStore.map((item) =>
    item.id === id ? { ...item, retry_count: item.retry_count + 1, last_error: message } : item,
  );
}
