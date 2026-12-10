import type pg from "pg";
import {
  createUserMemory,
  listUserMemories,
  updateAgentExperienceNote,
  upsertMemoryVector,
  type MemoryCategory,
  type MemoryType,
  type UserMemoryRecord,
} from "../store/memories.js";
import { getSessionMessages } from "../store/sessions.js";
import { isAccountDeleted } from "../store/tombstone.js";
import type { MessageRecord } from "../store/types.js";

export interface ExtractedMemoryProposal {
  readonly memoryType: MemoryType;
  readonly category: MemoryCategory;
  readonly content: string;
}

export interface MemoryExtractorDeps {
  readonly pool: pg.Pool;
  readonly extractCandidates?: (input: {
    readonly messages: ReadonlyArray<MessageRecord>;
    readonly existing: ReadonlyArray<UserMemoryRecord>;
  }) => Promise<ReadonlyArray<ExtractedMemoryProposal>>;
  readonly embedMemory?: (text: string) => Promise<{
    readonly providerId: string | null;
    readonly modelId: string;
    readonly embedding: ReadonlyArray<number>;
  } | null>;
}

export interface ExtractMemoriesResult {
  readonly proposedProfiles: number;
  readonly createdNotes: number;
  readonly updatedNotes: number;
  readonly skipped: number;
}

const STANDING_PROFILE_RE = /偏好|请记住|以后请|始终|不要安排|不能做|伤病史|旧伤|knee pain|injury history|prefer/i;
const EXPERIENCE_NOTE_RE = /周跑量|半马|全马|恢复较慢|睡眠不足|容易疲劳|赛前|心率偏高|marathon|recovery/i;

function heuristicExtract(messages: ReadonlyArray<MessageRecord>): ExtractedMemoryProposal[] {
  const proposals: ExtractedMemoryProposal[] = [];
  for (const msg of messages) {
    if (msg.role !== "user" || msg.status !== "committed") continue;
    const text = msg.content_text.trim().slice(0, 220);
    if (text.length < 8) continue;
    if (STANDING_PROFILE_RE.test(text)) {
      proposals.push({
        memoryType: "standing_profile",
        category: /伤|knee|injury/i.test(text) ? "injury_history" : "training_preference",
        content: text,
      });
    } else if (EXPERIENCE_NOTE_RE.test(text)) {
      proposals.push({
        memoryType: "experience_note",
        category: /半马|全马|赛|marathon/i.test(text) ? "race_goal" : "recovery_pattern",
        content: text,
      });
    }
  }
  return proposals.slice(-4);
}

function normalizeText(raw: string): string {
  return raw.toLowerCase().replace(/\s+/g, " ").trim();
}

function findMatchingExisting(
  candidate: ExtractedMemoryProposal,
  existing: ReadonlyArray<UserMemoryRecord>,
): UserMemoryRecord | undefined {
  const norm = normalizeText(candidate.content);
  return existing.find(
    (item) => item.memory_type === candidate.memoryType && normalizeText(item.content) === norm,
  );
}

async function tryIndexMemoryVector(
  deps: MemoryExtractorDeps,
  memory: UserMemoryRecord,
): Promise<void> {
  if (!deps.embedMemory) return;
  try {
    const vec = await deps.embedMemory(memory.content);
    if (!vec || vec.embedding.length === 0) return;
    await upsertMemoryVector(deps.pool, {
      memoryId: memory.id,
      athleteId: memory.athlete_id,
      providerId: vec.providerId,
      modelId: vec.modelId,
      embedding: vec.embedding,
    });
  } catch {
    // Non-fatal: keyword recall via pg_trgm remains active even if embedding provider fails.
  }
}

async function persistCandidate(
  deps: MemoryExtractorDeps,
  athleteId: string,
  sessionId: string,
  candidate: ExtractedMemoryProposal,
  existing: ReadonlyArray<UserMemoryRecord>,
): Promise<"proposed" | "created" | "updated" | "skipped"> {
  const content = candidate.content.trim();
  if (content.length < 6) return "skipped";
  const matched = findMatchingExisting(candidate, existing);
  if (matched) {
    if (matched.author === "user" || matched.memory_type === "standing_profile") return "skipped";
    const changed = matched.content.trim() !== content
      && (await updateAgentExperienceNote(deps.pool, athleteId, matched.id, content));
    return changed ? "updated" : "skipped";
  }
  // I7: standing_profile suggestions are created strictly as status='proposed'; only user confirmation activates them.
  const created = await createUserMemory(deps.pool, {
    athleteId,
    memoryType: candidate.memoryType,
    category: candidate.category,
    content,
    author: "agent",
    status: candidate.memoryType === "standing_profile" ? "proposed" : "active",
    sourceSessionId: sessionId,
  });
  if (created.status === "active") await tryIndexMemoryVector(deps, created);
  return created.status === "proposed" ? "proposed" : "created";
}

export async function extractMemoriesFromTurn(
  deps: MemoryExtractorDeps,
  input: { readonly sessionId: string; readonly athleteId: string },
): Promise<ExtractMemoriesResult> {
  if (await isAccountDeleted(deps.pool, input.athleteId)) {
    return { proposedProfiles: 0, createdNotes: 0, updatedNotes: 0, skipped: 0 };
  }
  const [messages, existing] = await Promise.all([
    getSessionMessages(deps.pool, input.sessionId, input.athleteId, 40),
    listUserMemories(deps.pool, input.athleteId, { includeProposed: true, limit: 80 }),
  ]);
  const candidates = deps.extractCandidates
    ? await deps.extractCandidates({ messages, existing })
    : heuristicExtract(messages);
  if (candidates.length === 0 || (await isAccountDeleted(deps.pool, input.athleteId))) {
    return { proposedProfiles: 0, createdNotes: 0, updatedNotes: 0, skipped: 0 };
  }
  const counts = { proposedProfiles: 0, createdNotes: 0, updatedNotes: 0, skipped: 0 };
  for (const item of candidates) {
    const out = await persistCandidate(deps, input.athleteId, input.sessionId, item, existing);
    if (out === "proposed") counts.proposedProfiles += 1;
    else if (out === "created") counts.createdNotes += 1;
    else if (out === "updated") counts.updatedNotes += 1;
    else counts.skipped += 1;
  }
  return counts;
}
