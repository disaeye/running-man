"use client";

import { useState } from "react";
import Link from "next/link";
import { useSWRConfig } from "swr";
import { SlidersHorizontal } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { useToast } from "@shared/ui/Toast";
import { apiErrorMessage, apiFetch } from "@shared/lib/api";
import { formatDate } from "@shared/lib/format";
import { invalidatePlanDependents } from "@features/data/lib/invalidate-after-sync";
import type { PlanAdjustment } from "@features/goals/hooks/usePlanAdjustments";

export function HomePendingAdjustmentBanner({
  adjustments,
  onDecided,
}: {
  readonly adjustments: readonly PlanAdjustment[];
  readonly onDecided: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();
  const { mutate } = useSWRConfig();

  const pending = adjustments.filter((item) => item.status === "pending");
  const first = pending[0];
  if (!first) return null;

  async function decide(action: "accept" | "keep") {
    if (!first) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/plan/adjustments/${first.adjustment_id}/${action}`, { method: "POST" });
      await invalidatePlanDependents(mutate);
      toast(action === "accept" ? "已应用计划调整" : "已保留原计划", "success");
      onDecided();
    } catch (caught) {
      setError(apiErrorMessage(caught, "处理计划调整失败"));
    } finally {
      setBusy(false);
    }
  }

  const pctRounded = Math.round(first.adjustment_pct);
  const pctLabel = `${pctRounded > 0 ? "+" : ""}${pctRounded}% 负荷`;

  return (
    <Card padding="sm" data-testid="home-pending-adjustment" className="gap-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SlidersHorizontal className="size-4 shrink-0 text-warning" aria-hidden="true" />
          <Badge variant="warning">{pctLabel}</Badge>
          <span className="truncate text-subheadline font-medium text-text-primary">
            {first.event_date ? `${formatDate(first.event_date)} · ` : ""}
            {first.event_title ?? "近期训练课表"}
          </span>
          <span className="truncate text-caption1 text-text-secondary">
            {(first.triggers.map((t) => t.detail).join("；") || first.trigger_summary).replace(/,\s*/g, "，")}
          </span>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void decide("accept")}>
            {busy ? "处理中" : "采纳调整"}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void decide("keep")}>
            保持原计划
          </Button>
          <Link
            href="/goals"
            className="inline-flex min-h-11 items-center px-2 text-caption1 font-medium text-accent-strong hover:underline"
          >
            查看目标
          </Link>
        </div>
      </div>
      {error ? <p role="alert" className="text-caption1 text-error">{error}</p> : null}
    </Card>
  );
}
