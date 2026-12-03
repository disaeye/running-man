"use client";

import Link from "next/link";
import { Dumbbell, Plus, RefreshCw } from "lucide-react";
import { PageHeader } from "@shared/ui/PageHeader";
import { Button } from "@shared/ui/button";
import { CalendarViewSwitch } from "@features/calendar/components/CalendarViewSwitch";
import type { CalendarView } from "@features/calendar/lib/calendar-view";
import type { ConnectionState } from "@features/today/lib/freshness-caption";

interface HomeCalendarToolbarProps {
  readonly view: CalendarView;
  readonly isCurrentPeriod: boolean;
  readonly syncing: boolean;
  readonly connection: ConnectionState;
  readonly syncCaption: string;
  readonly onViewChange: (next: CalendarView) => void;
  readonly onBackToToday: () => void;
  readonly onSync: () => void;
  readonly onOpenAdd: () => void;
}

export function HomeCalendarToolbar({
  view,
  isCurrentPeriod,
  syncing,
  connection,
  syncCaption,
  onViewChange,
  onBackToToday,
  onSync,
  onOpenAdd,
}: HomeCalendarToolbarProps) {
  const shortSyncCaption = syncing ? "同步中" : "同步";

  return (
    <PageHeader
      title="训练"
      inlineControl={
        <span data-testid="calendar-view-switch">
          <CalendarViewSwitch view={view} onChange={onViewChange} />
        </span>
      }
      action={
        <div className="flex w-full min-w-0 flex-wrap items-center gap-1.5 sm:w-auto sm:justify-end sm:gap-2 lg:flex-nowrap">
          {view !== "log" && !isCurrentPeriod ? (
            <Button type="button" size="sm" variant="ghost" className="rounded-full" onClick={onBackToToday}>
              回到今天
            </Button>
          ) : null}

          {view !== "log" && connection === "connected" ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={syncing}
              onClick={onSync}
              title={syncCaption}
              className="rounded-full px-2.5"
            >
              <RefreshCw
                className={`size-3.5 ${syncing ? "animate-spin text-accent-strong" : "text-text-muted"}`}
                aria-hidden="true"
              />
              <span className="sm:hidden">{shortSyncCaption}</span>
              <span className="hidden sm:inline">{syncing ? "同步中" : syncCaption}</span>
            </Button>
          ) : view !== "log" && (connection === "disconnected" || connection === "error") ? (
            <Button asChild size="sm" variant="ghost" className="rounded-full">
              <Link href="/me?section=data">{syncCaption}</Link>
            </Button>
          ) : null}

          <Button asChild variant="ghost" size="sm" data-testid="training-goals-link" className="rounded-full px-2.5">
            <Link href="/goals">
              <span>目标</span>
            </Link>
          </Button>

          <Button asChild variant="secondary" size="sm" className="rounded-full">
            <Link href="/strength">
              <Dumbbell className="size-4" aria-hidden="true" />
              <span className="sm:hidden">力量</span>
              <span className="hidden sm:inline">记录力量</span>
            </Link>
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={onOpenAdd}
            data-testid="training-add-button"
            className="ml-auto rounded-full sm:ml-0"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>添加训练</span>
          </Button>
        </div>
      }
    />
  );
}
