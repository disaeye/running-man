import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type { HitlRequestPayload } from "../capabilities/hitl-drafts.js";
import type { McpToolDefinition, McpSessionHandle } from "../capabilities/mcp-client.js";
import { EXPOSED_MCP_TOOLS, PLAN_WRITE_TOOLS } from "../generated/mcp-tools.js";
import type { UiCardSpec } from "../store/types.js";
import { withMcpToolSpan } from "./telemetry.js";
import { buildUiCardFromToolResult } from "./tool-cards.js";

export { EXPOSED_MCP_TOOLS, PLAN_WRITE_TOOLS } from "../generated/mcp-tools.js";
export { buildUiCardFromToolResult } from "./tool-cards.js";

export const TOOL_LABELS: Record<string, string> = {
  get_athlete_snapshot: "读取当日生理与训练快照",
  query_workouts: "检索近期训练记录",
  query_sleep_recovery: "检索睡眠与恢复趋势",
  get_active_plan: "查看当前训练计划",
  validate_plan_proposal: "校验课表变更方案",
  record_session_rpe: "记录训练主观用力 RPE",
  create_plan_draft: "生成待确认课表草案",
  search_sports_kb: "检索运动科学知识库",
};

export interface ToolResultDetails {
  readonly uiCard?: UiCardSpec;
  readonly hitlRequest?: HitlRequestPayload;
}

const MAX_TOOL_TEXT_CHARS = 6000;

export function getToolDisplayLabel(name: string): string {
  return TOOL_LABELS[name] ?? (name === "load_skill" ? "加载分析技能规范" : `调用只读工具：${name}`);
}

export function truncateToolText(text: string): string {
  return text.length <= MAX_TOOL_TEXT_CHARS ? text : `${text.slice(0, MAX_TOOL_TEXT_CHARS)}\n...(truncated)`;
}

export function inspectToolCallPolicy(
  toolName: string,
  args: unknown,
  allowedAlwaysOn: ReadonlySet<string>,
): { readonly block: true; readonly reason: string; readonly terminate: true } | undefined {
  if (typeof args === "object" && args !== null && ("user_id" in args || "athlete_id" in args)) {
    return { block: true, reason: "身份由系统注入，不可作为参数", terminate: true };
  }
  if (PLAN_WRITE_TOOLS.has(toolName)) {
    return { block: true, reason: "课表只能以草稿形式修改", terminate: true };
  }
  if (toolName !== "create_plan_draft" && !allowedAlwaysOn.has(toolName) && !EXPOSED_MCP_TOOLS.has(toolName)) {
    return { block: true, reason: `工具 ${toolName} 未获只读白名单授权`, terminate: true };
  }
  return undefined;
}

function adaptSingleTool(
  def: McpToolDefinition,
  mcpSession: McpSessionHandle,
): AgentTool<Record<string, unknown>, ToolResultDetails> {
  return {
    name: def.name,
    label: getToolDisplayLabel(def.name),
    description: def.description,
    parameters: def.inputSchema,
    execute: async (callId, params): Promise<AgentToolResult<ToolResultDetails>> => {
      const args = typeof params === "object" && params !== null ? (params as Record<string, unknown>) : {};
      const res = await withMcpToolSpan(def.name, async () => {
        const out = await mcpSession.callTool(def.name, args);
        return { result: out, isError: out.isError, ...(out.isError ? { errorCategory: "tool_error" } : {}) };
      });
      const uiCard = res.isError
        ? undefined
        : buildUiCardFromToolResult(def.name, callId, getToolDisplayLabel(def.name), res.structuredContent);
      return {
        content: [{ type: "text", text: truncateToolText(res.text || "(empty tool response)") }],
        details: uiCard ? { uiCard } : {},
        ...(res.isError ? { isError: true } : {}),
      };
    },
  };
}

export function adaptMcpToolsToAgent(
  defs: ReadonlyArray<McpToolDefinition>,
  mcpSession: McpSessionHandle,
  allowedFromSkill: ReadonlyArray<string>,
): AgentTool<Record<string, unknown>, ToolResultDetails>[] {
  const allowedSet = new Set(allowedFromSkill);
  const permitted = defs.filter(
    (def) => EXPOSED_MCP_TOOLS.has(def.name) && (allowedSet.size === 0 || allowedSet.has(def.name)),
  );
  return permitted.map((def) => adaptSingleTool(def, mcpSession));
}
