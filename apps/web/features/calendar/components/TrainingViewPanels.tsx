import { AlertTriangle } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { Skeleton } from "@shared/ui/Skeleton";
import { Button } from "@shared/ui/button";
import { TrainingPeriodSummary } from "@features/calendar/components/TrainingSummary";
import { TrainingWeekView } from "@features/calendar/components/TrainingWeekView";
import { TrainingMonthView } from "@features/calendar/components/TrainingMonthView";
import type { DaySheetMode } from "@features/calendar/components/CalendarDaySheet";
import type { ActivitySummary } from "@shared/types/activity";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import type { WeekModel } from "@features/calendar/lib/training-week";
import type { CalendarView } from "@features/calendar/lib/calendar-view";

export interface ViewPanelsProps {
  readonly view: Exclude<CalendarView, "log">;
  readonly resolved: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  readonly model: WeekModel;
  readonly today: string;
  readonly anchor: string;
  readonly timezone: string;
  readonly scopedActivities: readonly ActivitySummary[];
  readonly scopedEvents: readonly CalendarEventDTO[];
  readonly scaleDays: readonly number[];
  readonly isCurrentPeriod: boolean;
  readonly onAnchorChange: (anchor: string | null) => void;
  readonly onSelectDate: (day: string, mode?: DaySheetMode) => void;
  readonly onPlanPeriod: () => void;
  readonly onRetry: () => void;
}

export function TrainingViewPanels(props: ViewPanelsProps) {
  if (!props.resolved || props.loading) {
    return <TrainingSkeleton key="skeleton" view={props.view} />;
  }
  if (props.error) {
    return (
      <Card data-testid="training-error-state" className="border-error/40">
        <div role="alert" className="flex flex-col items-start gap-2">
          <div className="flex items-center gap-2 text-subheadline font-semibold text-error">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span>训练数据加载失败</span>
          </div>
          <p className="text-caption1 text-text-secondary">{props.error}</p>
          <Button type="button" variant="secondary" size="sm" onClick={props.onRetry}>
            重新尝试
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div key={props.view} className="view-swap space-y-4">
      <TrainingPeriodSummary
        comparison={props.model.comparison}
        periodKind={props.view}
        isCurrentPeriod={props.isCurrentPeriod}
        days={props.view === "week" ? props.model.days : undefined}
        onPlan={props.onPlanPeriod}
      />

      {props.view === "week" ? (
        <TrainingWeekView
          model={props.model}
          anchor={props.anchor}
          today={props.today}
          onAnchorChange={props.onAnchorChange}
          onSelectDate={props.onSelectDate}
        />
      ) : (
        <TrainingMonthView
          activities={props.scopedActivities}
          events={props.scopedEvents}
          timezone={props.timezone}
          today={props.today}
          anchor={props.anchor}
          scaleDays={props.scaleDays}
          onAnchorChange={props.onAnchorChange}
          onSelectDate={(day) => props.onSelectDate(day)}
        />
      )}
    </div>
  );
}

function TrainingSkeleton({ view }: { readonly view: Exclude<CalendarView, "log"> }) {
  if (view === "month") {
    return (
      <Card data-testid="training-loading-skeleton" className="space-y-3">
        <Skeleton className="h-5 w-32" />
        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: 35 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-lg" />
          ))}
        </div>
      </Card>
    );
  }
  return (
    <div className="space-y-4" data-testid="training-loading-skeleton">
      <Card className="min-h-[280px] lg:min-h-[180px]">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </Card>
      <Card>
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-7">
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-lg" />
          ))}
        </div>
      </Card>
    </div>
  );
}
