import * as SQLite from "expo-sqlite";
import type { PendingMutation } from "../core/types";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync("running_man_v1.db");
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS kv_cache (
          key TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS mutation_queue (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          method TEXT NOT NULL,
          endpoint TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          retry_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT
        );
      `);
      return db;
    })().catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

export async function readCache<T>(key: string): Promise<{ data: T; updatedAt: number } | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ payload: string; updated_at: number }>(
    "SELECT payload, updated_at FROM kv_cache WHERE key = ?",
    [key],
  );
  if (!row) return null;
  try {
    return { data: JSON.parse(row.payload) as T, updatedAt: row.updated_at };
  } catch {
    return null;
  }
}

export async function writeCache(key: string, data: unknown): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "INSERT OR REPLACE INTO kv_cache (key, payload, updated_at) VALUES (?, ?, ?)",
    [key, JSON.stringify(data), Date.now()],
  );
}

export async function clearAllCache(): Promise<void> {
  const db = await getDb();
  await db.runAsync("DELETE FROM kv_cache");
}

export async function getCacheStats(): Promise<{ keys: number; lastUpdatedAt: number | null }> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ cnt: number; max_ts: number | null }>(
    "SELECT COUNT(*) as cnt, MAX(updated_at) as max_ts FROM kv_cache",
  );
  return { keys: row?.cnt ?? 0, lastUpdatedAt: row?.max_ts ?? null };
}

export async function enqueueMutation(
  method: PendingMutation["method"],
  endpoint: string,
  body: unknown,
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "INSERT INTO mutation_queue (method, endpoint, body, created_at, retry_count) VALUES (?, ?, ?, ?, 0)",
    [method, endpoint, JSON.stringify(body ?? {}), Date.now()],
  );
}

export async function listPendingMutations(): Promise<PendingMutation[]> {
  const db = await getDb();
  return db.getAllAsync<PendingMutation>(
    "SELECT id, method, endpoint, body, created_at, retry_count, last_error FROM mutation_queue ORDER BY id ASC",
  );
}

export async function removeMutation(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync("DELETE FROM mutation_queue WHERE id = ?", [id]);
}

export async function markMutationError(id: number, message: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE mutation_queue SET retry_count = retry_count + 1, last_error = ? WHERE id = ?",
    [message, id],
  );
}
