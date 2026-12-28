"use client";

import { useState } from "react";
import Link from "next/link";
import { History, MessageSquarePlus, RotateCcw, Send, Square } from "lucide-react";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { Card, PageCard } from "@shared/ui/Card";
import { PageHeader } from "@shared/ui/PageHeader";
import { TopBarQuickLinks } from "@shared/ui/TopBarQuickLinks";
import { Input } from "@shared/ui/input";
import { AgentMessageList } from "@features/agent/AgentMessageList";
import { useAgentAccess } from "@features/agent/useAgentAccess";
import { useAgentChat } from "@features/agent/useAgentChat";
import { useReadiness } from "@features/today/hooks/useReadiness";
import { usePmcData } from "@features/pmc/hooks/usePmcData";
import { athleteRange, useAthleteTimezoneState } from "@shared/lib/training-day";

export function AgentWorkspace({ initialPrompt = "" }: { readonly initialPrompt?: string }) {
  const { access, loading: accessLoading } = useAgentAccess();
  const chat = useAgentChat(access.enabled);
  const [draft, setDraft] = useState(initialPrompt);
  const [mobileSessionsOpen, setMobileSessionsOpen] = useState(false);

  const { timezone, resolved } = useAthleteTimezoneState();
  const pmcRange = resolved ? athleteRange(14, timezone) : { from: "", to: "" };
  const readiness = useReadiness();
  const pmc = usePmcData(pmcRange.from, pmcRange.to);

  const latestPmc = pmc.data.at(-1) ?? null;
  const local = readiness.data?.local_readiness;
  const score = local?.data_sufficient ? local.score : (readiness.data?.source_readiness?.score ?? null);
  const tsb = latestPmc?.tsb ?? null;
  const ctl = latestPmc?.ctl ?? null;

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
        <PageHeader title="AI 教练" action={<TopBarQuickLinks />} />
        <PageCard>
          <p className="text-subheadline text-text-muted">正在检查服务权限…</p>
        </PageCard>
      </div>
    );
  }

  if (!access.enabled) {
    return (
      <div className="page-stack">
        <PageHeader title="AI 教练" action={<TopBarQuickLinks />} />
        <PageCard title="功能尚未开启" subtitle="需后端管理员开启 Agent 服务及签名密钥">
          <p className="text-subheadline text-text-secondary">
            当前环境未启用运动智能体服务。训练数据、日历与个人配置均可正常使用。
          </p>
        </PageCard>
      </div>
    );
  }

  return (
    <div className="page-stack flex min-h-[calc(100dvh-9.5rem)] flex-col">
      <PageHeader
        title="AI 教练"
        singleRow
        action={
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full lg:hidden"
              onClick={() => setMobileSessionsOpen((prev) => !prev)}
            >
              <History className="size-3.5" aria-hidden="true" />
              <span>会话 ({chat.sessions.length})</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => {
                chat.startNewSession();
                setMobileSessionsOpen(false);
              }}
            >
              <MessageSquarePlus className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">新会话</span>
            </Button>
            <TopBarQuickLinks />
          </div>
        }
      />

      <div className="flex items-center justify-between gap-2 overflow-x-auto rounded-2xl border border-border-subtle bg-surface-card px-3.5 py-2.5 text-caption1">
        <div className="flex shrink-0 items-center gap-3">
          <Link href="/" className="focus-ring flex items-baseline gap-1 text-text-secondary hover:text-text-primary">
            <span>恢复</span>
            <span className="num font-semibold text-domain-recovery">
              {score != null ? `${Math.round(score)}` : "--"}
            </span>
          </Link>
          <span className="text-border-default" aria-hidden="true">·</span>
          <Link href="/analysis?tab=load" className="focus-ring flex items-baseline gap-1 text-text-secondary hover:text-text-primary">
            <span>TSB</span>
            <span className="num font-semibold text-text-primary">
              {tsb != null ? `${tsb > 0 ? "+" : ""}${Math.round(tsb)}` : "--"}
            </span>
          </Link>
          <span className="text-border-default" aria-hidden="true">·</span>
          <Link href="/analysis?tab=load" className="focus-ring flex items-baseline gap-1 text-text-secondary hover:text-text-primary">
            <span>CTL</span>
            <span className="num font-semibold text-domain-sleep">
              {ctl != null ? `${Math.round(ctl)}` : "--"}
            </span>
          </Link>
        </div>
        <Link href="/training" className="focus-ring shrink-0 text-accent-strong hover:underline">
          查看课表 ›
        </Link>
      </div>

      <div className="grid flex-1 gap-3.5 lg:grid-cols-4">
        <Card
          padding="sm"
          className={`${mobileSessionsOpen ? "flex" : "hidden"} lg:col-span-1 lg:flex`}
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-caption1 font-semibold text-text-secondary">近期会话</span>
            <Badge variant="neutral">{chat.sessions.length}</Badge>
          </div>
          <div className="flex flex-col gap-1">
            {chat.sessions.map((sess) => {
              const active = sess.id === chat.selectedSessionId;
              return (
                <button
                  key={sess.id}
                  type="button"
                  onClick={() => {
                    chat.selectSession(sess.id);
                    setMobileSessionsOpen(false);
                  }}
                  className={`focus-ring tactile min-h-10 w-full rounded-xl px-3 py-2 text-left text-subheadline transition-colors ${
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
                    if (item.session_id) {
                      chat.selectSession(item.session_id);
                      setMobileSessionsOpen(false);
                    }
                  }}
                  className="focus-ring tactile block w-full rounded-xl bg-surface-overlay/60 px-2.5 py-2 text-left text-caption1 text-text-secondary transition-colors hover:bg-surface-overlay hover:text-text-primary disabled:opacity-60"
                >
                  <p className="line-clamp-2 font-medium text-text-primary">{item.summary_text || item.event_type}</p>
                </button>
              ))}
            </div>
          ) : null}
        </Card>

        <Card padding="md" className="flex flex-1 flex-col justify-between gap-4 lg:col-span-3">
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
              <div className="flex flex-wrap items-center gap-2">
                {access.is_admin && chat.errorMessage.includes("尚未配置对话模型") ? (
                  <Link
                    href="/console/agent?tab=models"
                    className="focus-ring rounded-lg bg-surface-card px-2.5 py-1 font-medium text-accent-strong underline underline-offset-2"
                  >
                    去配置模型
                  </Link>
                ) : null}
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
