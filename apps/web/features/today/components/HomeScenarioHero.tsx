"use client";

import Link from "next/link";
import { ArrowUpRight, CheckCircle2, RefreshCw, Sparkles } from "lucide-react";
import { useAgentAccess } from "@features/agent/useAgentAccess";
import { HeroCard } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { activityDetailUrl } from "@shared/config/training-nav";
import { formatPaceFromSeconds } from "@shared/lib/format";
import type { ActivitySummary } from "@shared/types/activity";
import type { BaselineCorridorItem } from "../lib/athlete-corridors";
import type { CoachRecommendation } from "../hooks/useCoachContext";
import type { HomeScenarioState } from "../lib/home-scenario";
import { workoutTypeLabel } from "../lib/session-label";

interface EvidenceChip {
  readonly label: string;
  readonly value: string;
}

export interface HomeScenarioHeroProps {
  readonly state: HomeScenarioState;
  readonly assessedScore: number | null;
  readonly corridors: readonly BaselineCorridorItem[];
  readonly latestPmc: { readonly tsb: number; readonly acwr: number | null } | null;
  readonly recentLoadTss7d: number | null;
  readonly vdot: number | null;
  readonly decision: CoachRecommendation | null;
  readonly completedToday: ActivitySummary | null;
  readonly syncing: boolean;
  readonly onSync: () => void;
}

function buildEvidenceChips(props: HomeScenarioHeroProps): EvidenceChip[] {
  const chips: EvidenceChip[] = [];
  if (props.state.scenario === "readiness_only") {
    for (const c of props.corridors) {
      if (c.status !== "missing" && c.valueText && c.valueText !== "—" && c.valueText !== "--") {
        chips.push({
          label: c.label,
          value: c.unit ? `${c.valueText} ${c.unit}` : c.valueText,
        });
      }
    }
    return chips.slice(0, 4);
  }
  if (props.latestPmc) {
    const tsb = Math.round(props.latestPmc.tsb);
    chips.push({ label: "状态 TSB", value: `${tsb >= 0 ? "+" : ""}${tsb}` });
    if (props.latestPmc.acwr != null) {
      chips.push({ label: "负荷比 ACWR", value: props.latestPmc.acwr.toFixed(2) });
    }
  }
  if (props.recentLoadTss7d != null && props.recentLoadTss7d > 0) {
    chips.push({ label: "近 7 天负荷", value: `${Math.round(props.recentLoadTss7d)} TSS` });
  }
  if (props.vdot != null) {
    chips.push({ label: "当前跑力", value: `VDOT ${props.vdot.toFixed(1)}` });
  }
  return chips.slice(0, 4);
}

function formatCompletedMetrics(act: ActivitySummary): string {
  const parts: string[] = [];
  if (act.distance_m != null && act.distance_m > 0) {
    parts.push(`${(act.distance_m / 1000).toFixed(2)} km`);
  }
  if (act.avg_speed != null && act.avg_speed > 0) {
    parts.push(`${formatPaceFromSeconds(Math.round(1000 / act.avg_speed))}/km`);
  }
  if (act.avg_hr != null && act.avg_hr > 0) {
    parts.push(`${Math.round(act.avg_hr)} bpm`);
  }
  return parts.join(" · ");
}

export function HomeScenarioHero(props: HomeScenarioHeroProps) {
  const { state, assessedScore, decision, completedToday, syncing, onSync } = props;
  const { access } = useAgentAccess();
  const chips = buildEvidenceChips(props);
  const paceCeiling = decision?.pace_targets
    ? `${formatPaceFromSeconds(decision.pace_targets.min_s_per_km)}–${formatPaceFromSeconds(decision.pace_targets.max_s_per_km)}/km`
    : null;

  return (
    <HeroCard
      as="section"
      padding="lg"
      data-testid="home-readiness-hero"
      data-home-scenario={state.scenario}
      className="gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant={state.verdict.tone} dot>
            {state.verdict.badge}
          </Badge>
          {state.scenario === "readiness_only" && assessedScore != null ? (
            <span className="num text-caption1 font-semibold text-text-secondary">
              就绪度 {Math.round(assessedScore)}
            </span>
          ) : null}
        </div>
        {state.scenario === "activity_only" ? (
          <span className="text-caption1 text-text-muted">基于近期跑步负荷评估</span>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <h2 className="text-title3 font-semibold leading-snug tracking-tight text-text-primary sm:text-title2">
          {state.verdict.headline}
        </h2>
        <p
          data-testid="home-readiness-reason"
          className="text-subheadline leading-relaxed text-text-secondary"
        >
          {state.verdict.detail}
        </p>
      </div>

      {chips.length > 0 ? (
        <div
          data-testid="home-evidence-chips"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
        >
          {chips.map((chip) => (
            <div
              key={chip.label}
              className="rounded-xl border border-border-subtle/80 bg-surface-card/80 px-3 py-2.5"
            >
              <div className="text-caption1 text-text-muted">{chip.label}</div>
              <div className="num mt-0.5 text-subheadline font-semibold text-text-primary">
                {chip.value}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {completedToday ? (
        <div className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-surface-card/90 p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-caption1 font-medium text-domain-recovery">
              <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
              <span>今日已完成</span>
            </div>
            <div className="truncate text-subheadline font-semibold text-text-primary">
              {completedToday.name?.trim() || workoutTypeLabel(completedToday.sport)}
            </div>
            <div className="num text-caption1 text-text-secondary">
              {formatCompletedMetrics(completedToday)}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              href={activityDetailUrl(completedToday.activity_id, "/")}
              data-testid="home-primary-cta"
              className="focus-ring tactile inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-4 text-subheadline font-medium text-on-primary shadow-[var(--shadow-card)] hover:opacity-95 lg:min-h-10"
            >
              <span>复盘 / 记录体感</span>
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </Link>
            {access.enabled ? (
              <Link
                href="/agent"
                className="focus-ring tactile inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-card px-3.5 text-subheadline font-medium text-text-primary hover:bg-surface-active lg:min-h-10"
              >
                <Sparkles className="size-4 text-accent-strong" aria-hidden="true" />
                <span>让教练复盘</span>
              </Link>
            ) : null}
          </div>
        </div>
      ) : state.scenario === "stale" ? (
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <Button
            type="button"
            onClick={onSync}
            disabled={syncing}
            data-testid="home-primary-cta"
          >
            <RefreshCw className={`size-4 ${syncing ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>{syncing ? "同步中…" : "立即同步最新数据"}</span>
          </Button>
          <Link
            href="/training"
            className="focus-ring tactile inline-flex min-h-11 items-center gap-1 rounded-xl border border-border-subtle bg-surface-card px-4 text-subheadline font-medium text-text-secondary hover:text-text-primary lg:min-h-10"
          >
            <span>查看训练记录</span>
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-3 border-t border-border-subtle/80 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-caption1 text-text-secondary">
            {paceCeiling ? (
              <>
                今日参考配速区：<span className="num font-semibold text-text-primary">{paceCeiling}</span>
              </>
            ) : (
              "结合体感控制呼吸与心率，不强追配速。"
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {access.enabled ? (
              <Link
                href="/agent"
                data-testid="home-primary-cta"
                className="focus-ring tactile inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-4 text-subheadline font-medium text-on-primary shadow-[var(--shadow-card)] hover:opacity-95 lg:min-h-10"
              >
                <Sparkles className="size-4" aria-hidden="true" />
                <span>问教练今天怎么练</span>
              </Link>
            ) : (
              <Link
                href="/training"
                data-testid="home-primary-cta"
                className="focus-ring tactile inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-4 text-subheadline font-medium text-on-primary shadow-[var(--shadow-card)] hover:opacity-95 lg:min-h-10"
              >
                <span>查看近期训练</span>
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      )}
    </HeroCard>
  );
}
