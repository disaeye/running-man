import type pg from "pg";
import { z } from "zod";
import {
  createUserMemory,
  deleteUserMemory,
  listUserMemories,
  updateUserMemory,
} from "../store/memories.js";
import { getUserPreferences, upsertUserPreferences } from "../store/preferences.js";
import type { HttpJsonResponse } from "./admin.js";
import { parseAdminBody } from "./admin-schemas.js";

const PreferencesPatchSchema = z.object({
  agent_tone: z.enum(["analytical", "concise", "encouraging"]).optional(),
  extra_constraints: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  expected_version: z.number().int().nonnegative().optional(),
});

const CreateMemorySchema = z.object({
  memory_type: z.enum(["standing_profile", "experience_note"]).default("experience_note"),
  category: z.enum(["general", "injury_history", "training_preference", "recovery_pattern", "race_goal"]).default("general"),
  content: z.string().trim().min(2).max(1000),
});

const UpdateMemorySchema = z.object({
  content: z.string().trim().min(2).max(1000).optional(),
  category: z.enum(["general", "injury_history", "training_preference", "recovery_pattern", "race_goal"]).optional(),
  status: z.enum(["active", "proposed", "archived"]).optional(),
  expected_version: z.number().int().positive().optional(),
});

const MEMORY_ITEM_RE = /^memories\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

async function handlePreferences(pool: pg.Pool, method: string, rawBody: Buffer, athleteId: string): Promise<HttpJsonResponse | null> {
  if (method === "GET") return { statusCode: 200, body: await getUserPreferences(pool, athleteId) };
  if (method !== "PATCH") return null;
  const p = parseAdminBody(PreferencesPatchSchema, rawBody);
  const updated = await upsertUserPreferences(pool, athleteId, {
    ...(p.agent_tone !== undefined ? { agent_tone: p.agent_tone } : {}),
    ...(p.extra_constraints !== undefined ? { extra_constraints: p.extra_constraints } : {}),
    ...(p.expected_version !== undefined ? { expectedVersion: p.expected_version } : {}),
  });
  return { statusCode: 200, body: updated };
}

async function handleMemoryItem(
  pool: pg.Pool,
  method: string,
  memoryId: string,
  rawBody: Buffer,
  athleteId: string,
): Promise<HttpJsonResponse | null> {
  if (method === "DELETE") {
    await deleteUserMemory(pool, athleteId, memoryId);
    return { statusCode: 200, body: { deleted: true, id: memoryId } };
  }
  if (method !== "PATCH") return null;
  const p = parseAdminBody(UpdateMemorySchema, rawBody);
  const updated = await updateUserMemory(pool, athleteId, memoryId, {
    ...(p.content !== undefined ? { content: p.content } : {}),
    ...(p.category !== undefined ? { category: p.category } : {}),
    ...(p.status !== undefined ? { status: p.status } : {}),
    ...(p.expected_version !== undefined ? { expectedVersion: p.expected_version } : {}),
  });
  return { statusCode: 200, body: { memory: updated } };
}

export async function dispatchMemoryRoute(
  pool: pg.Pool,
  method: string,
  path: string,
  rawBody: Buffer,
  athleteId: string,
): Promise<HttpJsonResponse | null> {
  if (path === "preferences") return handlePreferences(pool, method, rawBody, athleteId);
  if (path === "memories" && method === "GET") {
    return { statusCode: 200, body: { memories: await listUserMemories(pool, athleteId) } };
  }
  if (path === "memories" && method === "POST") {
    const input = parseAdminBody(CreateMemorySchema, rawBody);
    const created = await createUserMemory(pool, {
      athleteId,
      memoryType: input.memory_type,
      category: input.category,
      content: input.content,
      author: "user",
      status: "active",
    });
    return { statusCode: 201, body: { memory: created } };
  }
  const match = MEMORY_ITEM_RE.exec(path);
  if (match?.[1]) return handleMemoryItem(pool, method, match[1], rawBody, athleteId);
  return null;
}
