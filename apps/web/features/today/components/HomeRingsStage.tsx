"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@shared/lib/utils";
import type { CoachContext } from "../hooks/useCoachContext";
import type { HomeScenarioState } from "../lib/home-scenario";
import type { WellnessPoint } from "@features/health/hooks/useWellness";

interface RingItem {
  readonly label: string;
  readonly valueText: string;
  readonly pct: number;
  readonly strokeVar: string;
  readonly dotClass: string;
  readonly note: string;
}

interface HomeRingsStageProps {
  readonly scenarioState: HomeScenarioState;
  readonly assessedScore: number | null;
  readonly readiness: CoachContext["readiness"] | null;
  readonly wellness90d: readonly WellnessPoint[];
  readonly vdot: number | null;
  readonly latestPmc: { readonly tsb: number; readonly acwr: number | null } | null;
  readonly recentLoadTss7d: number | null;
}

function clampPct(v: number): number {
  return Math.max(8, Math.min(100, Math.round(v)));
}

function buildRingItems(props: HomeRingsStageProps): readonly RingItem[] {
  const { assessedScore, readiness, wellness90d, vdot, latestPmc, recentLoadTss7d } = props;
  const latestWell = wellness90d.length > 0 ? wellness90d[wellness90d.length - 1] : null;
  const sleepSecs = readiness?.readings?.sleep_secs?.value ?? latestWell?.sleep_secs ?? null;
  const hrvVal = readiness?.readings?.hrv?.value ?? latestWell?.hrv ?? null;
  const rhrVal = readiness?.readings?.resting_hr?.value ?? latestWell?.resting_hr ?? null;
  const hasWellness = assessedScore != null || sleepSecs != null || hrvVal != null;

  if (hasWellness) {
    const score = assessedScore ?? 75;
    const sleepH = sleepSecs != null ? sleepSecs / 3600 : null;
    const loadVal = recentLoadTss7d ?? null;
    return [
      {
        label: "恢复",
        valueText: assessedScore != null ? `${Math.round(score)}%` : "--",
        pct: assessedScore != null ? clampPct(score) : 18,
        strokeVar: "var(--color-fill-recovery)",
        dotClass: "bg-fill-recovery",
        note: [
          hrvVal != null ? `HRV ${Math.round(hrvVal)} ms` : null,
          rhrVal != null ? `静息心率 ${Math.round(rhrVal)} bpm` : null,
        ]
          .filter(Boolean)
          .join(" · ") || "基于近期恢复与负荷评估",
      },
      {
        label: "睡眠",
        valueText: sleepH != null ? `${sleepH.toFixed(1)}h` : "--",
        pct: sleepH != null ? clampPct((sleepH / 8.5) * 100) : 18,
        strokeVar: "var(--color-fill-sleep)",
        dotClass: "bg-fill-sleep",
        note: sleepH != null ? `昨夜睡眠 ${sleepH.toFixed(1)} 小时` : "暂未同步昨夜睡眠",
      },
      {
        label: "7天负荷",
        valueText: loadVal != null ? `${Math.round(loadVal)}` : "--",
        pct: loadVal != null ? clampPct((loadVal / 550) * 100) : 18,
        strokeVar: "var(--color-fill-strain)",
        dotClass: "bg-fill-strain",
        note: loadVal != null ? `近 7 天累计训练负荷 ${Math.round(loadVal)} TSS` : "暂未记录 7 天负荷",
      },
    ];
  }

  const tsb = latestPmc?.tsb ?? null;
  return [
    {
      label: "跑力",
      valueText: vdot != null ? vdot.toFixed(1) : "--",
      pct: vdot != null ? clampPct(((vdot - 30) / 35) * 100) : 20,
      strokeVar: "var(--color-fill-sleep)",
      dotClass: "bg-fill-sleep",
      note: vdot != null ? `当前估算跑力 VDOT ${vdot.toFixed(1)}` : "完成更多有氧跑以估算跑力",
    },
    {
      label: "状态",
      valueText: tsb != null ? `${tsb >= 0 ? "+" : ""}${Math.round(tsb)}` : "--",
      pct: tsb != null ? clampPct(55 + tsb * 1.5) : 20,
      strokeVar: "var(--color-fill-recovery)",
      dotClass: "bg-fill-recovery",
      note: tsb != null ? `体能状态 TSB ${tsb >= 0 ? "+" : ""}${Math.round(tsb)}` : "暂无 PMC 状态数据",
    },
    {
      label: "7天负荷",
      valueText: recentLoadTss7d != null ? `${Math.round(recentLoadTss7d)}` : "--",
      pct: recentLoadTss7d != null ? clampPct((recentLoadTss7d / 550) * 100) : 20,
      strokeVar: "var(--color-fill-strain)",
      dotClass: "bg-fill-strain",
      note: recentLoadTss7d != null ? `近 7 天累计负荷 ${Math.round(recentLoadTss7d)} TSS` : "近 7 天暂无训练负荷",
    },
  ];
}

/**
 * WHOOP 风格无框三圆环主视觉 + 底部极简一句话结论/教练跳转条。
 */
export function HomeRingsStage(props: HomeRingsStageProps) {
  const [selectedIdx, setSelectedIdx] = useState<number>(-1);
  const items = buildRingItems(props);
  const r = 35;
  const circ = 2 * Math.PI * r;
  const activeRing = selectedIdx >= 0 ? items[selectedIdx] ?? null : null;

  const verdictLead = activeRing
    ? `${activeRing.label} ${activeRing.valueText}`
    : props.scenarioState.verdict.headline || "今日状态已就绪";
  const verdictSub = activeRing
    ? activeRing.note
    : props.scenarioState.verdict.detail || "点击进入 AI 教练查看训练建议";
  const dotClass = activeRing ? activeRing.dotClass : "bg-fill-recovery";

  return (
    <section aria-label="今日核心状态" data-testid="home-readiness-hero" className="flex flex-col gap-2.5 pt-1">
      <div className="grid grid-cols-3 gap-2">
        {items.map((item, idx) => {
          const offset = circ * (1 - item.pct / 100);
          const selected = idx === selectedIdx;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => setSelectedIdx((prev) => (prev === idx ? -1 : idx))}
              className={cn(
                "focus-ring tactile flex flex-col items-center rounded-2xl px-1 py-2 transition-colors",
                selected ? "bg-surface-card" : "hover:bg-surface-card/50",
              )}
            >
              <div className="relative flex size-[84px] items-center justify-center">
                <svg className="size-[84px] -rotate-90" viewBox="0 0 84 84" aria-hidden="true">
                  <circle
                    cx="42"
                    cy="42"
                    r={r}
                    fill="none"
                    stroke="var(--color-border-default)"
                    strokeWidth="7"
                  />
                  <circle
                    cx="42"
                    cy="42"
                    r={r}
                    fill="none"
                    stroke={item.strokeVar}
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={circ.toFixed(1)}
                    strokeDashoffset={offset.toFixed(1)}
                    className="transition-[stroke-dashoffset] duration-300 ease-out"
                  />
                </svg>
                <span className="num pointer-events-none absolute text-headline font-bold tracking-tight text-text-primary">
                  {item.valueText}
                </span>
              </div>
              <span
                className={cn(
                  "mt-1.5 text-caption1 transition-colors",
                  selected ? "font-semibold text-text-primary" : "font-medium text-text-secondary",
                )}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      <Link
        href="/agent"
        data-testid="home-primary-cta"
        className="focus-ring tactile flex items-center justify-between gap-2 border-y border-border-subtle px-1 py-2.5 text-caption1 transition-opacity hover:opacity-85"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", dotClass)} />
          <span className="truncate text-text-secondary">
            <strong className="font-semibold text-text-primary">{verdictLead}</strong>
            {" · "}
            {verdictSub}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
      </Link>
    </section>
  );
}
