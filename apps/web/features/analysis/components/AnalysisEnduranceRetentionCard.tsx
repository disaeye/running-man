"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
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
 * 「能力演进」中的四距离耐力等效与 PB 对照表（精简解释，聚焦实测对照）。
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
        <h2 className="text-subheadline font-semibold text-text-primary">
          四距离等效与 PB 对比
        </h2>
        <div className="flex flex-wrap items-center gap-1.5">
          {vdot != null ? <Badge variant="info">VDOT {vdot.toFixed(1)}</Badge> : null}
          {retentionPct != null ? (
            <Badge dot variant={retentionPct < 92 ? "warning" : "success"}>
              耐力保留 {retentionPct}%
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="divide-y divide-border-subtle">
        {rows.map((row) => (
          <div
            key={row.key}
            className="grid min-h-12 grid-cols-[3.25rem_1fr_auto] items-center gap-2 py-2 text-subheadline"
          >
            <span className="inline-flex h-6 w-11 items-center justify-center rounded-full bg-surface-overlay text-caption1 font-semibold text-text-primary">
              {row.label}
            </span>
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
                  className="focus-ring num inline-flex min-h-11 items-center gap-1 rounded-lg px-1 text-caption1 font-medium text-accent-strong hover:underline lg:min-h-10"
                >
                  <span>PB {row.pbFormatted}</span>
                  {row.pbVdot != null ? (
                    <span className="rounded-full bg-surface-overlay px-1.5 py-0.5 text-text-secondary">
                      {row.pbVdot.toFixed(1)}
                    </span>
                  ) : null}
                  <ChevronRight className="size-3.5 text-text-muted" aria-hidden="true" />
                </Link>
              ) : (
                <span className="text-caption1 text-text-muted">{NO_VALUE}</span>
              )}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
