import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Message, TextContent, ToolResultMessage } from "@earendil-works/pi-ai";
import {
  selectSkillAndPrompt,
  type AssembledPrompt,
  type LoadedSkill,
} from "../capabilities/skill-loader.js";
import type { RetrievedMemoryHit } from "../store/memories.js";
import type { UserPreferencesRecord } from "../store/preferences.js";
import type { MessageRecord, RuntimeConfigRecord } from "../store/types.js";
import { truncateToolText } from "./tool-gateway.js";

const MAX_HISTORY_MESSAGES = 16;

export interface AssembledContext extends AssembledPrompt {
  readonly historyMessages: Message[];
}

function toLlmMessage(record: MessageRecord): Message | null {
  const ts = Date.parse(record.created_at) || Date.now();
  if (record.role === "user") {
    return { role: "user", content: record.content_text, timestamp: ts };
  }
  if (record.role === "assistant" && record.content_text.trim()) {
    return {
      role: "assistant",
      content: [{ type: "text", text: record.content_text }],
      api: "openai-completions",
      provider: "history",
      model: "history",
      stopReason: "stop",
      timestamp: ts,
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    };
  }
  return null;
}

function trimToolResultMessage(msg: ToolResultMessage): ToolResultMessage {
  const content = msg.content.map((item) =>
    item.type === "text" ? ({ type: "text", text: truncateToolText(item.text) } satisfies TextContent) : item,
  );
  return { ...msg, content };
}

/** Contract (06 §6.4): never throw; keep text and trimmed tool results, filter unknown types. */
export function convertAgentMessagesToLlm(messages: AgentMessage[]): Message[] {
  const out: Message[] = [];
  for (const msg of messages) {
    if (msg.role === "system" || msg.role === "user" || msg.role === "assistant") {
      out.push(msg);
      continue;
    }
    // Cast avoids widening custom/future AgentMessage unions while preserving ToolResultMessage safety.
    if ((msg as { role: string }).role === "toolResult") {
      out.push(trimToolResultMessage(msg));
    }
  }
  return out;
}

function formatMemorySections(
  preferences: UserPreferencesRecord | undefined,
  memories: ReadonlyArray<RetrievedMemoryHit> | undefined,
  contextSummary: string | null | undefined,
): string[] {
  const sections: string[] = [];
  if (preferences && (preferences.agent_tone !== "analytical" || preferences.extra_constraints.length > 0)) {
    const constraints = preferences.extra_constraints.length > 0 ? `；明确约束：${preferences.extra_constraints.join("；")}` : "";
    sections.push(`[已确认长期偏好] 表达风格=${preferences.agent_tone}${constraints}`);
  }
  if (memories && memories.length > 0) {
    const lines = memories.map((m) => `- (${m.memory_type}/${m.category}) ${m.content}`);
    sections.push(`[历史互动经验笔记]\n${lines.join("\n")}`);
  }
  if (contextSummary?.trim()) {
    sections.push(`[会话滚动摘要]\n${contextSummary.trim()}`);
  }
  return sections;
}

export function assembleTurnContext(input: {
  readonly skills: ReadonlyArray<LoadedSkill>;
  readonly history: ReadonlyArray<MessageRecord>;
  readonly currentMessageId: string;
  readonly userText: string;
  readonly runtimeConfig: RuntimeConfigRecord;
  readonly preferences?: UserPreferencesRecord;
  readonly memories?: ReadonlyArray<RetrievedMemoryHit>;
  readonly contextSummary?: string | null;
}): AssembledContext {
  const assembled = selectSkillAndPrompt(input.skills, input.userText);
  const windowNote = `[运行参数] 默认睡眠与恢复回顾窗口为 ${input.runtimeConfig.q12_daily_window_days} 天；单轮最多调用 ${input.runtimeConfig.max_tool_calls_per_turn} 次只读工具。`;
  const memSections = formatMemorySections(input.preferences, input.memories, input.contextSummary);
  const sections = [assembled.systemPrompt, assembled.skillsIndexText, ...memSections, windowNote].filter(Boolean);
  const prior = input.history
    .filter((item) => item.id !== input.currentMessageId && item.status === "committed")
    .slice(-MAX_HISTORY_MESSAGES)
    .map(toLlmMessage)
    .filter((item): item is Message => item !== null);

  return {
    ...assembled,
    systemPrompt: sections.join("\n\n").trim(),
    historyMessages: prior,
  };
}
