import { getSportConfig } from "@shared/config/sport-config";
import { HEART_RATE_UNIT } from "@shared/config/terms";
import { formatPaceFromSeconds } from "@shared/lib/format";
import { Badge } from "@shared/ui/Badge";
import { Card } from "@shared/ui/Card";
import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import type { PublicActivity } from "../hooks/useShareActivity";
import { sportIconFor } from "../lib/sport-icon";
import { ShareShell } from "./ShareShell";

function pacePerKm(activity: PublicActivity): number | null {
  if (activity.distance_m == null || activity.duration_s == null) return null;
  if (activity.distance_m <= 0 || activity.duration_s <= 0) return null;
  return activity.duration_s / (activity.distance_m / 1000);
}

/**
 * 公开单次活动分享视图（独立只读卡片，与站内遥测卡片同源对齐）。
 */
export function ShareActivityView({ activity }: { readonly activity: PublicActivity }) {
  const config = getSportConfig(activity.sport);
  const pace = config.isStrength ? null : pacePerKm(activity);

  const items: StatItem[] = config.isStrength
    ? [
        {
          key: "duration",
          label: "时长",
          value: activity.duration_s != null ? String(Math.round(activity.duration_s / 60)) : null,
          unit: "分钟",
        },
        {
          key: "hr",
          label: "平均心率",
          value: activity.avg_hr != null ? String(Math.round(activity.avg_hr)) : null,
          unit: HEART_RATE_UNIT,
        },
      ]
    : [
        {
          key: "distance",
          label: "距离",
          value: activity.distance_m != null ? (activity.distance_m / 1000).toFixed(1) : null,
          unit: "km",
        },
        {
          key: "duration",
          label: "时长",
          value: activity.duration_s != null ? String(Math.round(activity.duration_s / 60)) : null,
          unit: "分钟",
        },
        {
          key: "pace",
          label: "平均配速",
          value: pace != null ? formatPaceFromSeconds(pace) : null,
          unit: "/km",
        },
        ...(activity.avg_hr != null
          ? [
              {
                key: "hr",
                label: "平均心率",
                value: String(Math.round(activity.avg_hr)),
                unit: HEART_RATE_UNIT,
              },
            ]
          : []),
      ];

  return (
    <ShareShell>
      <Card padding="lg" className="w-full max-w-2xl" data-testid="share-activity-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant="neutral" className="inline-flex items-center gap-1.5" data-testid="share-sport-badge">
            {sportIconFor(activity.sport)}
            {config.label}
          </Badge>
          <p className="num text-caption1 text-text-muted">{activity.date}</p>
        </div>

        <h1 className="mt-3 text-title1 font-semibold tracking-tight text-text-primary">
          {activity.name ?? config.label}
        </h1>

        <StatStrip items={items} columns={items.length <= 2 ? 2 : 4} className="mt-5" />

        {activity.elevation_gain_m != null ? (
          <p className="mt-3 text-caption1 text-text-muted">
            累计爬升 {Math.round(activity.elevation_gain_m)} m
          </p>
        ) : null}
      </Card>
    </ShareShell>
  );
}
