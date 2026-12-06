"use client";

import { Activity, Flame, Gauge, HeartPulse } from "lucide-react";
import { formatPaceFromSeconds } from "@shared/lib/format";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { cn } from "@shared/lib/utils";
import { Badge, type BadgeVariant } from "@shared/ui/Badge";
import { ReadinessArcGauge, type ReadinessArcLevel } from "@shared/ui/ReadinessArcGauge";
import type { BaselineCorridorItem } from "../lib/athlete-corridors";
import { tierLabel, type AthleteGradePayload } from "../lib/grade-label";

const CORRIDOR_ICON = {
  hrv: HeartPulse,
  rhr: Activity,
  tsb: Gauge,
  acwr: Flame,
} as const;

interface HeroStatusSpotlightProps {
  readonly assessedScore: number | null;
  readonly level: ReadinessArcLevel;
  readonly levelLabel: string;
  readonly levelBadge: BadgeVariant;
  readonly reasonText: string;
  readonly vdot: number | null;
  readonly deltaVdot: number | null;
  readonly thresholdPaceS: number | null;
  readonly lthr: number | null;
  readonly vo2max: number | null;
  readonly vo2maxObservedOn: string | null;
  readonly grade: AthleteGradePayload | null;
}

function deltaCaption(deltaVdot: number | null): { text: string; tone: string } | null {
  if (deltaVdot == null || Math.abs(deltaVdot) < 0.1) return null;
  const sign = deltaVdot > 0 ? `+${deltaVdot.toFixed(1)}` : deltaVdot.toFixed(1);
  return {
    text: sign,
    tone: deltaVdot > 0 ? "font-medium text-domain-recovery" : "font-medium text-domain-warm",
  };
}

function StatusMetricsRow({
  vdot,
  deltaVdot,
  thresholdPaceS,
  lthr,
  vo2max,
  vo2maxObservedOn,
}: Pick<
  HeroStatusSpotlightProps,
  "vdot" | "deltaVdot" | "thresholdPaceS" | "lthr" | "vo2max" | "vo2maxObservedOn"
>) {
  const delta = deltaCaption(deltaVdot);
  const paceValue = thresholdPaceS != null ? formatPaceFromSeconds(thresholdPaceS) : NO_VALUE;

  return (
    <div
      aria-label="当前核心状态指标"
      className="grid grid-cols-3 divide-x divide-border-subtle border-t border-border-subtle pt-2 sm:pt-2.5"
    >
      <div className="min-w-0 pr-2">
        <div className="text-caption1 text-text-muted">跑力 VDOT</div>
        <div className="mt-0.5 flex items-baseline gap-1.5">
          {/* 展示级数字：28px 在 103px 宽的格子里放得下 "47.5"，但必须不换行 */}
          <span className="num whitespace-nowrap text-conclusion font-bold tracking-tight text-text-primary sm:text-metric-lg">
            {vdot != null ? vdot.toFixed(1) : NO_VALUE}
          </span>
          {delta ? <span className={cn("num whitespace-nowrap text-caption1", delta.tone)}>{delta.text}</span> : null}
        </div>
      </div>

      <div className="min-w-0 px-2 sm:px-3">
        <div className="flex items-baseline justify-between gap-1 text-caption1 text-text-muted">
          <span>
            阈值配速
            {thresholdPaceS != null ? <span className="num ml-0.5 sm:hidden">/km</span> : null}
          </span>
          {lthr != null ? <span className="num hidden sm:inline">LTHR {Math.round(lthr)}</span> : null}
        </div>
        <div className="num mt-0.5 whitespace-nowrap text-conclusion font-bold tracking-tight text-text-primary sm:text-metric-lg">
          {paceValue}
          {thresholdPaceS != null ? (
            <span className="ml-0.5 hidden text-caption1 font-normal text-text-muted sm:inline">/km</span>
          ) : null}
        </div>
      </div>

      <div className="min-w-0 pl-2 sm:pl-3">
        <div className="flex items-baseline justify-between gap-1 text-caption1 text-text-muted">
          <span>VO2max</span>
          {vo2max != null && vo2maxObservedOn ? (
            <span className="num hidden sm:inline">{vo2maxObservedOn.slice(5)}</span>
          ) : null}
        </div>
        <div className="num mt-0.5 whitespace-nowrap text-conclusion font-bold tracking-tight text-text-primary sm:text-metric-lg">
          {vo2max != null ? vo2max.toFixed(1) : NO_VALUE}
        </div>
      </div>
    </div>
  );
}

export function HeroStatusSpotlight({
  assessedScore,
  level,
  levelLabel,
  levelBadge,
  reasonText,
  vdot,
  deltaVdot,
  thresholdPaceS,
  lthr,
  vo2max,
  vo2maxObservedOn,
  grade,
}: HeroStatusSpotlightProps) {
  const tier = grade?.grade?.tier ? tierLabel(grade.grade.tier) : null;
  const agePct = grade?.age_graded_pct != null ? `${grade.age_graded_pct.toFixed(1)}%` : null;

  return (
    <section
      data-testid="home-recovery"
      aria-label="今日就绪度"
      className="space-y-2.5 bg-surface-subtle/90 p-3 sm:space-y-3"
    >
      <div className="flex items-center gap-3 sm:gap-4">
        <ReadinessArcGauge
          score={assessedScore}
          level={assessedScore != null ? level : null}
          size={112}
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge dot variant={levelBadge}>{levelLabel}</Badge>
            {tier ? (
              <Badge variant="info">
                {tier}
                {agePct ? ` · ${agePct}` : ""}
              </Badge>
            ) : null}
          </div>

          <p data-testid="home-readiness-reason" className="break-words text-caption1 text-text-secondary sm:text-footnote">
            {reasonText}
          </p>
        </div>
      </div>

      <StatusMetricsRow
        vdot={vdot}
        deltaVdot={deltaVdot}
        thresholdPaceS={thresholdPaceS}
        lthr={lthr}
        vo2max={vo2max}
        vo2maxObservedOn={vo2maxObservedOn}
      />
    </section>
  );
}

export function HeroCorridorGrid({ corridors }: { readonly corridors: readonly BaselineCorridorItem[] }) {
  return (
    <div data-testid="home-readings" className="grid grid-cols-2 gap-2 sm:gap-2.5">
      {corridors.map((c) => {
        const isWarn = c.status === "warn";
        const isMissing = c.status === "missing";
        const Icon = CORRIDOR_ICON[c.key];
        const reading = isMissing ? "暂无读数" : [c.valueText, c.unit].filter(Boolean).join(" ");
        const summary = [c.label, reading, c.rangeLabel, isWarn && "关注"].filter(Boolean).join("；");
        const band = c.bandStartPct == null || c.bandWidthPct == null ? null : {
          start: c.bandStartPct,
          end: Math.min(98, c.bandStartPct + c.bandWidthPct),
        };

        return (
          <div
            key={c.key}
            data-corridor={c.key}
            role="img"
            aria-label={summary}
            title={summary}
            className={cn(
              "space-y-2 p-3",
              // 依据区：短板格保留语义描边与图标色，但不再整块铺橙——首屏杏色
              // 实测 12%，读起来像报错页。
              isWarn ? "border-l-2 border-domain-warm bg-surface-subtle/90" : "bg-surface-subtle/90",
            )}
          >
            <div className="flex items-center gap-2" aria-hidden="true">
              <Icon className={cn("size-4 shrink-0", isWarn ? "text-domain-warm" : "text-text-secondary")} />
              <span className="num text-title3 font-semibold text-text-primary sm:text-title2">
                {c.valueText}
                {!isMissing && c.unit ? (
                  <span className="ml-1 text-caption1 font-normal text-text-muted">{c.unit}</span>
                ) : null}
              </span>
            </div>

            <div className="relative h-2 w-full overflow-visible rounded-full bg-surface-overlay" aria-hidden="true">
              {band ? (
                <span
                  style={{ left: `${band.start}%`, width: `${band.end - band.start}%` }}
                  className={cn(
                    "absolute inset-y-0 rounded-full border-x-2 border-text-muted/35",
                    isWarn ? "bg-band-warm" : "bg-band-recovery",
                  )}
                />
              ) : null}
              {c.markerPct != null ? (
                <span
                  style={{ left: `${c.markerPct}%` }}
                  className={cn(
                    // A read-only marker, not a thumb: a vertical tick crossing the
                    // track, exactly like `LinearGauge`. A round knob with a white
                    // ring is what a slider looks like, and this 2×2 grid is
                    // `role="img"` — an affordance a reader would try to drag.
                    "absolute top-1/2 h-4 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full",
                    isWarn ? "bg-fill-warm" : "bg-text-primary",
                  )}
                />
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
