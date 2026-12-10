import { randomUUID } from "node:crypto";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { Message } from "@earendil-works/pi-ai";
import { createFauxCore, fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { expect, test } from "vitest";
import type { LoadedSkill } from "../src/capabilities/skill-loader.js";
import { ActiveRunRegistry, runAgentTurn } from "../src/runtime/agent-runner.js";
import type { ToolResultDetails } from "../src/runtime/tool-gateway.js";

const FAUX_BINDING = {
  purpose: "chat_primary" as const,
  provider_id: "faux",
  provider_name: "faux",
  protocol: "openai" as const,
  base_url: "https://example.invalid",
  api_key: "k",
  model_id: "faux-model",
  dimensions: null,
  enabled: true,
};

function makeSkill(name: string, allowedTools: ReadonlyArray<string>): LoadedSkill {
  return {
    name,
    role: "skill",
    version: 1,
    description: `Skill ${name}`,
    triggers: ["narrow"],
    requiredEvidence: [],
    allowedTools,
    sourcingRequired: false,
    exitPaths: ["answered"],
    budget: { maxTurns: 4, maxToolCalls: 4, maxSeconds: 30, maxCostUsd: 0.1 },
    body: `Follow ${name}.`,
  };
}

function makeTestTools(): {
  readonly tools: AgentTool<Record<string, unknown>, ToolResultDetails>[];
  readonly executed: string[];
} {
  const executed: string[] = [];
  const make = (name: string): AgentTool<Record<string, unknown>, ToolResultDetails> => ({
    name,
    label: name,
    description: name,
    parameters: { type: "object" },
    execute: () => {
      executed.push(name);
      return Promise.resolve({ content: [{ type: "text", text: `ok:${name}` }], details: {} });
    },
  });
  return { tools: [make("get_athlete_snapshot"), make("query_sleep_recovery")], executed };
}

function activeDeclaredToolNames(messages: ReadonlyArray<Message>): string[] {
  const active = new Set<string>();
  for (const msg of messages) {
    if (msg.role !== "system") continue;
    for (const tool of msg.toolsAdded ?? []) active.add(tool.name);
    for (const tool of msg.toolsRemoved ?? []) active.delete(tool.name);
  }
  return [...active].sort();
}

async function runNarrowingTurn(opts: {
  readonly responses: ReadonlyArray<ReturnType<typeof fauxAssistantMessage>>;
  readonly skills: ReadonlyArray<LoadedSkill>;
  readonly initialAllowedTools?: ReadonlyArray<string>;
  readonly seenToolsPerCall?: string[][];
  readonly statuses?: Array<{ status: string; duration_ms?: number }>;
}) {
  const faux = createFauxCore({ provider: "faux", api: "openai-completions" });
  faux.setResponses([...opts.responses]);
  const { tools, executed } = makeTestTools();
  const outcome = await runAgentTurn(
    {
      sessionId: randomUUID(),
      route: { routeKind: "chat_primary", binding: FAUX_BINDING, model: faux.getModel() },
      systemPrompt: "sys",
      historyMessages: [],
      userText: "narrowing check",
      tools,
      skills: opts.skills,
      initialSkillName: null,
      initialSkillVersion: null,
      ...(opts.initialAllowedTools !== undefined ? { initialAllowedTools: opts.initialAllowedTools } : {}),
      budgetLimits: { maxTurns: 5, maxToolCalls: 5, maxSeconds: 30, maxCostUsd: 0.2 },
      modelOverride: faux.getModel(),
      streamFn: (model, context, options) => {
        opts.seenToolsPerCall?.push(activeDeclaredToolNames(context.messages));
        return faux.streamSimple(model, context, options);
      },
      callbacks: {
        onTextDelta: () => undefined,
        onUiCard: () => undefined,
        onToolStatus: (s) => opts.statuses?.push({ status: s.status, ...(s.duration_ms !== undefined ? { duration_ms: s.duration_ms } : {}) }),
      },
    },
    new ActiveRunRegistry(),
  );
  return { outcome, executed };
}

test("load_skill narrows both runtime execution guard and next-turn LLM context.tools", async () => {
  const seenToolsPerCall: string[][] = [];
  const statuses: Array<{ status: string; duration_ms?: number }> = [];
  const { outcome, executed } = await runNarrowingTurn({
    skills: [makeSkill("narrow_snapshot_only", ["get_athlete_snapshot"])],
    seenToolsPerCall,
    statuses,
    responses: [
      fauxAssistantMessage(fauxToolCall("load_skill", { name: "narrow_snapshot_only" }), { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxToolCall("query_sleep_recovery", {}), { stopReason: "toolUse" }),
      fauxAssistantMessage("已根据限制完成分析。"),
    ],
  });
  expect(executed).toEqual([]);
  expect(seenToolsPerCall[0]).toEqual(["get_athlete_snapshot", "load_skill", "query_sleep_recovery"]);
  expect(seenToolsPerCall[1]).toEqual(["get_athlete_snapshot", "load_skill"]);
  expect(statuses.some((s) => s.status === "error" && typeof s.duration_ms === "number")).toBe(true);
  expect(outcome.activeSkillName).toBe("narrow_snapshot_only");
});

test("load_skill blocks disallowed sibling tool calls within the same assistant batch", async () => {
  const { executed } = await runNarrowingTurn({
    skills: [makeSkill("narrow_snapshot_only", ["get_athlete_snapshot"])],
    responses: [
      fauxAssistantMessage(
        [fauxToolCall("load_skill", { name: "narrow_snapshot_only" }), fauxToolCall("query_sleep_recovery", {})],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("同批次未授权工具已被阻断。"),
    ],
  });
  expect(executed).toEqual([]);
});

test("load_skill with empty allowedTools leaves only ALWAYS_ON load_skill and blocks all MCP tools", async () => {
  const seenToolsPerCall: string[][] = [];
  const { executed } = await runNarrowingTurn({
    skills: [makeSkill("no_mcp_tools", [])],
    seenToolsPerCall,
    responses: [
      fauxAssistantMessage(fauxToolCall("load_skill", { name: "no_mcp_tools" }), { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxToolCall("get_athlete_snapshot", {}), { stopReason: "toolUse" }),
      fauxAssistantMessage("仅保留 load_skill。"),
    ],
  });
  expect(executed).toEqual([]);
  expect(seenToolsPerCall[0]).toEqual(["get_athlete_snapshot", "load_skill", "query_sleep_recovery"]);
  expect(seenToolsPerCall[1]).toEqual(["load_skill"]);
});

test("load_skill intersects with initialAllowedTools and never widens tool access", async () => {
  const seenToolsPerCall: string[][] = [];
  const { executed } = await runNarrowingTurn({
    skills: [makeSkill("wider_skill", ["get_athlete_snapshot", "query_sleep_recovery"])],
    initialAllowedTools: ["get_athlete_snapshot"],
    seenToolsPerCall,
    responses: [
      fauxAssistantMessage(fauxToolCall("load_skill", { name: "wider_skill" }), { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxToolCall("query_sleep_recovery", {}), { stopReason: "toolUse" }),
      fauxAssistantMessage("未越权放宽。"),
    ],
  });
  expect(executed).toEqual([]);
  expect(seenToolsPerCall[0]).toEqual(["get_athlete_snapshot", "load_skill"]);
  expect(seenToolsPerCall[1]).toEqual(["get_athlete_snapshot", "load_skill"]);
});
