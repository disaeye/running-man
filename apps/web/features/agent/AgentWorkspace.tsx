"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquarePlus, RotateCcw, Send, Square } from "lucide-react";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { Card, PageCard } from "@shared/ui/Card";
import { PageHeader } from "@shared/ui/PageHeader";
import { Input } from "@shared/ui/input";
import { AgentMessageList } from "@features/agent/AgentMessageList";
import { useAgentAccess } from "@features/agent/useAgentAccess";
import { useAgentChat } from "@features/agent/useAgentChat";

export function AgentWorkspace({ initialPrompt = "" }: { readonly initialPrompt?: string }) {
  const router = useRouter();
  const { access, loading: accessLoading } = useAgentAccess();
  const chat = useAgentChat(access.enabled);
  const [draft, setDraft] = useState(initialPrompt);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || chat.streaming) return;
    setDraft("");
    void chat.sendMessage(text);
  };

  if (accessLoading) {
    return (
      <div className="page-stack">
        <PageHeader title="智能协同助手" back onBack={() => router.back()} />
        <PageCard>
          <p className="text-subheadline text-text-muted">正在检查服务权限…</p>
        </PageCard>
      </div>
    );
  }

  if (!access.enabled) {
    return (
      <div className="page-stack">
        <PageHeader title="智能协同助手" back onBack={() => router.back()} />
        <PageCard title="功能尚未开启" subtitle="需后端管理员开启 Agent 服务及签名密钥">
          <p className="text-subheadline text-text-secondary">
            当前环境未启用运动智能体服务。训练数据、日历与个人配置均可正常使用。
          </p>
        </PageCard>
      </div>
    );
  }

  return (
    <div className="page-stack flex min-h-[calc(100vh-5rem)] flex-col">
      <PageHeader
        title="智能协同助手"
        meta="数据协同 · 多轮对话 · HITL 草案"
        back
        onBack={() => router.back()}
        action={
          <Button type="button" variant="outline" size="sm" onClick={chat.startNewSession}>
            <MessageSquarePlus className="size-4" aria-hidden="true" />
            新会话
          </Button>
        }
      />

      <div className="grid flex-1 gap-4 lg:grid-cols-4">
        <Card padding="sm" className="lg:col-span-1">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-caption1 font-semibold text-text-secondary">近期会话</span>
            <Badge variant="neutral">{chat.sessions.length}</Badge>
          </div>
          <div className="flex flex-row gap-1.5 overflow-x-auto lg:flex-col">
            {chat.sessions.map((sess) => {
              const active = sess.id === chat.selectedSessionId;
              return (
                <button
                  key={sess.id}
                  type="button"
                  onClick={() => chat.selectSession(sess.id)}
                  className={`focus-ring tactile min-h-11 shrink-0 rounded-xl px-3 py-2 text-left text-subheadline transition-colors lg:min-h-10 lg:w-full ${
                    active
                      ? "bg-surface-overlay font-semibold text-text-primary ring-1 ring-border-subtle"
                      : "text-text-secondary hover:bg-surface-subtle hover:text-text-primary"
                  }`}
                >
                  <p className="truncate">{sess.title || "未命名对话"}</p>
                </button>
              );
            })}
            {chat.sessions.length === 0 ? (
              <p className="px-2 py-1 text-caption1 text-text-muted">暂无历史会话</p>
            ) : null}
          </div>
          {chat.proactiveItems.length > 0 ? (
            <div className="mt-4 space-y-1.5 border-t border-border-subtle pt-3">
              <div className="flex items-center justify-between">
                <span className="text-caption1 font-semibold text-text-secondary">主动提醒</span>
                <Badge variant="info">{chat.proactiveItems.length}</Badge>
              </div>
              {chat.proactiveItems.slice(0, 4).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={!item.session_id}
                  onClick={() => {
                    if (item.session_id) chat.selectSession(item.session_id);
                  }}
                  className="focus-ring tactile block w-full rounded-xl bg-surface-subtle px-2.5 py-2 text-left text-caption1 text-text-secondary transition-colors hover:bg-surface-overlay hover:text-text-primary disabled:opacity-60"
                >
                  <p className="line-clamp-2 font-medium text-text-primary">{item.summary_text || item.event_type}</p>
                </button>
              ))}
            </div>
          ) : null}
        </Card>

        <Card padding="md" className="flex flex-col justify-between gap-4 lg:col-span-3">
          <div className="flex-1 overflow-y-auto">
            <AgentMessageList
              messages={chat.messages}
              streaming={chat.streaming}
              streamingText={chat.streamingText}
              streamingCards={chat.streamingCards}
              toolStatuses={chat.toolStatuses}
              onPickStarter={(prompt) => {
                void chat.sendMessage(prompt);
              }}
            />
          </div>

          {chat.errorMessage ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-error/10 px-3 py-2 text-caption1 text-error">
              <span>{chat.errorMessage}</span>
              {chat.interruptedAttempt ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void chat.retryLastAttempt()}
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  重试发送
                </Button>
              ) : null}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="flex items-center gap-2 border-t border-border-subtle pt-3">
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="输入训练、睡眠或配速问题…"
              disabled={chat.streaming}
              aria-label="输入问题"
            />
            {chat.streaming ? (
              <Button type="button" variant="destructive" onClick={() => void chat.stopGeneration()}>
                <Square className="size-4" aria-hidden="true" />
                停止
              </Button>
            ) : (
              <Button type="submit" disabled={!draft.trim()}>
                <Send className="size-4" aria-hidden="true" />
                发送
              </Button>
            )}
          </form>
        </Card>
      </div>
    </div>
  );
}
