import { normalizeContext, type AssistantMessage } from "@earendil-works/pi-ai";
import type pg from "pg";
import { z } from "zod";
import { runEvalSamplerBatch } from "../capabilities/eval-sampler.js";
import { reconcileCommittingDraft, runHitlReconciliationSweep } from "../capabilities/hitl-reconciler.js";
import { runHorizonEvaluationSweep, type HorizonClient } from "../capabilities/horizon-evaluator.js";
import { runMacroPlannerJob } from "../capabilities/macro-planner.js";
import type { McpSessionHandle } from "../capabilities/mcp-client.js";
import { extractMemoriesFromTurn, type ExtractedMemoryProposal } from "../capabilities/memory-extractor.js";
import type { PlanCommitClient } from "../capabilities/plan-commit-client.js";
import { runProactiveCoachJob } from "../capabilities/proactive-coach.js";
import { compactSessionIfNeeded } from "../capabilities/session-compactor.js";
import { tryEmbedForChat } from "../runtime/embedding-client.js";
import { createProtocolStreamFn, type ModelRouterCache } from "../runtime/model-router.js";
import { expirePendingDrafts } from "../store/plan-drafts.js";
import { PgJobQueue } from "../store/queue.js";
import type { MessageRecord } from "../store/types.js";

const ExtractionArraySchema = z.object({
  items: z.array(z.object({
    memoryType: z.enum(["standing_profile", "experience_note"]),
    category: z.enum(["general", "injury_history", "training_preference", "recovery_pattern", "race_goal"]),
    content: z.string().trim().min(6).max(240),
  })).max(4),
});

function readText(msg: AssistantMessage): string {
  return msg.content
    .filter((b): b is Extract<(typeof msg.content)[number], { type: "text" }> => b.type === "text")
    .map((b) => b.text)
    .join("");
}

function buildFastExtractor(routerCache: ModelRouterCache, fakeModel: boolean) {
  return async ({ messages }: { readonly messages: ReadonlyArray<MessageRecord> }): Promise<ExtractedMemoryProposal[]> => {
    if (fakeModel) return [];
    const route = await routerCache.resolveDecisionRoute({ fallbackToPrimary: true });
    if (!route) return [];
    const transcript = messages.slice(-8).map((m) => `${m.role}: ${m.content_text.slice(0, 300)}`).join("\n");
    const ctx = normalizeContext({
      systemPrompt: 'Extract durable running/recovery facts as JSON {"items":[{"memoryType":"standing_profile"|"experience_note","category":"general"|"injury_history"|"training_preference"|"recovery_pattern"|"race_goal","content":string}]}. If none, return {"items":[]}.',
      messages: [{ role: "user", content: transcript, timestamp: Date.now() }],
    });
    const res = await createProtocolStreamFn()(route.model, ctx, { apiKey: route.binding.api_key, maxTokens: 240, signal: AbortSignal.timeout(8000) }).result();
    const match = /\{[\s\S]*\}/.exec(readText(res).trim());
    if (!match) return [];
    const parsed = ExtractionArraySchema.safeParse(JSON.parse(match[0]));
    return parsed.success ? parsed.data.items : [];
  };
}

function buildFastSummarizer(routerCache: ModelRouterCache, fakeModel: boolean) {
  return async ({ previousSummary, messages }: { readonly previousSummary: string | null; readonly messages: ReadonlyArray<MessageRecord> }): Promise<string> => {
    if (fakeModel) throw new Error("use fallback summary under fakeModel");
    const route = await routerCache.resolveChatRoute(true);
    if (!route) throw new Error("chat_fast unavailable for compaction");
    const lines = messages.map((m) => `${m.role}: ${m.content_text.slice(0, 240)}`).join("\n");
    const ctx = normalizeContext({
      systemPrompt: "Merge the previous summary and new dialogue into concise Chinese bullet points preserving confirmed facts and constraints.",
      messages: [{ role: "user", content: `Previous:\n${previousSummary ?? "(none)"}\n\nNew:\n${lines}`, timestamp: Date.now() }],
    });
    const res = await createProtocolStreamFn()(route.model, ctx, { apiKey: route.binding.api_key, maxTokens: 320, signal: AbortSignal.timeout(8000) }).result();
    return readText(res).trim();
  };
}

function buildMemoryEmbedder(routerCache: ModelRouterCache, fakeModel: boolean) {
  return async (text: string) => {
    if (fakeModel) return null;
    const binding = await routerCache.resolvePurpose("embedding");
    if (!binding || binding.protocol === "anthropic") return null;
    const embedding = await tryEmbedForChat(binding, text);
    return embedding ? { providerId: binding.provider_id, modelId: binding.model_id, embedding } : null;
  };
}

const JobPayloadSchema = z.object({ session_id: z.uuid(), athlete_id: z.uuid() });
const HitlReconcilePayloadSchema = z.object({ draft_id: z.uuid(), athlete_id: z.uuid() });
const ProactivePayloadSchema = z.object({
  athlete_id: z.uuid(),
  event_id: z.string().min(1),
  event_type: z.string().min(1),
  severity: z.string().default("info"),
  summary: z.string().default(""),
  local_hour: z.number().int().min(0).max(23).optional(),
});
const MacroPayloadSchema = z.object({
  athlete_id: z.uuid(),
  goal_id: z.uuid(),
  session_id: z.uuid(),
  weeks: z.number().int().min(1).max(12).optional(),
  start_day: z.string().optional(),
  rationale: z.string().optional(),
});
const HorizonPayloadSchema = z.object({ athlete_id: z.uuid().optional() });

export interface WorkerRuntimeInput {
  readonly pool: pg.Pool;
  readonly routerCache: ModelRouterCache;
  readonly fakeModel: boolean;
  readonly lockLeaseMs: number;
  readonly planClient?: PlanCommitClient;
  readonly horizonClient?: HorizonClient;
  readonly mcpSessionFactory?: (athleteId: string) => Promise<McpSessionHandle | null>;
}

function buildFastProactiveComposer(routerCache: ModelRouterCache, fakeModel: boolean) {
  return async (prompt: string): Promise<string | null> => {
    if (fakeModel) return null;
    const route = await routerCache.resolveChatRoute(true);
    if (!route) return null;
    const ctx = normalizeContext({ messages: [{ role: "user", content: prompt, timestamp: Date.now() }] });
    const res = await createProtocolStreamFn()(route.model, ctx, { apiKey: route.binding.api_key, maxTokens: 200, signal: AbortSignal.timeout(8000) }).result();
    return readText(res).trim() || null;
  };
}

async function runMacroWithOptionalMcp(queueInput: WorkerRuntimeInput, rawPayload: Record<string, unknown>): Promise<void> {
  const p = MacroPayloadSchema.parse(rawPayload);
  const mcp = queueInput.mcpSessionFactory ? await queueInput.mcpSessionFactory(p.athlete_id).catch(() => null) : null;
  try {
    await runMacroPlannerJob({ pool: queueInput.pool, mcpSession: mcp }, {
      athleteId: p.athlete_id, goalId: p.goal_id, sessionId: p.session_id,
      ...(p.weeks ? { weeks: p.weeks } : {}), ...(p.start_day ? { startDay: p.start_day } : {}), ...(p.rationale ? { rationale: p.rationale } : {}),
    });
  } finally {
    if (mcp) await mcp.close().catch(() => undefined);
  }
}

function createHitlReconcilerHandler(queue: PgJobQueue, input: WorkerRuntimeInput) {
  return async (payloadJson: Record<string, unknown>): Promise<void> => {
    const parsed = HitlReconcilePayloadSchema.safeParse(payloadJson);
    if (parsed.success && input.planClient) {
      await reconcileCommittingDraft({ pool: input.pool, planClient: input.planClient, jobQueue: queue }, { athleteId: parsed.data.athlete_id, draftId: parsed.data.draft_id });
      return;
    }
    if (input.planClient) {
      await runHitlReconciliationSweep({ pool: input.pool, planClient: input.planClient, jobQueue: queue });
      return;
    }
    await expirePendingDrafts(input.pool);
  };
}

function registerPhase3Handlers(queue: PgJobQueue, input: WorkerRuntimeInput): void {
  const generateCopy = buildFastProactiveComposer(input.routerCache, input.fakeModel);
  queue.register("proactive-coach", async (job) => {
    const p = ProactivePayloadSchema.parse(job.payload_json);
    await runProactiveCoachJob(
      { pool: input.pool, ...(!input.fakeModel ? { generateCopy } : {}) },
      {
        athleteId: p.athlete_id, eventId: p.event_id, eventType: p.event_type,
        severity: p.severity, summary: p.summary, ...(p.local_hour !== undefined ? { localHour: p.local_hour } : {}),
      },
    );
  });
  queue.register("horizon-evaluator", async (job) => {
    if (!input.horizonClient) return;
    const p = HorizonPayloadSchema.parse(job.payload_json);
    await runHorizonEvaluationSweep(
      { pool: input.pool, horizonClient: input.horizonClient, jobQueue: queue },
      p.athlete_id ? { athleteId: p.athlete_id } : {},
    );
  });
  queue.register("macro-planner", async (job) => { await runMacroWithOptionalMcp(input, job.payload_json); });
  queue.register("eval-sampler", async () => { await runEvalSamplerBatch({ pool: input.pool }); });
}

function registerHandlers(queue: PgJobQueue, input: WorkerRuntimeInput): void {
  const fastExtract = buildFastExtractor(input.routerCache, input.fakeModel);
  const fastSummarize = buildFastSummarizer(input.routerCache, input.fakeModel);
  const embedMemory = buildMemoryEmbedder(input.routerCache, input.fakeModel);
  const reconcile = createHitlReconcilerHandler(queue, input);
  queue.register("memory-extractor", async (job) => {
    const p = JobPayloadSchema.parse(job.payload_json);
    await extractMemoriesFromTurn({ pool: input.pool, ...(!input.fakeModel ? { extractCandidates: fastExtract, embedMemory } : {}) }, { sessionId: p.session_id, athleteId: p.athlete_id });
  });
  queue.register("session-compactor", async (job) => {
    const p = JobPayloadSchema.parse(job.payload_json);
    await compactSessionIfNeeded({ pool: input.pool, lockLeaseMs: input.lockLeaseMs, ...(!input.fakeModel ? { summarize: fastSummarize } : {}) }, { sessionId: p.session_id, athleteId: p.athlete_id });
  });
  queue.register("hitl-reconciler", async (job) => { await reconcile(job.payload_json); });
  queue.register("event-purger", async () => {
    await input.pool.query("DELETE FROM inbound_events WHERE received_at < now() - interval '30 days'");
    await input.pool.query("DELETE FROM agent_runs WHERE status IN ('completed', 'failed', 'aborted', 'blocked', 'short_circuited', 'cancelled') AND finished_at < now() - interval '30 days'");
  });
  registerPhase3Handlers(queue, input);
}

export function createAgentWorkerRuntime(input: WorkerRuntimeInput): { readonly queue: PgJobQueue } {
  const queue = new PgJobQueue(input.pool);
  registerHandlers(queue, input);
  return { queue };
}

export async function enqueuePostTurnJobs(
  queue: PgJobQueue | undefined,
  input: { readonly sessionId: string; readonly athleteId: string },
): Promise<void> {
  if (!queue) return;
  const payload = { session_id: input.sessionId, athlete_id: input.athleteId };
  await Promise.allSettled([
    queue.enqueue("memory-extractor", payload, { athleteId: input.athleteId }),
    queue.enqueue("session-compactor", payload, { athleteId: input.athleteId }),
  ]);
}
