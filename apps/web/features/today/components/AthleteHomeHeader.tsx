"use client";

import Link from "next/link";
import { Flag, RefreshCw, Sparkles } from "lucide-react";
import { useAgentAccess } from "@features/agent/useAgentAccess";
import { Badge } from "@shared/ui/Badge";
import { ThemeToggle } from "@shared/ui/ThemeToggle";
import type { Goal } from "@shared/types/goals";
import type { AthleteGradePayload } from "@features/today/lib/grade-label";
import { tierLabel } from "@features/today/lib/grade-label";
import type { ConnectionState } from "@features/today/lib/freshness-caption";

interface AthleteHomeHeaderProps {
  readonly today: string;
  readonly name: string | null | undefined;
  readonly grade: AthleteGradePayload | null;
  readonly lifetimeKm: number | null;
  readonly primaryGoal: Goal | null;
  readonly connection: ConnectionState;
  readonly syncing: boolean;
  readonly onSync: () => void;
}

function daysUntil(fromIso: string, toIso: string | null | undefined): number | null {
  if (!toIso) return null;
  const diff = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`);
  return Number.isFinite(diff) ? Math.round(diff / 86_400_000) : null;
}

/**
 * 「今日 (/)」中国原生单层顶栏：
 * 左侧单一 `<h1>今日</h1>` + 跑者称呼/等级徽章 + 主目标倒计时快捷入口；
 * 右侧支持点击同步状态与日夜主题切换（44px 触控热区，8px 安全间距）。
 */
export function AthleteHomeHeader({
  today,
  name,
  grade,
  lifetimeKm,
  primaryGoal,
  connection,
  syncing,
  onSync,
}: AthleteHomeHeaderProps) {
  const { access } = useAgentAccess();
  const tier = grade?.grade?.tier ? tierLabel(grade.grade.tier) : null;
  const agePct = grade?.age_graded_pct != null ? `${grade.age_graded_pct.toFixed(1)}%` : null;
  const daysLeft = primaryGoal ? daysUntil(today, primaryGoal.target_date) : null;
  const dotColor =
    connection === "connected"
      ? "bg-fill-recovery"
      : connection === "disconnected" || connection === "error"
        ? "bg-fill-warm"
        : "bg-text-muted";
  const syncLabel = syncing
    ? "同步中"
    : connection === "connected"
      ? "已同步"
      : connection === "error"
        ? "同步异常"
        : connection === "disconnected"
          ? "去连接"
          : "检查中";

  return (
    <header className="flex items-center justify-between gap-2 pb-0.5 lg:border-b lg:border-border-subtle lg:pb-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
        <h1
          data-page-title
          className="min-w-0 shrink-0 text-title2 font-semibold leading-snug tracking-tight text-text-primary sm:text-display-sm"
        >
          今日
        </h1>
        {name?.trim() ? (
          <span className="truncate text-caption1 font-medium text-text-secondary">
            {name.trim()}
          </span>
        ) : null}
        {tier ? (
          <Badge variant="info" className="hidden shrink-0 sm:inline-flex">
            {tier}
            {agePct ? ` · ${agePct}` : ""}
          </Badge>
        ) : null}
        {primaryGoal ? (
          <Link
            href="/goals"
            data-testid="home-goal-chip"
            className="focus-ring tactile inline-flex min-h-11 min-w-11 items-center gap-1 rounded-full bg-tint-strain px-2.5 py-0.5 text-caption1 font-medium text-accent-strong transition-colors hover:bg-surface-overlay lg:min-h-8"
          >
            <Flag className="size-3 shrink-0" aria-hidden="true" />
            <span className="max-w-28 truncate sm:max-w-36">{primaryGoal.title}</span>
            {daysLeft != null && daysLeft >= 0 ? <span className="num shrink-0">· {daysLeft}天</span> : null}
          </Link>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        {access.enabled ? (
          <Link
            href="/agent"
            data-testid="home-agent-link"
            className="focus-ring tactile inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-card px-3 text-caption1 font-medium text-text-secondary shadow-[var(--shadow-card)] transition-colors hover:bg-surface-active hover:text-text-primary lg:min-h-10"
          >
            <Sparkles className="size-3.5 text-accent-strong" aria-hidden="true" />
            <span className="hidden sm:inline">助手</span>
          </Link>
        ) : null}
        {lifetimeKm != null && lifetimeKm > 0 ? (
          <span className="num hidden text-caption1 text-text-muted sm:inline">累计 {lifetimeKm} km</span>
        ) : null}
        {connection === "connected" ? (
          <button
            type="button"
            onClick={onSync}
            disabled={syncing}
            title="立即同步 Intervals.icu 数据"
            className="focus-ring tactile inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-card px-3 text-caption1 font-medium text-text-secondary shadow-[var(--shadow-card)] transition-colors hover:bg-surface-active hover:text-text-primary"
          >
            <RefreshCw className={`size-3.5 ${syncing ? "animate-spin text-accent-strong" : ""}`} aria-hidden="true" />
            <span>{syncLabel}</span>
          </button>
        ) : (
          <Link
            href="/me?section=data"
            className="focus-ring tactile inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-card px-3 text-caption1 text-text-muted shadow-[var(--shadow-card)] hover:text-text-primary"
          >
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${dotColor}`} />
            <span>{syncLabel}</span>
          </Link>
        )}
        <ThemeToggle className="lg:hidden" />
      </div>
    </header>
  );
}
