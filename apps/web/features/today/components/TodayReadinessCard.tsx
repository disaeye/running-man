"use client";

import { useState } from "react";
import { apiFetch } from "@shared/lib/api";
import { zoneFor } from "@shared/lib/metric-zone";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { Card } from "@shared/ui/Card";
import { Badge, type BadgeVariant } from "@shared/ui/Badge";
import { LinearGauge, type LinearGaugeBand } from "@shared/ui/LinearGauge";
import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { READINESS_LEVEL_LABEL } from "@features/today/lib/readiness-level";
import type { CoachReadiness } from "@features/today/hooks/useCoachContext";

const SORENESS_OPTS = [
  { score: 1, label: "1 无" },
  { score: 2, label: "2 轻" },
  { score: 3, label: "3 中" },
  { score: 4, label: "4 重" },
] as const;

const READINESS_BADGE: Record<string, BadgeVariant> = {
  high: "success",
  moderate: "accent",
  recovery: "warning",
  rest: "error",
};

const READINESS_BANDS: readonly LinearGaugeBand[] = [
  { key: "rest", fromPct: 0, toPct: 40, toneClass: "bg-z5/85" },
  { key: "mod", fromPct: 40, toPct: 70, toneClass: "bg-fill-warm/85" },
  { key: "high", fromPct: 70, toPct: 100, toneClass: "bg-fill-recovery/90" },
];

export interface TodayReadinessCardProps {
  readonly todayKey: string;
  readonly readiness: CoachReadiness | null;
  readonly score: number | null;
  readonly latestPmc: { readonly tsb: number; readonly acwr: number | null } | null;
  readonly soreness: number | null;
  readonly onSorenessUpdated: () => void;
}

export function TodayReadinessCard({
  todayKey,
  readiness,
  score,
  latestPmc,
  soreness,
  onSorenessUpdated,
}: TodayReadinessCardProps) {
  const [savingSoreness, setSavingSoreness] = useState(false);
  const [optimisticSoreness, setOptimisticSoreness] = useState<number | null | undefined>(undefined);
  const activeSoreness = optimisticSoreness !== undefined ? optimisticSoreness : soreness;

  const hrv = readiness?.readings?.hrv ?? null;
  const rhr = readiness?.readings?.resting_hr ?? null;
  const sleep = readiness?.readings?.sleep_secs ?? null;
  const observedOn = hrv?.observedOn ?? rhr?.observedOn ?? sleep?.observedOn ?? null;
  const levelLabel = readiness?.level ? READINESS_LEVEL_LABEL[readiness.level] : "未评估";
  const levelBadge: BadgeVariant = readiness?.level
    ? (READINESS_BADGE[readiness.level] ?? "neutral")
    : "neutral";

  const toggleSoreness = async (val: number) => {
    const next = activeSoreness === val ? null : val;
    setOptimisticSoreness(next);
    setSavingSoreness(true);
    try {
      await apiFetch("/wellness/ratings", {
        method: "PUT",
        body: JSON.stringify({ day: todayKey, soreness: next }),
      });
      onSorenessUpdated();
    } finally {
      setSavingSoreness(false);
    }
  };

  const tsbZone = zoneFor("tsb", latestPmc?.tsb);
  const acwrZone = zoneFor("acwr", latestPmc?.acwr);
  const readingItems: readonly StatItem[] = [
    {
      key: "hrv",
      label: "HRV",
      tone: "recovery",
      value: hrv?.value != null ? String(Math.round(hrv.value)) : null,
      unit: "ms",
      delta: hrv?.delta != null ? `${hrv.delta >= 0 ? "+" : ""}${Math.round(hrv.delta)} ms 较基线` : null,
      deltaTone: hrv?.delta != null ? (hrv.delta >= 0 ? "positive" : "warn") : undefined,
      termKey: "HRV",
    },
    {
      key: "rhr",
      label: "静息心率",
      tone: "warm",
      value: rhr?.value != null ? String(Math.round(rhr.value)) : null,
      unit: "bpm",
      delta: rhr?.delta != null ? `${rhr.delta >= 0 ? "+" : ""}${Math.round(rhr.delta)} bpm 较基线` : null,
      deltaTone: rhr?.delta != null ? (rhr.delta <= 0 ? "positive" : "warn") : undefined,
      termKey: "RHR",
    },
    {
      key: "sleep",
      label: "昨晚睡眠",
      tone: "sleep",
      value: sleep?.value != null ? (sleep.value / 3600).toFixed(1) : null,
      unit: "h",
      delta: sleep?.value != null ? (sleep.value >= 25200 ? "睡眠充足 ≥7h" : "睡眠偏短 <7h") : null,
      deltaTone: sleep?.value != null ? (sleep.value >= 25200 ? "positive" : "warn") : undefined,
    },
    {
      key: "tsb",
      label: "状态 TSB",
      tone: "strain",
      value: latestPmc ? String(Math.round(latestPmc.tsb)) : null,
      delta:
        latestPmc?.acwr != null
          ? `ACWR ${latestPmc.acwr.toFixed(2)}${acwrZone ? ` · ${acwrZone.shortLabel}` : ""}`
          : tsbZone?.label ?? null,
      deltaTone:
        acwrZone?.tone === "safe"
          ? "positive"
          : acwrZone?.tone === "danger"
            ? "negative"
            : acwrZone?.tone === "caution"
              ? "warn"
              : undefined,
      termKey: "TSB",
    },
  ];

  return (
    <Card data-testid="home-recovery" className="h-full justify-between gap-3">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3" data-testid="home-decision">
          <div className="space-y-1">
            <span className="flex items-center gap-1.5 text-caption1 font-medium text-text-secondary">
              <span aria-hidden="true" className="h-3.5 w-1 shrink-0 rounded-full bg-fill-recovery" />
              今日就绪度
            </span>
            <div className="flex items-baseline gap-2">
              <span className="num text-metric-lg font-semibold text-text-primary">
                {score != null ? Math.round(score) : NO_VALUE}
              </span>
              <Badge dot variant={levelBadge}>{levelLabel}</Badge>
            </div>
          </div>
          {observedOn ? (
            <span className="num text-caption1 text-text-muted">观测 {observedOn}</span>
          ) : null}
        </div>

        <LinearGauge
          valuePct={score}
          bands={READINESS_BANDS}
          leftLabel="0 需休整"
          centerLabel="40 调整 · 70 充沛"
          rightLabel="100"
          ariaLabel="今日就绪度 0 至 100 分线性刻度"
        />

        <div data-testid="home-readings">
          <StatStrip items={readingItems} columns={2} compact bordered={false} />
        </div>
      </div>

      <div className="space-y-2 border-t border-border-subtle pt-3">
        <div className="flex items-center justify-between text-caption1 text-text-muted">
          <span>肌肉酸痛度</span>
          {activeSoreness != null ? (
            <span className="num text-text-secondary">已记录 {activeSoreness} 级</span>
          ) : null}
        </div>
        <div className="grid grid-cols-4 gap-2" role="group" aria-label="记录今日酸痛度">
          {SORENESS_OPTS.map((opt) => {
            const selected = activeSoreness === opt.score;
            return (
              <button
                key={opt.score}
                type="button"
                disabled={savingSoreness}
                onClick={() => void toggleSoreness(opt.score)}
                aria-pressed={selected}
                className={`tactile focus-ring min-h-11 rounded-lg border text-caption1 font-medium transition-colors lg:min-h-10 ${
                  selected
                    ? "border-primary/45 bg-tint-strain font-semibold text-accent-strong"
                    : "border-transparent bg-surface-subtle text-text-secondary hover:bg-surface-overlay hover:text-text-primary"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </Card>
  );
}
