"use client";

import { formatPaceFromSeconds } from "@shared/lib/format";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { cn } from "@shared/lib/utils";
import type { TrainingPaceRange, TrainingPaces } from "../hooks/useAbility";
import { buildPaceDomain, pacePercent, type PaceDomain } from "../lib/pace-ruler";

interface PaceZoneSpec {
  readonly key: keyof TrainingPaces;
  readonly code: string;
  readonly name: string;
  /** Daniels 训练强度分区的用途，一行说清这个区间练什么。 */
  readonly purpose: string;
  /** 与间歇结构图同一套强度色：轻松/马拉松用蓝，阈值用紫，间歇/重复用琥珀。 */
  readonly bar: string;
}

const PACE_ZONES: readonly PaceZoneSpec[] = [
  { key: "easy", code: "E", name: "轻松", purpose: "有氧基础", bar: "bg-fill-recovery/55" },
  { key: "marathon", code: "M", name: "马拉松", purpose: "比赛配速", bar: "bg-fill-recovery" },
  { key: "threshold", code: "T", name: "乳酸阈", purpose: "约一小时强度", bar: "bg-chart-load" },
  { key: "interval", code: "I", name: "间歇", purpose: "最大摄氧量", bar: "bg-fill-warm/85" },
  { key: "repetition", code: "R", name: "重复", purpose: "速度与经济性", bar: "bg-fill-warm" },
] as const;

function validRange(range: TrainingPaceRange | null | undefined) {
  const min = range?.min_s_per_km;
  const max = range?.max_s_per_km;
  return min != null && max != null && Number.isFinite(min) && Number.isFinite(max) && min > 0 && max >= min
    ? { min, max }
    : null;
}

/**
 * 刻度标签的密度按轨道宽度分档：手机只标每 2 分钟一条，`sm` 起每分钟一条。
 * 用类名而不是测量宽度来决定显示与否，标尺在 SSR 与首屏上就是最终样子。
 */
function tickLabelClass(index: number): string | null {
  if (index % 4 === 0) return null;
  if (index % 2 === 0) return "hidden sm:block";
  return "hidden";
}

/** 一条轨道：整半分钟刻度做底，色带画在配速区间所在的位置。 */
function ZoneTrack({
  range,
  bar,
  domain,
}: {
  readonly range: { min: number; max: number } | null;
  readonly bar: string;
  readonly domain: PaceDomain;
}) {
  return (
    <div className="relative h-2.5 rounded-full bg-surface-overlay" aria-hidden="true">
      {domain.ticks.map((tick) => (
        <span
          key={tick}
          className="absolute inset-y-0 w-px -translate-x-1/2 bg-border-default"
          style={{ left: `${pacePercent(domain, tick)}%` }}
        />
      ))}
      {range ? (
        <span
          className={cn("absolute inset-y-0 min-w-1.5 rounded-full", bar)}
          style={{
            left: `${pacePercent(domain, range.min)}%`,
            width: `${pacePercent(domain, range.max) - pacePercent(domain, range.min)}%`,
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * 五区配速标尺：五个强度共用一条「快 → 慢」的配速轴，色带的位置就是配速区间，
 * 轴下方给出整半分钟刻度，读数不靠猜。每行是「名称 · 用途 + 配速区间」，
 * 色带独占一行，轨道在手机上也保持整宽。
 */
export function PaceZoneRuler({ trainingPaces }: { readonly trainingPaces: TrainingPaces | null }) {
  const zones = PACE_ZONES.map((zone) => ({ ...zone, range: validRange(trainingPaces?.[zone.key]) }));
  const domain = buildPaceDomain(zones.flatMap((zone) => (zone.range ? [zone.range.min, zone.range.max] : [])));
  if (!domain) {
    return (
      <p className="rounded-xl bg-surface-subtle px-3 py-3 text-caption1 leading-relaxed text-text-secondary">
        记录一次比赛成绩或阈值配速后，这里会给出五个训练强度的配速区间。
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <ul role="list" aria-label="五区训练配速阶梯，配速从左至右变慢" className="space-y-3">
        {zones.map((zone) => (
          <li key={zone.key} className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="text-caption1 text-text-primary">
                <span className="font-semibold">
                  {zone.code} {zone.name}
                </span>
                <span className="ml-1.5 text-text-muted">{zone.purpose}</span>
              </span>
              <span className="num text-caption1 font-semibold text-text-primary">
                {zone.range
                  ? `${formatPaceFromSeconds(zone.range.min)}–${formatPaceFromSeconds(zone.range.max)}`
                  : NO_VALUE}
              </span>
            </div>
            <ZoneTrack range={zone.range} bar={zone.bar} domain={domain} />
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2" aria-hidden="true">
        <span className="shrink-0 text-caption1 text-text-muted">快</span>
        <div className="relative h-4 min-w-0 flex-1">
          {domain.ticks.map((tick, index) => {
            const hidden = tickLabelClass(index);
            if (hidden === "hidden") return null;
            const position = pacePercent(domain, tick);
            const align =
              position <= 0 ? "" : position >= 100 ? "-translate-x-full" : "-translate-x-1/2";
            return (
              <span
                key={tick}
                className={cn(
                  "num absolute top-0.5 whitespace-nowrap text-caption1 text-text-muted",
                  align,
                  hidden,
                )}
                style={{ left: `${position}%` }}
              >
                {formatPaceFromSeconds(tick)}
              </span>
            );
          })}
        </div>
        <span className="shrink-0 text-caption1 text-text-muted">慢</span>
      </div>
    </div>
  );
}
