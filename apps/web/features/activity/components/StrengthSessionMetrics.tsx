"use client";

import { Card } from "@shared/ui/Card";
import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { formatClock } from "@shared/lib/format";

export function StrengthSessionMetrics({
  durationS,
  calories,
  avgHeartRate,
  rpe,
}: {
  readonly durationS: number | null;
  readonly calories: number | null;
  readonly avgHeartRate: number | null;
  readonly rpe: number | null;
}) {
  const items: readonly StatItem[] = [
    { key: "duration", label: "训练时长", value: durationS == null ? null : formatClock(durationS) },
    { key: "hr", label: "平均心率", value: avgHeartRate == null ? null : String(Math.round(avgHeartRate)), unit: "bpm" },
    { key: "kcal", label: "热量消耗", value: calories == null ? null : String(Math.round(calories)), unit: "kcal" },
    { key: "rpe", label: "自感用力度", value: rpe == null ? null : rpe.toFixed(1), unit: "/10" },
  ];

  return (
    <Card padding="none" data-testid="strength-session-metrics">
      <div className="border-b border-border-subtle px-4 py-3 sm:px-5">
        <h2 className="text-subheadline font-semibold text-text-primary">本次训练摘要</h2>
      </div>
      <div className="p-4 sm:p-5">
        <StatStrip items={items} columns={4} compact bordered={false} />
      </div>
    </Card>
  );
}
