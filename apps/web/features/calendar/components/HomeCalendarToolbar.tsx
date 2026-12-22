"use client";

import dynamic from "next/dynamic";
import { Plus } from "lucide-react";
import { PageHeader } from "@shared/ui/PageHeader";
import { TopBarQuickLinks } from "@shared/ui/TopBarQuickLinks";
import { Button } from "@shared/ui/button";
import { FilterPanel } from "@shared/ui/FilterPanel";
import { Skeleton } from "@shared/ui/Skeleton";
import type { CalendarSportFamily } from "@features/calendar/lib/calendar-url-state";
import { CalendarViewSwitch } from "@features/calendar/components/CalendarViewSwitch";
import type { CalendarView } from "@features/calendar/lib/calendar-view";
import type { ConnectionState } from "@features/today/lib/freshness-caption";

const TrainingMorePanel = dynamic(
  () => import("./TrainingMorePanel").then((m) => m.TrainingMorePanel),
  {
    ssr: false,
    loading: () => (
      <div className="space-y-2" aria-busy="true">
        <Skeleton variant="rectangular" height={36} />
        <Skeleton variant="rectangular" height={48} />
      </div>
    ),
  },
);

interface HomeCalendarToolbarProps {
  readonly view: CalendarView;
  readonly family: CalendarSportFamily;
  readonly onFamilyChange: (next: CalendarSportFamily) => void;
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
  family,
  onFamilyChange,
  isCurrentPeriod,
  syncing,
  connection,
  syncCaption,
  onViewChange,
  onBackToToday,
  onSync,
  onOpenAdd,
}: HomeCalendarToolbarProps) {
  return (
    <PageHeader
      title="记录"
      singleRow
      inlineControl={
        <span data-testid="calendar-view-switch">
          <CalendarViewSwitch view={view} onChange={onViewChange} />
        </span>
      }
      action={
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          {view !== "log" && !isCurrentPeriod ? (
            <Button type="button" size="sm" variant="ghost" className="rounded-full" onClick={onBackToToday}>
              回到今天
            </Button>
          ) : null}

          <FilterPanel
            label="更多"
            activeCount={family === "all" ? 0 : 1}
            testId="training-more"
            renderContent={() => (
              <TrainingMorePanel
                view={view}
                family={family}
                onFamilyChange={onFamilyChange}
                syncing={syncing}
                connection={connection}
                syncCaption={syncCaption}
                onSync={onSync}
              />
            )}
          />

          <Button
            type="button"
            size="sm"
            onClick={onOpenAdd}
            data-testid="training-add-button"
            className="rounded-full"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">添加训练</span>
            <span className="sm:hidden">添加</span>
          </Button>

          <TopBarQuickLinks />
        </div>
      }
    />
  );
}
