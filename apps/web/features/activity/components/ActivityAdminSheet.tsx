"use client";

import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@shared/ui/sheet";
import { DataAvailabilityCard } from "@features/activity/components/DataAvailabilityCard";
import { ActivityFlagActions } from "@features/activity/components/ActivityFlagActions";

interface ActivityAdminSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly activityId: string;
  readonly hasGps: boolean;
  readonly hasHr: boolean;
  readonly hasCadence: boolean;
  readonly hasWeather: boolean;
  readonly source: string;
  readonly fileType: string;
  readonly canRetryStreams: boolean;
  readonly retryingStreams: boolean;
  readonly onRetryStreams: () => void;
  readonly onFlagDone: () => void;
}

export function ActivityAdminSheet({
  open,
  onOpenChange,
  activityId,
  hasGps,
  hasHr,
  hasCadence,
  hasWeather,
  source,
  fileType,
  canRetryStreams,
  retryingStreams,
  onRetryStreams,
  onFlagDone,
}: ActivityAdminSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="sm:inset-x-auto sm:left-1/2 sm:w-[calc(100vw-2rem)] sm:max-w-lg sm:-translate-x-1/2"
      >
        <SheetHeader className="border-b border-border-subtle">
          <SheetTitle className="text-body font-semibold">活动诊断与管理</SheetTitle>
        </SheetHeader>
        <div className="p-4 pb-6">
          <DataAvailabilityCard
            rows={[
              { label: "GPS 轨迹", ok: hasGps },
              { label: "心率流", ok: hasHr },
              { label: "步频/踏频", ok: hasCadence },
              { label: "天气", ok: hasWeather },
            ]}
            source={source}
            fileType={fileType}
            onRetryStreams={canRetryStreams ? onRetryStreams : undefined}
            retryingStreams={retryingStreams}
            actions={<ActivityFlagActions activityId={activityId} onDone={onFlagDone} />}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
