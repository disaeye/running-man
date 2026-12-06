import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Badge } from "@shared/ui/Badge";
import { SportGlyph } from "@shared/ui/SportGlyph";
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
import { sharedElementStyle } from "@shared/lib/shared-element";
import { MiniRouteThumbnail } from "@features/activity/components/MiniRouteThumbnail";
import { toneStyle, workoutDomainFromActivity } from "@features/calendar/lib/workout-tone";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { cn } from "@shared/lib/utils";
import type { ActivitySummary } from "@shared/types/activity";
import type { SessionClassificationItem } from "@features/activity/hooks/useSessionClassifications";

interface ActivitySummaryRowProps {
  readonly activity: ActivitySummary;
  readonly classification?: SessionClassificationItem | null;
  readonly href: string;
  readonly onClick?: () => void;
}

/**
 * 移动端单层分割列表行：运动图标徽章 + 双行指标 + 真实 GPS 迷你轨迹缩略图。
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
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span
          aria-hidden="true"
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-full",
            domain === "warm"
              ? "bg-tint-warm text-domain-warm"
              : domain === "recovery"
                ? "bg-tint-recovery text-domain-recovery"
                : "bg-surface-overlay text-text-secondary",
          )}
        >
          <SportGlyph sport={activity.sport} className="size-4" />
        </span>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              data-testid="session-card-label"
              className="truncate text-subheadline font-semibold text-text-primary"
              title={activityDisplayName(activity, classification)}
              // 与详情页标题成对：点进去时标题连续过渡，而不是整页淡入。
              style={sharedElementStyle("activity-title", activity.activity_id)}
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
            {!sport.isStrength && activity.distance_m != null ? (
              <span
                className="font-medium text-text-primary"
                style={sharedElementStyle("activity-distance", activity.activity_id)}
              >
                {formatDistance(activity.distance_m)}
              </span>
            ) : null}
            <span>{formatDuration(activity.duration_s)}</span>
            {!sport.isStrength && activity.avg_speed ? (
              <span>{formatPace(activity.avg_speed)}</span>
            ) : null}
            {activity.avg_hr != null ? <span>{formatHeartRate(activity.avg_hr)}</span> : null}
            <span>{activity.tss != null ? `TSS ${Math.round(activity.tss)}` : NO_VALUE}</span>
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <MiniRouteThumbnail
          polyline={activity.summary_polyline}
          sportColor={sport.color}
          className="!h-11 !w-14 sm:!h-12 sm:!w-16"
        />
        <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
      </div>
    </Link>
  );
}
