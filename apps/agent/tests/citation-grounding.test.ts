import { randomUUID } from "node:crypto";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { Message } from "@earendil-works/pi-ai";
import { createFauxCore, fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { expect, test } from "vitest";
import { ingestMarkdownSource } from "../src/capabilities/knowledge-ingest.js";
import type { LoadedSkill } from "../src/capabilities/skill-loader.js";
import { prepareTurnKnowledge } from "../src/gateway/chat-turn-kb.js";
import { ActiveRunRegistry, runAgentTurn } from "../src/runtime/agent-runner.js";
import {
  DEGRADED_MISSING_EVIDENCE,
  DEGRADED_UNSUPPORTED_CLAIM,
  DEGRADED_WITHDRAWN_SOURCE,
  verifyTurnCitations,
} from "../src/runtime/citation-grounding.js";
import { createSearchSportsKbTool, RecalledEvidenceCollector } from "../src/runtime/kb-tool.js";
import { ModelRouterCache } from "../src/runtime/model-router.js";
import type { ToolResultDetails } from "../src/runtime/tool-gateway.js";
import { withdrawSource } from "../src/store/knowledge.js";
import type { UiCardSpec } from "../src/store/types.js";
import { createMockPgPool } from "./helpers/mock-pg.js";

const FAUX_BINDING = {
  purpose: "chat_primary" as const, provider_id: "faux", provider_name: "faux", protocol: "openai" as const,
  base_url: "https://example.invalid", api_key: "k", model_id: "faux-model", dimensions: null, enabled: true,
};

function activeToolsFromMessages(messages: ReadonlyArray<Message>): string[] {
  const active = new Set<string>();
  for (const msg of messages) {
    if (msg.role !== "system") continue;
    for (const t of msg.toolsAdded ?? []) active.add(t.name);
    for (const t of msg.toolsRemoved ?? []) active.delete(t.name);
  }
  return [...active].sort();
}

test("sourcingRequired buffers text_delta and sources card until post-turn citation verification succeeds", async () => {
  const { pool, state } = createMockPgPool();
  await ingestMarkdownSource(
    { pool },
    {
      slug: "itb-rehab",
      title: "髂胫束综合征临床建议",
      markdown: "## 减量与臀中肌强化\n跑者出现膝盖外侧疼痛（髂胫束摩擦）时，应暂停下坡跑，并强化髋外展肌群稳定性。",
      evidenceLevel: 1,
      sportType: "running",
      topic: "rehabilitation",
      injuryTag: "it_band",
      importedBy: "admin",
    },
  );
  const chunk = [...state.knowledge.chunks.values()][0]!;
  const faux = createFauxCore({ provider: "faux", api: "openai-completions" });
  const kb = prepareTurnKnowledge({ pool, routerCache: new ModelRouterCache(pool, ""), fakeModel: true, sourcingRequired: true, userText: "膝盖外侧疼怎么训练" });
  const eventsTimeline: Array<{ type: string; at: number; detail?: string }> = [];
  let seq = 0;

  faux.setResponses([
    fauxAssistantMessage(fauxToolCall("search_sports_kb", { query: "膝盖外侧疼 髂胫束" }), { stopReason: "toolUse" }),
    fauxAssistantMessage(`针对膝盖外侧疼痛与髂胫束紧张，应先暂停下坡跑并强化髋外展肌群稳定 [kb:${chunk.chunk_id}]。`),
  ]);

  const outcome = await runAgentTurn(
    {
      sessionId: randomUUID(),
      route: { routeKind: "chat_primary", binding: FAUX_BINDING, model: faux.getModel() },
      systemPrompt: "sys",
      historyMessages: [],
      userText: "膝盖外侧疼怎么训练",
      tools: [],
      ...kb,
      initialSkillName: "sports_science_qa",
      initialSkillVersion: 1,
      budgetLimits: { maxTurns: 4, maxToolCalls: 4, maxSeconds: 30, maxCostUsd: 0.2 },
      modelOverride: faux.getModel(),
      streamFn: faux.streamSimple,
      callbacks: {
        onTextDelta: (delta) => eventsTimeline.push({ type: "text_delta", at: ++seq, detail: delta }),
        onToolStatus: (s) => eventsTimeline.push({ type: `tool:${s.status}`, at: ++seq }),
        onUiCard: (c) => eventsTimeline.push({ type: `card:${c.kind}`, at: ++seq }),
      },
    },
    new ActiveRunRegistry(),
  );

  const lastToolDone = Math.max(...eventsTimeline.filter((e) => e.type === "tool:done").map((e) => e.at));
  const firstText = Math.min(...eventsTimeline.filter((e) => e.type === "text_delta").map((e) => e.at));
  const firstCard = Math.min(...eventsTimeline.filter((e) => e.type === "card:sources").map((e) => e.at));
  expect(firstText).toBeGreaterThan(lastToolDone);
  expect(firstCard).toBeGreaterThan(lastToolDone);
  expect(outcome.uiCards.some((c) => c.kind === "sources")).toBe(true);
});

test("sourcingRequired degrades conservatively when KB has zero hits or when a cited source is withdrawn mid-turn", async () => {
  const { pool } = createMockPgPool();
  const emptyFaux = createFauxCore({ provider: "faux", api: "openai-completions" });
  emptyFaux.setResponses([fauxAssistantMessage("你可以每天吃布洛芬继续跑全马。")]);
  const missingKb = prepareTurnKnowledge({ pool, routerCache: new ModelRouterCache(pool, ""), fakeModel: true, sourcingRequired: true, userText: "膝盖疼痛康复建议" });
  const missingCards: UiCardSpec[] = [];
  const missingOut = await runAgentTurn(
    {
      sessionId: randomUUID(), route: { routeKind: "chat_primary", binding: FAUX_BINDING, model: emptyFaux.getModel() },
      systemPrompt: "sys", historyMessages: [], userText: "膝盖疼痛康复建议", tools: [], ...missingKb,
      initialSkillName: "sports_science_qa", initialSkillVersion: 1,
      budgetLimits: { maxTurns: 3, maxToolCalls: 3, maxSeconds: 30, maxCostUsd: 0.2 },
      modelOverride: emptyFaux.getModel(), streamFn: emptyFaux.streamSimple,
      callbacks: { onTextDelta: () => undefined, onToolStatus: () => undefined, onUiCard: (c) => missingCards.push(c) },
    },
    new ActiveRunRegistry(),
  );
  expect(missingOut.assistantText).toBe(DEGRADED_MISSING_EVIDENCE);
  expect(missingCards).toHaveLength(0);

  const ingested = await ingestMarkdownSource(
    { pool },
    {
      slug: "midturn-withdraw",
      title: "赛中糖原补充方案",
      markdown: "## 碳水摄入\n马拉松比赛建议每小时摄入六十克碳水化合物与适量钠。",
      evidenceLevel: 2, sportType: "running", topic: "nutrition", injuryTag: "none", importedBy: "admin",
    },
  );
  const fauxMid = createFauxCore({ provider: "faux", api: "openai-completions" });
  fauxMid.setResponses([
    fauxAssistantMessage(fauxToolCall("search_sports_kb", { query: "马拉松碳水" }), { stopReason: "toolUse" }),
    fauxAssistantMessage("比赛每小时建议补充六十克碳水化合物。"),
  ]);
  let llmCalls = 0;
  const withdrawnCards: UiCardSpec[] = [];
  const midKb = prepareTurnKnowledge({ pool, routerCache: new ModelRouterCache(pool, ""), fakeModel: true, sourcingRequired: true, userText: "马拉松怎么补碳水" });
  const withdrawnOut = await runAgentTurn(
    {
      sessionId: randomUUID(), route: { routeKind: "chat_primary", binding: FAUX_BINDING, model: fauxMid.getModel() },
      systemPrompt: "sys", historyMessages: [], userText: "马拉松怎么补碳水", tools: [], ...midKb,
      initialSkillName: "sports_science_qa", initialSkillVersion: 1,
      budgetLimits: { maxTurns: 4, maxToolCalls: 4, maxSeconds: 30, maxCostUsd: 0.2 },
      modelOverride: fauxMid.getModel(),
      streamFn: (m, c, o) => {
        llmCalls += 1;
        if (llmCalls === 2) void withdrawSource(pool, ingested.ingest.sourceId);
        return fauxMid.streamSimple(m, c, o);
      },
      callbacks: { onTextDelta: () => undefined, onToolStatus: () => undefined, onUiCard: (c) => withdrawnCards.push(c) },
    },
    new ActiveRunRegistry(),
  );
  expect(withdrawnOut.assistantText).toBe(DEGRADED_WITHDRAWN_SOURCE);
  expect(withdrawnCards).toHaveLength(0);
});

test("verifyTurnCitations rejects fabricated chunk IDs, unsupported claims, conflicts, and verifier failures", async () => {
  const { pool, state } = createMockPgPool();
  await ingestMarkdownSource(
    { pool },
    {
      slug: "zone2-base",
      title: "Zone 2 生理机理",
      markdown: "## 线粒体适应\nZone 2 低强度稳态有氧主要刺激慢肌纤维线粒体密度提升与脂肪氧化能力。",
      evidenceLevel: 1, sportType: "running", topic: "endurance_physiology", injuryTag: "none", importedBy: "admin",
    },
  );
  const chunk = [...state.knowledge.chunks.values()][0]!;
  const hit = {
    chunkId: chunk.chunk_id, sourceId: chunk.source_id, sourceTitle: "Zone 2 生理机理", sourceSlug: "zone2-base",
    sectionPath: chunk.section_path, content: chunk.content, sportType: "running", topic: "endurance_physiology",
    injuryTag: "none", evidenceLevel: 1, doi: "", url: "", vectorScore: 0.8, keywordScore: 0.5, fusedScore: 0.71,
  };

  const fabricated = await verifyTurnCitations(
    { pool, claimVerifier: () => Promise.resolve({ supported: true, conflict: false, reason: "ok" }) },
    { question: "Zone 2 作用", draftAnswer: `建议参考 [kb:${randomUUID()}]`, recalledHits: [hit] },
  );
  expect(fabricated).toMatchObject({ ok: false, reason: "unsupported", degradedText: DEGRADED_UNSUPPORTED_CLAIM });

  const conflict = await verifyTurnCitations(
    { pool, claimVerifier: () => Promise.resolve({ supported: false, conflict: true, reason: "contradicts" }) },
    { question: "Zone 2 作用", draftAnswer: `高强度无氧冲刺 [kb:${hit.chunkId}]`, recalledHits: [hit] },
  );
  expect(conflict).toMatchObject({ ok: false, reason: "conflict", degradedText: DEGRADED_UNSUPPORTED_CLAIM });

  const thrown = await verifyTurnCitations(
    { pool, claimVerifier: () => Promise.reject(new Error("verifier timeout")) },
    { question: "Zone 2 作用", draftAnswer: "Zone 2 提升脂肪氧化", recalledHits: [hit] },
  );
  expect(thrown).toMatchObject({ ok: false, reason: "unsupported", degradedText: DEGRADED_UNSUPPORTED_CLAIM });
});

test("search_sports_kb remains always-on after load_skill narrows MCP tools while respecting maxToolCalls", async () => {
  const { pool } = createMockPgPool();
  const collector = new RecalledEvidenceCollector();
  const kbTool = createSearchSportsKbTool({ pool, routerCache: new ModelRouterCache(pool, ""), fakeModel: true, collector });
  const skill: LoadedSkill = {
    name: "snap_only", role: "skill", version: 1, description: "snap", triggers: ["snap"],
    requiredEvidence: [], allowedTools: ["get_athlete_snapshot"], sourcingRequired: true,
    exitPaths: ["answered"], budget: { maxTurns: 4, maxToolCalls: 3, maxSeconds: 30, maxCostUsd: 0.2 }, body: "body",
  };
  const faux = createFauxCore({ provider: "faux", api: "openai-completions" });
  faux.setResponses([
    fauxAssistantMessage(fauxToolCall("load_skill", { name: "snap_only" }), { stopReason: "toolUse" }),
    fauxAssistantMessage(fauxToolCall("search_sports_kb", { query: "Zone 2" }), { stopReason: "toolUse" }),
    fauxAssistantMessage("暂无知识库条目。"),
  ]);
  const seenTools: string[][] = [];
  const snapTool: AgentTool<Record<string, unknown>, ToolResultDetails> = {
    name: "get_athlete_snapshot", label: "snap", description: "snap", parameters: { type: "object" },
    execute: () => Promise.resolve({ content: [{ type: "text", text: "ok" }], details: {} }),
  };

  const out = await runAgentTurn(
    {
      sessionId: randomUUID(), route: { routeKind: "chat_primary", binding: FAUX_BINDING, model: faux.getModel() },
      systemPrompt: "sys", historyMessages: [], userText: "snap and kb", tools: [snapTool], localTools: [kbTool],
      skills: [skill], initialSkillName: null, initialSkillVersion: null,
      budgetLimits: { maxTurns: 5, maxToolCalls: 4, maxSeconds: 30, maxCostUsd: 0.2 },
      modelOverride: faux.getModel(),
      streamFn: (m, c, o) => {
        seenTools.push(activeToolsFromMessages(c.messages));
        return faux.streamSimple(m, c, o);
      },
      callbacks: { onTextDelta: () => undefined, onToolStatus: () => undefined, onUiCard: () => undefined },
    },
    new ActiveRunRegistry(),
  );

  expect(seenTools[1]).toEqual(["get_athlete_snapshot", "load_skill", "search_sports_kb"]);
  expect(collector.wasCalled).toBe(true);
  expect(out.toolCallsCount).toBe(1);
});
