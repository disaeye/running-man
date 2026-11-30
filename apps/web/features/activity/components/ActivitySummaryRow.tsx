import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Badge } from "@shared/ui/Badge";
import {
  formatDate,
  formatDistance,
  formatDuration,
  formatHeartRate,
  formatPace,
} from "@shared/lib/format";
import { getSportConfig } from "@shared/config/sport-config";
import { activityLocalDay, useAthleteTimezoneState } from "@shared/lib/training-day";
import { activityDisplayName } from "@features/activity/lib/activity-display-name";
import { toneStyle, workoutDomainFromActivity } from "@features/calendar/lib/workout-tone";
import { NO_VALUE } from "@shared/lib/use-data-state";
import type { ActivitySummary } from "@shared/types/activity";
import type { SessionClassificationItem } from "@features/activity/hooks/useSessionClassifications";

interface ActivitySummaryRowProps {
  readonly activity: ActivitySummary;
  readonly classification?: SessionClassificationItem | null;
  readonly href: string;
  readonly onClick?: () => void;
}

/**
 * 移动端单层分割列表行（双行紧凑排版：第一行标题+分类标签，第二行等宽核心数字）。
 */
export function ActivitySummaryRow({
  activity,
  classification,
  href,
  onClick,
}: ActivitySummaryRowProps) {
  const { timezone } = useAthleteTimezoneState();
  const sport = getSportConfig(activity.sport);
  const day = activityLocalDay(activity.start_time, timezone) || formatDate(activity.start_time);
  const className = classification?.session_classification.display_name ?? null;
  const domain = workoutDomainFromActivity(activity, className);
  const badgeVariant = toneStyle(domain).badge;

  return (
    <Link
      href={href}
      onClick={onClick}
      className="focus-ring row-press flex min-w-0 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-surface-overlay/60"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="session-card-label"
            className="truncate text-subheadline font-semibold text-text-primary"
          >
            {activityDisplayName(activity, classification)}
          </span>
          {className && className !== activityDisplayName(activity, classification) ? (
            <Badge dot variant={badgeVariant} data-testid="activity-table-classification">
              {className}
            </Badge>
          ) : null}
          {activity.is_race ? <Badge dot variant="warning">比赛</Badge> : null}
        </div>
        <div
          data-testid="session-card-metrics"
          className="num flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-caption1 text-text-secondary"
        >
          <span>{day}</span>
          <span>{sport.label}</span>
          {!sport.isStrength && activity.distance_m != null ? (
            <span className="font-medium text-text-primary">{formatDistance(activity.distance_m)}</span>
          ) : null}
          <span>{formatDuration(activity.duration_s)}</span>
          {!sport.isStrength && activity.avg_speed ? (
            <span>{formatPace(activity.avg_speed)}</span>
          ) : null}
          {activity.avg_hr != null ? <span>{formatHeartRate(activity.avg_hr)}</span> : null}
          <span>{activity.tss != null ? `TSS ${Math.round(activity.tss)}` : NO_VALUE}</span>
        </div>
      </div>
      <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
    </Link>
  );
}
