"use client";

import { useRef, useState } from "react";
import { Activity, BookOpen, Clock, Cpu, RefreshCw, ShieldCheck } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@shared/lib/utils";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { Card, HeroCard } from "@shared/ui/Card";
import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { LinearGauge } from "@shared/ui/LinearGauge";
import { Skeleton } from "@shared/ui/Skeleton";
import { Switch } from "@shared/ui/Switch";
import { buildConsoleConclusion, formatCostUsd } from "@features/agent-console/formatters";

export type ConsoleTab = "overview" | "models" | "knowledge" | "jobs" | "evals";

interface ConsoleNavItem {
  readonly id: ConsoleTab;
  readonly label: string;
  readonly mobileLabel: string;
  readonly Icon: LucideIcon;
}

export const CONSOLE_TABS: readonly ConsoleNavItem[] = [
  { id: "overview", label: "总览与轨迹", mobileLabel: "总览", Icon: Activity },
  { id: "models", label: "模型与策略", mobileLabel: "模型", Icon: Cpu },
  { id: "knowledge", label: "知识库", mobileLabel: "知识库", Icon: BookOpen },
  { id: "jobs", label: "作业与事件", mobileLabel: "作业", Icon: Clock },
  { id: "evals", label: "评测闭环", mobileLabel: "评测", Icon: ShieldCheck },
] as const;

interface ConsoleSidebarCardProps {
  readonly activeTab: ConsoleTab;
  readonly onSelectTab: (next: ConsoleTab) => void;
  readonly enabled: boolean;
  readonly configReady: boolean;
  readonly configLoading: boolean;
  readonly todayCostUsd: number;
  readonly capUsd: number;
  readonly totalRuns24h: number;
  readonly boundCount: number;
  readonly activeSourceCount: number;
  readonly failedJobOrEventCount: number;
  readonly goldenCount: number;
  readonly refreshing?: boolean;
  readonly onRefresh?: () => void;
  readonly onToggleEnabled: (next: boolean) => Promise<boolean>;
}

const COST_GAUGE_BANDS = [
  { key: "safe", fromPct: 0, toPct: 80, toneClass: "bg-band-recovery" },
  { key: "warn", fromPct: 80, toPct: 100, toneClass: "bg-band-warm" },
] as const;

function nextTabIdx(key: string, current: number, length: number): number | null {
  if (key === "ArrowRight") return (current + 1) % length;
  if (key === "ArrowLeft") return (current - 1 + length) % length;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}

export function ConsoleSidebarCard({
  activeTab,
  onSelectTab,
  enabled,
  configReady,
  configLoading,
  todayCostUsd,
  capUsd,
  totalRuns24h,
  boundCount,
  activeSourceCount,
  failedJobOrEventCount,
  goldenCount,
  refreshing = false,
  onRefresh,
  onToggleEnabled,
}: ConsoleSidebarCardProps) {
  const [confirmPauseOpen, setConfirmPauseOpen] = useState(false);
  const [toggling, setToggling] = useState(false);
  const mobileTabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const costPct = Math.min(100, Math.round((todayCostUsd / Math.max(capUsd, 0.01)) * 100));
  const conclusion = buildConsoleConclusion({ configReady, enabled, costPct, boundCount });

  const badgeForTab = (id: ConsoleTab): number => {
    if (id === "jobs") return failedJobOrEventCount;
    if (id === "evals") return goldenCount;
    return 0;
  };

  const handleSwitchChange = (next: boolean) => {
    if (!next) {
      setConfirmPauseOpen(true);
      return;
    }
    setToggling(true);
    void onToggleEnabled(true).finally(() => setToggling(false));
  };

  const handleConfirmPause = () => {
    setToggling(true);
    void onToggleEnabled(false).then((ok) => {
      setToggling(false);
      if (ok) setConfirmPauseOpen(false);
    });
  };

  const handleMobileKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = nextTabIdx(event.key, index, CONSOLE_TABS.length);
    if (next == null) return;
    event.preventDefault();
    const target = CONSOLE_TABS[next];
    if (!target) return;
    onSelectTab(target.id);
    mobileTabRefs.current[next]?.focus();
  };

  return (
    <div className="space-y-3">
      <HeroCard className="gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge dot variant={enabled ? "success" : "warning"}>
            {enabled ? "服务运行中" : "已全局暂停"}
          </Badge>
          <div className="flex items-center gap-1">
            {onRefresh ? (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="刷新控制台数据"
                disabled={refreshing}
                className="sm:hidden"
                onClick={onRefresh}
              >
                <RefreshCw className={cn("size-4", refreshing && "animate-spin")} aria-hidden="true" />
              </Button>
            ) : null}
            <Switch
              checked={enabled}
              disabled={!configReady || toggling}
              label="服务开关"
              onChange={handleSwitchChange}
            />
          </div>
        </div>

        {configLoading && !configReady ? (
          <Skeleton className="h-5 w-4/5" />
        ) : (
          <p className="text-callout font-medium text-text-secondary">{conclusion}</p>
        )}

        <div className="space-y-2.5 border-t border-border-subtle pt-2.5">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="num shrink-0 whitespace-nowrap text-metric-xl font-bold tracking-tight text-text-primary">
              {formatCostUsd(todayCostUsd)}
            </span>
            <span className="num whitespace-nowrap text-caption1 font-normal text-text-muted">
              / ${capUsd.toFixed(2)} 日限额
            </span>
          </div>
          <LinearGauge
            valuePct={costPct}
            bands={[...COST_GAUGE_BANDS]}
            leftLabel="今日费用进度"
            rightLabel={`${costPct}%`}
            ariaLabel={`今日费用进度 ${costPct}%`}
          />
        </div>

        <div className="num flex flex-wrap gap-x-3 gap-y-1 border-t border-border-subtle pt-2.5 text-caption1 text-text-secondary">
          <span>24h 调用 {totalRuns24h}</span>
          <span>已绑模型 {boundCount}/4</span>
          <span>知识源 {activeSourceCount}</span>
        </div>
      </HeroCard>

      <Card padding="sm" className="hidden lg:flex">
        <nav aria-label="控制台分区" className="flex flex-col gap-1">
          {CONSOLE_TABS.map((item) => {
            const active = activeTab === item.id;
            const Icon = item.Icon;
            const alertCount = badgeForTab(item.id);
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => onSelectTab(item.id)}
                className={cn(
                  "focus-ring tactile flex min-h-10 items-center justify-between gap-2 rounded-xl px-3 text-left text-subheadline transition-colors",
                  active
                    ? "bg-surface-overlay font-semibold text-text-primary ring-1 ring-border-subtle"
                    : "text-text-secondary hover:bg-surface-subtle hover:text-text-primary",
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {alertCount > 0 ? (
                  <Badge variant="warning">{alertCount}</Badge>
                ) : null}
              </button>
            );
          })}
        </nav>
      </Card>

      <div
        role="tablist"
        aria-label="控制台分区"
        className="grid grid-cols-5 gap-1 rounded-2xl bg-surface-overlay p-1 lg:hidden"
      >
        {CONSOLE_TABS.map((item, idx) => {
          const active = activeTab === item.id;
          const Icon = item.Icon;
          const alertCount = badgeForTab(item.id);
          return (
            <button
              key={item.id}
              ref={(el) => {
                mobileTabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectTab(item.id)}
              onKeyDown={(e) => handleMobileKeyDown(e, idx)}
              className={cn(
                "focus-ring tactile relative flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-caption1 transition-colors sm:min-h-11 sm:flex-row sm:gap-1.5",
                active
                  ? "bg-surface-raised font-semibold text-accent-strong shadow-[var(--shadow-card)]"
                  : "font-medium text-text-secondary hover:text-text-primary",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.mobileLabel}</span>
              {alertCount > 0 ? (
                <span
                  aria-label={`${alertCount} 项待关注`}
                  className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-fill-warm sm:static"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      <ConfirmDialog
        open={confirmPauseOpen}
        onOpenChange={setConfirmPauseOpen}
        title="暂停全局智能体服务？"
        description="关闭后，运动员端的智能对话与主动教练推送将立即停止受理；训练记录、日历与数据同步不受影响。"
        confirmLabel="确认暂停"
        confirmVariant="destructive"
        loading={toggling}
        onConfirm={handleConfirmPause}
      />
    </div>
  );
}
