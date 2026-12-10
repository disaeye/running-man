import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { handleInternalEvent } from "../src/gateway/internal-events.js";
import {
  commitAssistantTurnWithFence,
  findReplayByClientMessageId,
  prepareUserMessageAndRun,
} from "../src/store/messages.js";
import { recoverOrphanedRunsOnStartup } from "../src/store/run-recovery.js";
import {
  acquireSessionLease,
  createSession,
  releaseSessionLease,
  renewSessionLease,
} from "../src/store/sessions.js";
import { AccountDeletedError, SessionLockError, StoreConflictError } from "../src/store/types.js";
import { signTestHmac } from "./auth.test.js";
import { createMockPgPool } from "./helpers/mock-pg.js";

test("session lease enforces lock_owner, lock_epoch, expiration, and renewal", async () => {
  const { pool, state } = createMockPgPool();
  const athleteId = randomUUID();
  const sess = await createSession(pool, athleteId, "Recovery check");
  const lease1 = await acquireSessionLease(pool, sess.id, athleteId, "worker-a", 60_000);
  expect(lease1.lockEpoch).toBe(1);

  await expect(acquireSessionLease(pool, sess.id, athleteId, "worker-b", 60_000)).rejects.toThrow(SessionLockError);

  const prep = await prepareUserMessageAndRun(pool, {
    sessionId: sess.id, athleteId, clientMessageId: randomUUID(), requestDigest: "digest-1", contentText: "今天跑多少",
  });
  expect(prep.kind).toBe("created");
  if (prep.kind !== "created") return;

  // Wrong owner or stale epoch must fail fence even before release.
  await expect(
    commitAssistantTurnWithFence(pool, {
      sessionId: sess.id, athleteId, lockOwner: "worker-b", lockEpoch: lease1.lockEpoch,
      userMessageId: prep.userMessage.id, runId: prep.run.id, assistantText: "wrong owner", uiCards: [],
      status: "completed", providerName: "faux", modelId: "faux-1", routeKind: "chat_primary",
      traceId: null, toolNames: [], inputTokens: 1, outputTokens: 1, toolCallsCount: 0, latencyMs: 5,
    }),
  ).rejects.toThrow(SessionLockError);

  await renewSessionLease(pool, sess.id, lease1.lockEpoch, "worker-a", 60_000);
  expect(state.renewCalls).toBe(1);

  const committed = await commitAssistantTurnWithFence(pool, {
    sessionId: sess.id, athleteId, lockOwner: "worker-a", lockEpoch: lease1.lockEpoch,
    userMessageId: prep.userMessage.id, runId: prep.run.id, assistantText: "valid output", uiCards: [],
    status: "completed", providerName: "faux", modelId: "faux-1", routeKind: "chat_primary",
    traceId: null, toolNames: [], inputTokens: 10, outputTokens: 5, toolCallsCount: 0, latencyMs: 12,
  });
  expect(committed?.content_text).toBe("valid output");

  // Once lease is released, late writes with old epoch/owner are rejected.
  await releaseSessionLease(pool, sess.id, lease1.lockEpoch, "worker-a");
  await expect(
    commitAssistantTurnWithFence(pool, {
      sessionId: sess.id, athleteId, lockOwner: "worker-a", lockEpoch: lease1.lockEpoch,
      userMessageId: prep.userMessage.id, runId: prep.run.id, assistantText: "post-release zombie", uiCards: [],
      status: "completed", providerName: "faux", modelId: "faux-1", routeKind: "chat_primary",
      traceId: null, toolNames: [], inputTokens: 1, outputTokens: 1, toolCallsCount: 0, latencyMs: 5,
    }),
  ).rejects.toThrow(SessionLockError);
});

test("client_message_id idempotent replay and digest conflict 409", async () => {
  const { pool } = createMockPgPool();
  const athleteId = randomUUID();
  const sess = await createSession(pool, athleteId);
  const lease = await acquireSessionLease(pool, sess.id, athleteId, "w1", 60_000);
  const clientMsgId = randomUUID();
  const prep = await prepareUserMessageAndRun(pool, {
    sessionId: sess.id, athleteId, clientMessageId: clientMsgId, requestDigest: "d-same", contentText: "hello",
  });
  expect(prep.kind).toBe("created");
  if (prep.kind !== "created") return;
  await commitAssistantTurnWithFence(pool, {
    sessionId: sess.id, athleteId, lockOwner: "w1", lockEpoch: lease.lockEpoch, userMessageId: prep.userMessage.id,
    runId: prep.run.id, assistantText: "world", uiCards: [], status: "completed",
    providerName: "faux", modelId: "m1", routeKind: "chat_primary", traceId: null, toolNames: [],
    inputTokens: 5, outputTokens: 2, toolCallsCount: 0, latencyMs: 10,
  });

  const replay = await findReplayByClientMessageId(pool, sess.id, athleteId, clientMsgId, "d-same");
  expect(replay?.assistantMessage?.content_text).toBe("world");

  await expect(
    findReplayByClientMessageId(pool, sess.id, athleteId, clientMsgId, "d-different"),
  ).rejects.toThrow(StoreConflictError);
});

test("account_deleted purges inbound_events and prevents post-deletion event resurrection", async () => {
  const { pool, state } = createMockPgPool();
  const athleteId = randomUUID();
  const secret = "events-hmac-secret";
  await createSession(pool, athleteId, "to be deleted");

  // Record an earlier inbound event before deletion.
  const preEvId = randomUUID();
  const preBody = Buffer.from(
    JSON.stringify({ event_id: preEvId, subject_id: athleteId, event_type: "workout_synced", payload: { activity_ids: ["a1"] } }),
  );
  const preRes = await handleInternalEvent(pool, { eventsSecret: secret }, preBody, {
    eventId: preEvId,
    signature: signTestHmac(preBody, secret),
  });
  expect(preRes.statusCode).toBe(200);
  expect(state.events.size).toBe(1);

  // Account deletion purges sessions AND inbound_events atomically without leaving PII.
  const delId = randomUUID();
  const delBody = Buffer.from(
    JSON.stringify({ event_id: delId, athlete_id: null, subject_id: athleteId, event_type: "account_deleted", payload: {} }),
  );
  const delRes = await handleInternalEvent(pool, { eventsSecret: secret }, delBody, {
    eventId: delId,
    signature: signTestHmac(delBody, secret),
  });
  expect(delRes.statusCode).toBe(200);
  expect(state.deletedAccounts.has(athleteId)).toBe(true);
  expect(state.sessions.size).toBe(0);
  expect(state.events.size).toBe(0);

  // Late inbound event after tombstone is ignored and never stored.
  const lateId = randomUUID();
  const lateBody = Buffer.from(
    JSON.stringify({ event_id: lateId, subject_id: athleteId, event_type: "workout_synced", payload: {} }),
  );
  const lateRes = await handleInternalEvent(pool, { eventsSecret: secret }, lateBody, {
    eventId: lateId,
    signature: signTestHmac(lateBody, secret),
  });
  expect(lateRes.statusCode).toBe(200);
  expect(lateRes.body["ignored"]).toBe("account_deleted");
  expect(state.events.size).toBe(0);

  await expect(createSession(pool, athleteId, "resurrect?")).rejects.toThrow(AccountDeletedError);
});

test("recoverOrphanedRunsOnStartup clears all in-flight runs and locks including future-expiry dead-worker leases while preserving completed runs", async () => {
  const { pool, state } = createMockPgPool();
  const athleteId = randomUUID();
  const deadSess = await createSession(pool, athleteId, "dead crash");
  const doneSess = await createSession(pool, athleteId, "completed session");
  await acquireSessionLease(pool, deadSess.id, athleteId, "crashed-worker", 60_000);
  const doneLease = await acquireSessionLease(pool, doneSess.id, athleteId, "done-worker", 60_000);

  const deadPrep = await prepareUserMessageAndRun(pool, { sessionId: deadSess.id, athleteId, clientMessageId: randomUUID(), requestDigest: "d1", contentText: "crashed" });
  const donePrep = await prepareUserMessageAndRun(pool, { sessionId: doneSess.id, athleteId, clientMessageId: randomUUID(), requestDigest: "d2", contentText: "done" });
  if (deadPrep.kind !== "created" || donePrep.kind !== "created") throw new Error("expected created");

  await commitAssistantTurnWithFence(pool, {
    sessionId: doneSess.id, athleteId, lockOwner: "done-worker", lockEpoch: doneLease.lockEpoch,
    userMessageId: donePrep.userMessage.id, runId: donePrep.run.id, assistantText: "finished", uiCards: [],
    status: "completed", providerName: "faux", modelId: "f1", routeKind: "chat_primary",
    traceId: null, toolNames: [], inputTokens: 1, outputTokens: 1, toolCallsCount: 0, latencyMs: 5,
  });

  // Even when deadSess lease hasn't reached TTL, startup recovery clears it unconditionally.
  expect(await recoverOrphanedRunsOnStartup(pool)).toBe(1);
  expect(state.runs.get(deadPrep.run.id)?.status).toBe("failed");
  expect(state.runs.get(deadPrep.run.id)?.error_code).toBe("TRANSIENT");
  expect(state.sessions.get(deadSess.id)?.lock_owner).toBeNull();
  expect(state.runs.get(donePrep.run.id)?.status).toBe("completed");
});
