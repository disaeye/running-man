"use client";

import useSWR from "swr";
import { PageCard } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { callOrvalValidated } from "@shared/api/orval-adapter";
import { getPeriodizationApiV1PlanPeriodizationGet } from "@shared/api/generated/clients";
import * as Generated from "@shared/api/generated/model";
import { z } from "zod";
import { phaseLabel } from "@features/goals/lib/phase-labels";
import { PlanRevisionsEntry } from "./PlanRevisionsEntry";

const PHASE_PALETTE = [
  { block: "bg-surface-card text-text-secondary shadow-[var(--shadow-card)]", dot: "bg-fill-warm", active: "bg-primary text-on-primary shadow-[var(--shadow-card)] font-semibold" },
  { block: "bg-tint-warm text-domain-warm", dot: "bg-fill-warm", active: "bg-primary text-on-primary shadow-[var(--shadow-card)] font-semibold" },
  { block: "bg-tint-strain text-domain-strain", dot: "bg-fill-strain", active: "bg-primary text-on-primary shadow-[var(--shadow-card)] font-semibold" },
  { block: "bg-tint-recovery text-domain-recovery", dot: "bg-fill-recovery", active: "bg-primary text-on-primary shadow-[var(--shadow-card)] font-semibold" },
] as const;

export function GoalPhases({
  goalId,
  today,
  onGenerate,
}: {
  goalId: string;
  today: string;
  onGenerate?: () => void;
}) {
  const { data, error, isLoading } = useSWR<Generated.TrainingPhaseResponseOutput[]>(["/plan/periodization", goalId], {
    fetcher: () => callOrvalValidated((fetcher) => getPeriodizationApiV1PlanPeriodizationGet({ goal_id: goalId }, {}, fetcher), z.array(Generated.TrainingPhaseResponse)),
  });
  const phases = data ?? [];
  const weeksOf = (phase: Generated.TrainingPhaseResponseOutput) =>
    Math.max(1, Math.round((new Date(phase.end_date).getTime() - new Date(phase.start_date).getTime()) / 604800000) + 1);
  const totalWeeks = phases.reduce((sum, phase) => sum + weeksOf(phase), 0);

  return (
    <PageCard
      title="训练阶段"
      indicatorTone="strain"
      className="h-full"
      action={<PlanRevisionsEntry goalId={goalId} />}
    >
      {isLoading ? (
        <p className="text-subheadline text-text-muted">正在读取阶段…</p>
      ) : error ? (
        <p role="alert" className="text-subheadline text-error">{error.message}</p>
      ) : phases.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-subheadline text-text-muted">尚未生成训练阶段。生成周期计划后将在此展示各阶段周次与跑量分配。</p>
          {onGenerate ? (
            <Button type="button" variant="secondary" size="sm" onClick={onGenerate}>
              生成训练计划
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex h-9 gap-1.5 overflow-hidden rounded-xl bg-surface-subtle p-1">
            {phases.map((phase, idx) => {
              const weeks = weeksOf(phase);
              const done = phase.end_date < today;
              const current = phase.start_date <= today && phase.end_date >= today;
              const tone = PHASE_PALETTE[idx % PHASE_PALETTE.length]!;
              return (
                <div
                  key={phase.phase_id}
                  title={`${phaseLabel(phase.name)} ${phase.start_date} – ${phase.end_date}`}
                  className={`flex min-w-0 items-center justify-center rounded-lg px-2 text-caption1 font-medium transition-opacity ${
                    current
                      ? tone.active
                      : done
                        ? `${tone.block} opacity-60`
                        : tone.block
                  }`}
                  style={{ width: `${(weeks / totalWeeks) * 100}%` }}
                >
                  <span className="truncate">{phaseLabel(phase.name)}</span>
                </div>
              );
            })}
          </div>

          <div className="divide-y divide-border-subtle">
            {phases.map((phase, idx) => {
              const active = phase.start_date <= today && phase.end_date >= today;
              const done = phase.end_date < today;
              const tone = PHASE_PALETTE[idx % PHASE_PALETTE.length]!;
              return (
                <div key={phase.phase_id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`size-2 shrink-0 rounded-full ${
                        active ? "bg-fill-strain" : done ? "bg-fill-recovery" : tone.dot
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-subheadline font-medium text-text-primary">
                        <span>{phaseLabel(phase.name)}</span>
                        <span className="num text-caption1 font-normal text-text-muted">{weeksOf(phase)} 周</span>
                        {active ? <Badge dot variant="accent">当前阶段</Badge> : null}
                      </div>
                      <div className="num text-caption1 text-text-muted">{phase.start_date} – {phase.end_date}</div>
                    </div>
                  </div>
                  {phase.target_weekly_distance_m != null ? (
                    <span className="num shrink-0 text-caption1 font-medium text-text-secondary">
                      {(phase.target_weekly_distance_m / 1000).toFixed(0)} km/周
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </PageCard>
  );
}
