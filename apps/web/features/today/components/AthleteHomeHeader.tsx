"use client";

import Link from "next/link";
import { RefreshCw, Settings, Target } from "lucide-react";
import type { Goal } from "@shared/types/goals";
import type { ConnectionState } from "@features/today/lib/freshness-caption";

interface AthleteHomeHeaderProps {
  readonly today: string;
  readonly primaryGoal: Goal | null;
  readonly connection: ConnectionState;
  readonly syncing: boolean;
  readonly onSync: () => void;
}

function formatZhMonthDay(iso: string): string {
  const parts = iso.slice(0, 10).split("-");
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!Number.isFinite(month) || !Number.isFinite(day)) return iso;
  return `${month}月${day}日`;
}

function daysUntil(fromIso: string, toIso: string | null | undefined): number | null {
  if (!toIso) return null;
  const diff = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`);
  return Number.isFinite(diff) ? Math.round(diff / 86_400_000) : null;
}

/**
 * 「今日 (/)」精简原生顶栏：
 * 左侧日期标题（有主目标时附极简倒计时），右侧同步图标 + 个人中心 (/me) 入口。
 */
export function AthleteHomeHeader({
  today,
  primaryGoal,
  connection,
  syncing,
  onSync,
}: AthleteHomeHeaderProps) {
  const daysLeft = primaryGoal ? daysUntil(today, primaryGoal.target_date) : null;

  return (
    <header className="flex items-center justify-between gap-2 pb-1">
      <div className="flex min-w-0 items-baseline gap-2">
        <h1
          data-page-title
          className="shrink-0 text-title3 font-semibold tracking-tight text-text-primary"
        >
          今日 · {formatZhMonthDay(today)}
        </h1>
        {primaryGoal && daysLeft != null && daysLeft >= 0 ? (
          <Link
            href="/goals"
            data-testid="home-goal-chip"
            className="focus-ring truncate text-caption1 font-medium text-text-muted transition-colors hover:text-text-primary"
          >
            {primaryGoal.title} {daysLeft}天
          </Link>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {!(primaryGoal && daysLeft != null && daysLeft >= 0) ? (
          <Link
            href="/goals"
            aria-label="赛事目标"
            title="赛事与训练目标"
            className="focus-ring tactile inline-flex size-9 items-center justify-center rounded-full border border-border-subtle bg-surface-card text-text-secondary transition-colors hover:bg-surface-active hover:text-text-primary"
          >
            <Target className="size-4" aria-hidden="true" />
          </Link>
        ) : null}
        {connection === "connected" ? (
          <button
            type="button"
            onClick={onSync}
            disabled={syncing}
            aria-label="同步数据"
            title="立即同步 Intervals.icu 数据"
            className="focus-ring tactile inline-flex size-9 items-center justify-center rounded-full border border-border-subtle bg-surface-card text-text-secondary transition-colors hover:bg-surface-active hover:text-text-primary"
          >
            <RefreshCw
              className={`size-4 ${syncing ? "animate-spin text-accent-strong" : ""}`}
              aria-hidden="true"
            />
          </button>
        ) : (
          <Link
            href="/me?section=data"
            aria-label="连接数据源"
            className="focus-ring tactile inline-flex h-9 items-center gap-1.5 rounded-full border border-border-subtle bg-surface-card px-3 text-caption1 text-text-secondary transition-colors hover:text-text-primary"
          >
            <span aria-hidden="true" className="size-2 rounded-full bg-fill-warm" />
            <span>去连接</span>
          </Link>
        )}

        <Link
          href="/me"
          data-testid="home-me-link"
          aria-label="个人与设置"
          title="个人中心与设置"
          className="focus-ring tactile inline-flex size-9 items-center justify-center rounded-full border border-border-subtle bg-surface-card text-text-secondary transition-colors hover:bg-surface-active hover:text-text-primary"
        >
          <Settings className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </header>
  );
}
