"use client";

import Link from "next/link";
import { Card } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { activityDetailUrl } from "@shared/config/training-nav";
import { formatClock, formatPaceFromSeconds } from "@shared/lib/format";
import { usePersonalRecords } from "@features/performance/hooks/usePersonalRecords";
import { buildDistanceEquivalenceRows } from "@features/today/lib/vdot-equivalence";
import { cn } from "@shared/lib/utils";

interface AnalysisEnduranceRetentionCardProps {
  readonly vdot: number | null;
  readonly highlight?: boolean;
}

/**
 * 「能力演进」中承接首页「有氧跑力 VDOT」与「长距离耐力保留率」的深度对照表：
 * 展示 5K / 10K / 半马 / 全马 当前 VDOT 等效成绩、历史实测 PB 及各距真实 VDOT，揭示短距速度与长距耐力落差。
 */
export function AnalysisEnduranceRetentionCard({
  vdot,
  highlight = false,
}: AnalysisEnduranceRetentionCardProps) {
  const records = usePersonalRecords();
  const rows = buildDistanceEquivalenceRows(vdot, records.data);

  const shortVdots = rows
    .filter((r) => r.key === "5k" || r.key === "10k")
    .map((r) => r.pbVdot)
    .filter((v): v is number => v != null);
  const longVdots = rows
    .filter((r) => r.key === "hm" || r.key === "fm")
    .map((r) => r.pbVdot)
    .filter((v): v is number => v != null);
  const retentionPct =
    shortVdots.length > 0 && longVdots.length > 0
      ? Math.max(0, Math.min(105, Math.round((Math.max(...longVdots) / Math.max(...shortVdots)) * 100)))
      : null;

  return (
    <Card
      padding="md"
      className={cn("space-y-3", highlight ? "ring-1 ring-accent/40" : "")}
      data-testid="analysis-endurance-retention"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-subheadline font-semibold text-text-primary">
              四距离耐力保留与 VDOT 等效拆解
            </h2>
            {vdot != null ? (
              <Badge variant="info">当前 VDOT {vdot.toFixed(1)}</Badge>
            ) : null}
            {retentionPct != null ? (
              <Badge dot variant={retentionPct < 92 ? "warning" : "success"}>
                长距离耐力保留 {retentionPct}%
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-caption1 text-text-muted">
            {retentionPct == null
              ? "需短距离 (5K/10K) 与长距离 (半马/全马) 实测才可计算"
              : retentionPct < 92
                ? "长距离耐力弱于短距离速度"
                : "短长距离耐力均衡"}
          </p>
        </div>
      </div>

      <div className="divide-y divide-border-subtle rounded-xl bg-surface-subtle px-3">
        {rows.map((row) => (
          <div
            key={row.key}
            className="grid min-h-12 grid-cols-[3.5rem_1fr_auto] items-center gap-2 py-2.5 text-subheadline"
          >
            <span className="font-semibold text-text-primary">{row.label}</span>
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
              <span className="num whitespace-nowrap font-semibold text-text-primary">
                {row.equivalentTimeS != null ? formatClock(row.equivalentTimeS) : NO_VALUE}
              </span>
              {row.equivalentPaceS != null ? (
                <span className="num whitespace-nowrap text-caption1 text-text-muted">
                  {formatPaceFromSeconds(row.equivalentPaceS)}/km
                </span>
              ) : null}
            </div>
            <div className="text-right">
              {row.pbFormatted && row.pbActivityId ? (
                <Link
                  href={activityDetailUrl(row.pbActivityId, "/analysis?tab=performance&focus=endurance")}
                  className="focus-ring num inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-caption1 font-medium text-accent-strong hover:underline lg:min-h-8"
                >
                  <span>PB {row.pbFormatted}</span>
                  {row.pbVdot != null ? (
                    <span className="rounded-full bg-surface-overlay px-1.5 py-0.5 text-text-secondary">
                      VDOT {row.pbVdot.toFixed(1)}
                    </span>
                  ) : null}
                </Link>
              ) : (
                <span className="text-caption1 text-text-muted">无 {row.label} 实测</span>
              )}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
