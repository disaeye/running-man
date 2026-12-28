"use client";

import Link from "next/link";
import { Dumbbell, RefreshCw } from "lucide-react";
import { Button } from "@shared/ui/button";
import { TrainingFamilyFilter } from "@features/calendar/components/TrainingFamilyFilter";
import type { CalendarSportFamily } from "@features/calendar/lib/calendar-url-state";
import type { CalendarView } from "@features/calendar/lib/calendar-view";
import type { ConnectionState } from "@features/today/lib/freshness-caption";

interface TrainingMorePanelProps {
  readonly view: CalendarView;
  readonly family: CalendarSportFamily;
  readonly onFamilyChange: (next: CalendarSportFamily) => void;
  readonly syncing: boolean;
  readonly connection: ConnectionState;
  readonly syncCaption: string;
  readonly onSync: () => void;
}

export function TrainingMorePanel({
  view,
  family,
  onFamilyChange,
  syncing,
  connection,
  syncCaption,
  onSync,
}: TrainingMorePanelProps) {
  const shortSyncCaption = syncing ? "同步中" : "同步";
  return (
    <>
      {view !== "log" && connection === "connected" ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={syncing}
          onClick={onSync}
          title={syncCaption}
          className="w-full justify-start rounded-full px-2.5"
        >
          <RefreshCw
            className={`size-3.5 ${syncing ? "animate-spin text-accent-strong" : "text-text-muted"}`}
            aria-hidden="true"
          />
          <span>{syncing ? "同步中" : shortSyncCaption}</span>
        </Button>
      ) : view !== "log" && (connection === "disconnected" || connection === "error") ? (
        <Button asChild size="sm" variant="ghost" className="w-full justify-start rounded-full">
          <Link href="/settings?section=data">{syncCaption}</Link>
        </Button>
      ) : null}

      <Button asChild variant="ghost" size="sm" data-testid="training-goals-link" className="w-full justify-start rounded-full px-2.5">
        <Link href="/goals">
          <span>目标</span>
        </Link>
      </Button>

      <Button asChild variant="ghost" size="sm" className="w-full justify-start rounded-full">
        <Link href="/strength">
          <Dumbbell className="size-4" aria-hidden="true" />
          <span>记录力量</span>
        </Link>
      </Button>

      <div className="pt-1">
        <p className="mb-1.5 text-caption1 text-text-muted">运动类型</p>
        <TrainingFamilyFilter family={family} onChange={onFamilyChange} />
      </div>
    </>
  );
}
