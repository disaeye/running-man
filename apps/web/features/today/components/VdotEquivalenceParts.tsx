"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { activityDetailUrl } from "@shared/config/training-nav";
import { formatClock, formatPaceFromSeconds } from "@shared/lib/format";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { cn } from "@shared/lib/utils";
import type { DistanceEquivalenceRow } from "../lib/vdot-equivalence";
import { GAP_EPSILON_S, buildGapDomain, formatGapLabel, gapPercent } from "../lib/pace-ruler";

/**
 * 差距的三个方向。颜色只表示方向：PB 快于等效用达标蓝，慢于等效用中性灰，
 * 不把「慢」画成警示色——长距离 PB 慢于折算本身不是越界。
 */
function gapTone(deltaS: number) {
  if (deltaS < -GAP_EPSILON_S) {
    return { word: "快", bar: "bg-fill-recovery", pill: "bg-tint-recovery text-domain-recovery" };
  }
  if (deltaS > GAP_EPSILON_S) {
    return { word: "慢", bar: "bg-text-muted", pill: "bg-surface-overlay text-text-secondary" };
  }
  return { word: "持平", bar: "bg-text-muted", pill: "bg-surface-overlay text-text-secondary" };
}

function GapPill({ deltaS }: { readonly deltaS: number }) {
  const tone = gapTone(deltaS);
  const label = tone.word === "持平" ? tone.word : `${tone.word} ${formatGapLabel(Math.abs(deltaS))}`;
  return (
    <span className={cn("num inline-block whitespace-nowrap rounded-full px-1.5 py-0.5 text-caption1 font-medium", tone.pill)}>
      {label}
    </span>
  );
}

function PbCell({ row }: { readonly row: DistanceEquivalenceRow }) {
  if (!row.pbFormatted) return <span className="text-caption1 text-text-muted">{NO_VALUE}</span>;
  // 差距胶囊在链接之外：链接只包住 PB 成绩本身，下划线不会划过胶囊。
  const link = row.pbActivityId ? (
    <Link
      href={activityDetailUrl(row.pbActivityId, "/")}
      aria-label={`${row.label} PB ${row.pbFormatted}，查看活动`}
      className="focus-ring num inline-flex min-h-11 min-w-11 items-center justify-end gap-0.5 rounded-lg px-1 text-caption1 font-medium text-accent-strong hover:underline lg:min-h-10"
    >
      <span>{row.pbFormatted}</span>
      <ChevronRight className="size-3.5 text-text-muted" aria-hidden="true" />
    </Link>
  ) : (
    <span className="num px-1 text-caption1 font-medium text-text-primary">{row.pbFormatted}</span>
  );
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-1">
      {row.deltaS != null ? <GapPill deltaS={row.deltaS} /> : null}
      {link}
    </div>
  );
}

/**
 * 差距条：中线是等效成绩，条形从等效伸向 PB——向左表示 PB 更快，向右表示更慢。
 * 四个距离共用同一个单侧量程，条的长度可以横向比较。
 */
function GapBar({ deltaS, domain }: { readonly deltaS: number | null; readonly domain: number }) {
  // 轨道中线两侧各占一半：单侧量程映射到 50% 的宽度，条形永远不会越出轨道。
  const width = deltaS != null && Math.abs(deltaS) > GAP_EPSILON_S ? gapPercent(deltaS, domain) / 2 : 0;
  const tone = gapTone(deltaS ?? 0);
  const end = deltaS != null && deltaS < 0 ? 50 - width : 50 + width;
  return (
    <div className="relative col-span-3 h-3" aria-hidden="true">
      <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border-subtle" />
      {width > 0 ? (
        <>
          <span
            className={cn("absolute top-1/2 h-1 -translate-y-1/2 rounded-full", tone.bar)}
            style={{ left: `${Math.min(50, end)}%`, width: `${width}%` }}
          />
          <span
            className={cn("absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full", tone.bar)}
            style={{ left: `${end}%` }}
          />
        </>
      ) : null}
      <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-text-secondary" />
    </div>
  );
}

export function DistanceGapList({ rows }: { readonly rows: readonly DistanceEquivalenceRow[] }) {
  if (!rows.some((row) => row.equivalentTimeS != null)) return null;
  const domain = buildGapDomain(rows.map((row) => row.deltaS).filter((delta): delta is number => delta != null));
  return (
    <figure aria-label="四距离等效与 PB 差距" className="space-y-2.5 bg-surface-subtle px-3 py-3">
      <figcaption className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption1 text-text-secondary">
        <span className="flex items-center gap-1.5">
          <i className="h-3 w-0.5 rounded-full bg-text-secondary" aria-hidden="true" />
          等效成绩
        </span>
        <span className="flex items-center gap-1.5">
          <i className="h-1 w-3 rounded-full bg-text-muted" aria-hidden="true" />
          与 PB 的差距
        </span>
        <span className="ml-auto text-text-muted">← PB 更快 · PB 更慢 →</span>
      </figcaption>
      <ul>
        {rows.map((row) => (
          <li
            key={row.key}
            data-distance-ruler-row={row.key}
            className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 border-t border-border-subtle pt-3 first:border-t-0 first:pt-0"
          >
            <span className="text-caption1 font-semibold text-text-primary">{row.label}</span>
            <span className="num whitespace-nowrap text-caption1 font-semibold text-text-primary">
              <span className="sr-only">等效 </span>
              {row.equivalentTimeS != null ? formatClock(row.equivalentTimeS) : NO_VALUE}
              {row.equivalentPaceS != null ? (
                <span className="ml-1 font-normal text-text-muted">{formatPaceFromSeconds(row.equivalentPaceS)}/km</span>
              ) : null}
            </span>
            <PbCell row={row} />
            <GapBar deltaS={row.deltaS} domain={domain} />
          </li>
        ))}
      </ul>
    </figure>
  );
}
