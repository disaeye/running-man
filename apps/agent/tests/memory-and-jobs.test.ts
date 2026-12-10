import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { extractMemoriesFromTurn } from "../src/capabilities/memory-extractor.js";
import { compactSessionIfNeeded } from "../src/capabilities/session-compactor.js";
import { loadSkillsFromDir } from "../src/capabilities/skill-loader.js";
import { loadTurnMemoryContext } from "../src/gateway/chat-turn-kb.js";
import { assembleTurnContext } from "../src/runtime/context-assembler.js";
import { ModelRouterCache } from "../src/runtime/model-router.js";
import {
  createUserMemory,
  listUserMemories,
  retrieveRelevantMemories,
  updateAgentExperienceNote,
  updateUserMemory,
  upsertMemoryVector,
} from "../src/store/memories.js";
import { getUserPreferences, upsertUserPreferences } from "../src/store/preferences.js";
import { PgJobQueue } from "../src/store/queue.js";
import { acquireSessionLease, commitSessionCompaction, createSession, getSession, getSessionMessages } from "../src/store/sessions.js";
import { purgeAccountInTx } from "../src/store/tombstone.js";
import { AccountDeletedError, SessionLockError, StoreConflictError } from "../src/store/types.js";
import { createMockPgPool } from "./helpers/mock-pg.js";

test("cross-session memory retrieval, context assembly, and time-decay scoring", async () => {
  const { pool, state } = createMockPgPool();
  const athleteId = randomUUID();
  const session = await createSession(pool, athleteId, "偏好同步");
  await upsertUserPreferences(pool, athleteId, { agent_tone: "concise", extra_constraints: ["周二不安排间歇跑"] });

  const oldNote = await createUserMemory(pool, {
    athleteId, memoryType: "experience_note", category: "recovery_pattern",
    content: "高强度间歇后次日 HRV 常低于基线", author: "agent", status: "active", sourceSessionId: session.id,
  });
  const recentNote = await createUserMemory(pool, {
    athleteId, memoryType: "experience_note", category: "recovery_pattern",
    content: "高强度间歇后次日睡眠变差", author: "agent", status: "active", sourceSessionId: session.id,
  });
  await upsertMemoryVector(pool, { memoryId: oldNote.id, athleteId, providerId: null, modelId: "m1", embedding: [1, 0, 0] });
  await upsertMemoryVector(pool, { memoryId: recentNote.id, athleteId, providerId: null, modelId: "m1", embedding: [1, 0, 0] });
  // Age oldNote by 360 days -> lower time-decayed score than recentNote.
  const aged = state.memory.memories.get(oldNote.id)!;
  state.memory.memories.set(oldNote.id, { ...aged, updated_at: new Date(Date.now() - 360 * 86_400_000).toISOString() });

  const hits = await retrieveRelevantMemories(pool, athleteId, "高强度间歇", { queryEmbedding: [1, 0, 0], modelId: "m1", topK: 2 });
  expect(hits[0]?.id).toBe(recentNote.id);
  expect(hits[0]!.score).toBeGreaterThan(hits[1]!.score);

  const memCtx = await loadTurnMemoryContext({ pool, routerCache: new ModelRouterCache(pool, ""), fakeModel: true, sessionId: session.id, athleteId, userText: "高强度间歇" });
  const skills = await loadSkillsFromDir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../skills"));
  const assembled = assembleTurnContext({
    skills, history: [], currentMessageId: randomUUID(), userText: "今天怎么练", runtimeConfig: state.runtimeConfig,
    preferences: memCtx.preferences, memories: memCtx.memories, contextSummary: "上次聊了周末长距离。",
  });
  expect(assembled.systemPrompt).toContain("表达风格=concise");
  expect(assembled.systemPrompt).toContain("周二不安排间歇跑");
  expect(assembled.systemPrompt).toContain("历史互动经验笔记");
  expect(assembled.systemPrompt).toContain("上次聊了周末长距离");
});

test("I7 and dual-write rules protect StandingProfile and user-edited memories from silent agent overwrite", async () => {
  const { pool, state } = createMockPgPool();
  const athleteId = randomUUID();
  const session = await createSession(pool, athleteId, "约束讨论");
  state.messages.push({
    id: randomUUID(), session_id: session.id, athlete_id: athleteId, role: "user",
    client_message_id: null, request_digest: null, run_id: null,
    content_text: "请记住我的偏好：每周三晚上只做核心力量训练。", ui_cards_json: [], status: "committed", created_at: new Date().toISOString(),
  });

  // Agent trying to directly write an 'active' standing_profile is forced to 'proposed' at store boundary (I7).
  const forcedProposed = await createUserMemory(pool, {
    athleteId, memoryType: "standing_profile", category: "training_preference",
    content: "每周三不跑步", author: "agent", status: "active", sourceSessionId: session.id,
  });
  expect(forcedProposed.status).toBe("proposed");

  const extracted = await extractMemoriesFromTurn({ pool }, { sessionId: session.id, athleteId });
  expect(extracted.proposedProfiles).toBe(1);
  expect((await getUserPreferences(pool, athleteId)).version).toBe(0);
  // Proposed standing profiles must NOT enter active prompt retrieval before user confirmation.
  const activeOnly = await retrieveRelevantMemories(pool, athleteId, "周三核心力量");
  expect(activeOnly).toHaveLength(0);

  // User confirms proposed standing profile -> becomes active and user-owned.
  const confirmed = await updateUserMemory(pool, athleteId, forcedProposed.id, { status: "active", expectedVersion: forcedProposed.version });
  expect(confirmed.status).toBe("active");
  expect(confirmed.author).toBe("user");
  await expect(updateUserMemory(pool, athleteId, forcedProposed.id, { content: "stale edit", expectedVersion: 1 })).rejects.toThrow(StoreConflictError);

  // Agent cannot overwrite a user-authored/user-edited experience note.
  const userNote = await createUserMemory(pool, {
    athleteId, memoryType: "experience_note", category: "general", content: "早起空腹慢跑感觉更好", author: "user",
  });
  expect(await updateAgentExperienceNote(pool, athleteId, userNote.id, "模型改写覆盖")).toBe(false);
  expect((await listUserMemories(pool, athleteId)).find((m) => m.id === userNote.id)?.content).toBe("早起空腹慢跑感觉更好");

  // Optimistic lock protects preferences too.
  const pref1 = await upsertUserPreferences(pool, athleteId, { agent_tone: "encouraging" });
  await expect(upsertUserPreferences(pool, athleteId, { agent_tone: "concise", expectedVersion: 0 })).rejects.toThrow(StoreConflictError);
  expect((await getUserPreferences(pool, athleteId)).agent_tone).toBe(pref1.agent_tone);
});

test("account deletion tombstone wipes memories/jobs and prevents resurrection across extractor and queue", async () => {
  const { pool, state } = createMockPgPool();
  const athleteId = randomUUID();
  const session = await createSession(pool, athleteId, "待销户");
  await upsertUserPreferences(pool, athleteId, { agent_tone: "concise", extra_constraints: ["忌下坡跑"] });
  const mem = await createUserMemory(pool, { athleteId, memoryType: "experience_note", category: "general", content: "恢复良好", author: "agent" });
  await upsertMemoryVector(pool, { memoryId: mem.id, athleteId, providerId: null, modelId: "m1", embedding: [0.5, 0.5] });
  const queue = new PgJobQueue(pool);
  let ranDeletedJob = false;
  queue.register("memory-extractor", () => { ranDeletedJob = true; return Promise.resolve(); });
  await queue.enqueue("memory-extractor", { session_id: session.id, athlete_id: athleteId }, { athleteId });

  const purge = await purgeAccountInTx(pool, athleteId, "evt-del-2b");
  expect(purge.tombstoned).toBe(true);
  expect(purge.deletedMemories).toBeGreaterThanOrEqual(3);
  expect(purge.deletedJobs).toBe(1);
  expect(state.memory.memories.size).toBe(0);
  expect(state.memory.preferences.size).toBe(0);
  expect(state.memory.jobs.size).toBe(0);

  await expect(createUserMemory(pool, { athleteId, memoryType: "experience_note", category: "general", content: "复活测试", author: "user" })).rejects.toThrow(AccountDeletedError);
  expect(await queue.enqueue("memory-extractor", { session_id: session.id, athlete_id: athleteId }, { athleteId })).toEqual({ queued: false, status: "deleted_account", jobId: null, alreadyPending: false });
  expect(await extractMemoriesFromTurn({ pool }, { sessionId: session.id, athleteId })).toEqual({ proposedProfiles: 0, createdNotes: 0, updatedNotes: 0, skipped: 0 });
  expect(ranDeletedJob).toBe(false);
});

test("rolling compaction summarizes without deleting messages under lock_epoch fencing and PgJobQueue handles retry/dead-letter", async () => {
  const { pool, state } = createMockPgPool();
  const athleteId = randomUUID();
  const session = await createSession(pool, athleteId, "长会话");
  for (let i = 0; i < 10; i += 1) {
    state.messages.push({
      id: randomUUID(), session_id: session.id, athlete_id: athleteId, role: i % 2 === 0 ? "user" : "assistant",
      client_message_id: null, request_digest: null, run_id: null,
      content_text: `第 ${i} 条对话记录，补充长文本用于触发阈值。${"训练数据".repeat(20)}`,
      ui_cards_json: [], status: "committed", created_at: new Date(Date.now() + i * 1000).toISOString(),
    });
  }

  const compactRes = await compactSessionIfNeeded({ pool }, { sessionId: session.id, athleteId, thresholdTokens: 100 });
  expect(compactRes.compacted).toBe(true);
  expect(compactRes.compactedCount).toBe(4);
  expect((await getSessionMessages(pool, session.id, athleteId))).toHaveLength(10);
  expect((await getSession(pool, session.id, athleteId)).last_compacted_msg_id).toBe(compactRes.lastCompactedMsgId);

  const lease = await acquireSessionLease(pool, session.id, athleteId, "owner-a", 30_000);
  await expect(
    commitSessionCompaction(pool, {
      sessionId: session.id, athleteId, lockOwner: "stale-owner", lockEpoch: lease.lockEpoch - 1,
      summaryText: "evil", lastCompactedMsgId: randomUUID(),
    }),
  ).rejects.toThrow(SessionLockError);

  // PgJobQueue retries up to max_attempts, enters dead-letter failed, and recovers via retryJob.
  const queue = new PgJobQueue(pool);
  let calls = 0;
  queue.register("flaky", () => {
    calls += 1;
    if (calls <= 2) return Promise.reject(new Error("transient glitch"));
    return Promise.resolve();
  });
  const enq = await queue.enqueue("flaky", { n: 1 }, { maxAttempts: 2 });
  expect(enq.queued).toBe(true);
  const jobId = enq.jobId!;
  expect(await queue.runNext("w1")).toBe(true);
  expect(state.memory.jobs.get(jobId)?.status).toBe("queued");
  state.memory.jobs.set(jobId, { ...state.memory.jobs.get(jobId)!, run_after: new Date(Date.now() - 1000).toISOString() });
  expect(await queue.runNext("w1")).toBe(true);
  expect(state.memory.jobs.get(jobId)?.status).toBe("failed");

  expect(await queue.retryJob(jobId)).toBe(true);
  expect(await queue.runNext("w1")).toBe(true);
  expect(state.memory.jobs.get(jobId)?.status).toBe("completed");
});
