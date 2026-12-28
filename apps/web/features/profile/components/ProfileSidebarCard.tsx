"use client";

import Link from "next/link";
import { Award, ChevronRight, Flag } from "lucide-react";
import { useAgentAccess } from "@features/agent/useAgentAccess";
import type { ProfileSectionId } from "@shared/config/canonical-routes";
import { Card, HeroCard } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { NO_VALUE } from "@shared/lib/use-data-state";

export const PROFILE_SECTIONS: readonly {
  readonly id: ProfileSectionId;
  readonly label: string;
  readonly mobileLabel: string;
}[] = [
  { id: "training", label: "生理参数与区间", mobileLabel: "生理区间" },
  { id: "data", label: "数据源与同步", mobileLabel: "同步与动作" },
  { id: "gear", label: "跑鞋与比赛台账", mobileLabel: "装备赛事" },
  { id: "memory", label: "智能体记忆与偏好", mobileLabel: "智能体记忆" },
  { id: "account", label: "外观与账号安全", mobileLabel: "账号偏好" },
];

interface ProfileSidebarCardProps {
  readonly activeSection: ProfileSectionId;
  readonly onSelectSection: (next: ProfileSectionId) => void;
  readonly name: string | null | undefined;
  readonly gradeLabel: string | null;
  readonly weeklyDays: number | null | undefined;
  readonly bodyNotes: readonly (string | null)[];
  readonly connected: boolean;
  readonly lastSyncText: string;
  /** 累计里程（km，取整）。首屏的 display 级数字：这一页的“量”而不是又一行字段。 */
  readonly lifetimeKm?: number | null;
}

export function ProfileSidebarCard({
  activeSection,
  onSelectSection,
  name,
  gradeLabel,
  weeklyDays,
  bodyNotes,
  connected,
  lastSyncText,
  lifetimeKm = null,
}: ProfileSidebarCardProps) {
  const { access } = useAgentAccess();
  const cleanNotes = bodyNotes.filter((item): item is string => Boolean(item));
  const initial = name?.trim().slice(0, 1) || "跑";
  const conclusion =
    lifetimeKm != null && weeklyDays != null
      ? `你已累计 ${lifetimeKm} km 跑量，每周训练 ${weeklyDays} 天。`
      : lifetimeKm != null
        ? `你已累计 ${lifetimeKm} km 跑量，继续保持训练节奏。`
        : weeklyDays != null
          ? `你目前每周训练 ${weeklyDays} 天，跑量正在积累。`
          : "开始记录训练，逐步建立你的跑者档案。";

  return (
    <div className="space-y-3">
      <HeroCard className="gap-3">
        <div className="flex items-center gap-3">
          <div className="num grid h-12 w-12 shrink-0 place-items-center rounded-full bg-surface-overlay text-title3 font-bold text-text-secondary ring-1 ring-border-subtle">
            {initial}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="truncate text-title3 font-bold text-text-primary">{name?.trim() || "未设置姓名"}</h2>
              {gradeLabel ? <Badge dot variant="info">{gradeLabel}</Badge> : null}
            </div>
            <p data-testid="me-hero-conclusion" className="mt-0.5 text-callout font-medium text-text-secondary">
              {conclusion}
            </p>
          </div>
        </div>

        {/*
          Always rendered, and at the same font size in both states: when this
          block was conditional, the lifetime query resolving after first paint
          pushed everything below it down and Lighthouse measured /me CLS
          0.047 → 0.213. A reserved line with a placeholder keeps the box the
          same height whether or not the number has arrived.
        */}
        <div className="flex items-baseline gap-1.5 border-t border-border-subtle pt-2.5">
          <span data-testid="me-hero-metric" className="num text-metric-xl font-bold tracking-tight tabular-nums text-text-primary">
            {lifetimeKm ?? NO_VALUE}
          </span>
          <span className="text-caption1 font-normal text-text-muted">
            {lifetimeKm == null ? "累计里程" : "km 累计里程"}
          </span>
        </div>

        {cleanNotes.length > 0 ? (
          <div className="num flex flex-wrap gap-x-3 gap-y-1 border-t border-border-subtle pt-2.5 text-caption1 text-text-secondary">
            {cleanNotes.map((item) => <span key={item}>{item}</span>)}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5 text-caption1 text-text-muted">
          <span className="shrink-0 whitespace-nowrap">Intervals.icu</span>
          <Badge dot variant={connected ? "success" : "neutral"} className="shrink-0 whitespace-nowrap">
            {connected ? `已连接 · ${lastSyncText}` : "未连接"}
          </Badge>
        </div>
      </HeroCard>

      <Card padding="sm" className="gap-1">
        <p className="px-3 pt-1 pb-0.5 text-caption1 font-medium text-text-muted">跑者资产</p>
        <div className="divide-y divide-border-subtle">
          <Link
            href="/goals"
            data-testid="me-goals-link"
            className="focus-ring tactile flex min-h-11 items-center justify-between rounded-xl px-3 text-subheadline font-medium text-text-primary transition-colors hover:bg-surface-subtle lg:min-h-10"
          >
            <span className="inline-flex items-center gap-2">
              <Flag className="size-4 text-primary" aria-hidden="true" />
              赛季目标与周期
            </span>
            <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />
          </Link>
          <Link
            href="/passport"
            data-testid="me-passport-link"
            className="focus-ring tactile flex min-h-11 items-center justify-between rounded-xl px-3 text-subheadline font-medium text-text-primary transition-colors hover:bg-surface-subtle lg:min-h-10"
          >
            <span className="inline-flex items-center gap-2">
              <Award className="size-4 text-accent-strong" aria-hidden="true" />
              马拉松护照
            </span>
            <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />
          </Link>
        </div>
      </Card>

      <Card padding="sm" className="hidden lg:flex">
        <nav aria-label="设置分区" className="flex flex-col gap-1">
          {PROFILE_SECTIONS.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => onSelectSection(item.id)}
                className={`focus-ring tactile flex min-h-10 items-center justify-between rounded-xl px-3 text-left text-subheadline transition-colors ${
                  active
                    ? "bg-surface-overlay font-semibold text-text-primary ring-1 ring-border-subtle"
                    : "text-text-secondary hover:bg-surface-subtle hover:text-text-primary"
                }`}
              >
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </Card>

      <div className="lg:hidden">
        <SegmentedTabs
          asTabs
          fullWidth
          ariaLabel="设置分区"
          options={PROFILE_SECTIONS.map((s) => ({ value: s.id, label: s.mobileLabel }))}
          value={activeSection}
          onChange={onSelectSection}
        />
      </div>

      {access.is_admin ? (
        <Card padding="sm">
          <Link
            href="/console/agent"
            data-testid="me-agent-console-link"
            className="focus-ring tactile flex min-h-11 items-center justify-between rounded-xl px-3 text-subheadline font-medium text-text-primary transition-colors hover:bg-surface-subtle lg:min-h-10"
          >
            <span>智能体控制台</span>
            <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />
          </Link>
        </Card>
      ) : null}
    </div>
  );
}
