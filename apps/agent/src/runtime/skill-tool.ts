import type { Agent, AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type { LoadedSkill } from "../capabilities/skill-loader.js";
import { ALWAYS_ON_TOOL_NAMES } from "./run-budget.js";
import { recordSkillLoadSpan } from "./telemetry.js";
import type { ToolResultDetails } from "./tool-gateway.js";

export type SkillActivationCallback = (
  skill: LoadedSkill,
  narrowedTools: AgentTool<Record<string, unknown>>[],
) => void;

const LOAD_SKILL_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string", description: "Skill identifier from the available skill index" },
  },
  required: ["name"],
  additionalProperties: false,
} as const;

function readRequestedSkillName(rawParams: unknown): string {
  if (typeof rawParams !== "object" || rawParams === null || !("name" in rawParams)) {
    return "";
  }
  const val = (rawParams as Record<string, unknown>)["name"];
  return typeof val === "string" ? val.trim() : "";
}

function narrowAgentTools(
  agent: Agent,
  baseMcpTools: ReadonlyArray<AgentTool<Record<string, unknown>, ToolResultDetails>>,
  allowedTools: ReadonlyArray<string>,
  hitlTool?: AgentTool<Record<string, unknown>, ToolResultDetails>,
): AgentTool<Record<string, unknown>>[] {
  const allowed = new Set(allowedTools);
  const narrowed = baseMcpTools.filter((t) => allowed.has(t.name));
  const alwaysOn = agent.state.tools.filter((t) => ALWAYS_ON_TOOL_NAMES.has(t.name));
  const extraHitl = hitlTool && allowed.has("validate_plan_proposal") ? [hitlTool] : [];
  const seen = new Set(alwaysOn.map((t) => t.name));
  const nextTools = [
    ...narrowed.filter((t) => !seen.has(t.name)),
    ...extraHitl.filter((t) => !seen.has(t.name)),
    ...alwaysOn,
  ] as AgentTool<Record<string, unknown>>[];
  agent.state.tools = nextTools;
  return nextTools;
}

export interface LoadSkillToolInput {
  readonly sessionId: string;
  readonly skills: ReadonlyArray<LoadedSkill>;
  readonly getAgent: () => Agent;
  readonly baseMcpTools: ReadonlyArray<AgentTool<Record<string, unknown>, ToolResultDetails>>;
  readonly hitlTool?: AgentTool<Record<string, unknown>, ToolResultDetails>;
  readonly onActivate: SkillActivationCallback;
}

function executeLoadSkill(input: LoadSkillToolInput, rawParams: unknown): AgentToolResult<ToolResultDetails> {
  const requested = readRequestedSkillName(rawParams);
  const target = input.skills.find((s) => s.role === "skill" && s.name === requested);
  if (!target) {
    return { content: [{ type: "text", text: `未找到技能：${requested || "(empty)"}` }], details: {}, isError: true };
  }
  recordSkillLoadSpan({ sessionId: input.sessionId, skillName: target.name, skillVersion: target.version, source: "load_skill" });
  const narrowedTools = narrowAgentTools(input.getAgent(), input.baseMcpTools, target.allowedTools, input.hitlTool);
  input.onActivate(target, narrowedTools);
  return { content: [{ type: "text", text: `[已激活技能 ${target.name} v${target.version}]\n${target.body}` }], details: {} };
}

export function createLoadSkillTool(input: LoadSkillToolInput): AgentTool<Record<string, unknown>, ToolResultDetails> {
  return {
    name: "load_skill",
    label: "加载专业分析技能",
    description: "按需激活指定的运动分析技能规范，并收窄当前允许调用的工具集。",
    parameters: LOAD_SKILL_SCHEMA,
    execute: (_callId, rawParams: unknown) => Promise.resolve(executeLoadSkill(input, rawParams)),
  };
}
