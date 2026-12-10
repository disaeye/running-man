"use client";

import { Badge } from "@shared/ui/Badge";
import { Card } from "@shared/ui/Card";
import { UiCardRenderer } from "@features/agent/UiCardRenderer";
import type { AgentChatMessage, AgentUiCard, ToolStatusChip } from "@features/agent/types";

interface AgentMessageListProps {
  readonly messages: ReadonlyArray<AgentChatMessage>;
  readonly streaming: boolean;
  readonly streamingText: string;
  readonly streamingCards: ReadonlyArray<AgentUiCard>;
  readonly toolStatuses: ReadonlyArray<ToolStatusChip>;
  readonly onPickStarter: (prompt: string) => void;
}

const STARTER_PROMPTS = [
  "结合最近两周睡眠与训练负荷，评估今天适合什么强度？",
  "复盘我最近一次跑步课的配速与心率表现",
  "对比本周已完成训练与当前活跃课表的偏差",
];

function toolBadgeVariant(status: ToolStatusChip["status"]): "info" | "success" | "error" {
  if (status === "done") return "success";
  if (status === "error") return "error";
  return "info";
}

export function AgentMessageList({
  messages,
  streaming,
  streamingText,
  streamingCards,
  toolStatuses,
  onPickStarter,
}: AgentMessageListProps) {
  if (messages.length === 0 && !streaming) {
    return (
      <div className="space-y-4 py-6">
        <div className="space-y-1.5">
          <p className="text-callout font-semibold text-text-primary">向运动智能体提问</p>
          <p className="text-subheadline text-text-secondary">
            基于你的实时训练快照、睡眠恢复趋势与当前课表作答，不做医疗诊断、不擅自修改计划。
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onPickStarter(prompt)}
              className="focus-ring tactile min-h-11 rounded-xl border border-border-subtle bg-surface-subtle p-3.5 text-left text-subheadline leading-snug text-text-secondary transition-colors hover:bg-surface-overlay hover:text-text-primary"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {messages.map((msg) => (
        <div key={msg.id} className={msg.role === "user" ? "flex justify-end" : "flex justify-start"}>
          {msg.role === "user" ? (
            <div className="max-w-[85%] rounded-2xl bg-primary px-4 py-2.5 text-body text-on-primary shadow-[var(--shadow-card)]">
              <p className="whitespace-pre-wrap">{msg.content_text}</p>
            </div>
          ) : (
            <Card padding="sm" className="w-full max-w-[92%]">
              <p className="whitespace-pre-wrap text-body leading-relaxed text-text-primary">
                {msg.content_text}
              </p>
              {msg.ui_cards_json.map((card) => (
                <UiCardRenderer key={card.card_id} card={card} />
              ))}
            </Card>
          )}
        </div>
      ))}

      {streaming ? (
        <Card padding="sm" className="w-full max-w-[92%] space-y-2">
          {toolStatuses.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {toolStatuses.map((chip) => (
                <Badge key={chip.call_id} dot variant={toolBadgeVariant(chip.status)}>
                  {chip.label}
                  {chip.duration_ms != null ? ` · ${chip.duration_ms}ms` : ""}
                </Badge>
              ))}
            </div>
          ) : null}
          <p className="whitespace-pre-wrap text-body leading-relaxed text-text-primary">
            {streamingText || "正在检索训练与恢复上下文…"}
          </p>
          {streamingCards.map((card) => (
            <UiCardRenderer key={card.card_id} card={card} />
          ))}
        </Card>
      ) : null}
    </div>
  );
}
