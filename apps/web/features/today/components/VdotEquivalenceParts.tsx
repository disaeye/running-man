"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { activityDetailUrl } from "@shared/config/training-nav";
import { formatClock, formatPaceFromSeconds } from "@shared/lib/format";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { cn } from "@shared/lib/utils";
import type { DistanceEquivalenceRow } from "../lib/vdot-equivalence";

function formatCompactDelta(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m === 0 ? `${rem}s` : `${m}'${String(rem).padStart(2, "0")}"`;
}

function PbDeltaPill({ deltaS }: { readonly deltaS: number }) {
  return (
    <span
      className={cn(
        "num rounded-full px-1.5 py-0.5 text-caption1 font-medium",
        deltaS > 0 ? "bg-tint-recovery text-domain-recovery" : "bg-surface-overlay text-text-secondary",
      )}
    >
      {deltaS > 0 ? `-${formatCompactDelta(deltaS)}` : deltaS === 0 ? "持平" : `+${formatCompactDelta(-deltaS)}`}
    </span>
  );
}

function PbCell({ row }: { readonly row: DistanceEquivalenceRow }) {
  if (!row.pbFormatted) return <span className="text-caption1 text-text-muted">{NO_VALUE}</span>;
  const content = (
    <>
      <span>{row.pbFormatted}</span>
      {row.deltaS != null ? <PbDeltaPill deltaS={row.deltaS} /> : null}
    </>
  );
  if (row.pbActivityId) {
    return (
      <Link
        href={activityDetailUrl(row.pbActivityId, "/")}
        aria-label={`${row.label} PB ${row.pbFormatted}，查看活动`}
        className="focus-ring num inline-flex min-h-11 min-w-11 flex-wrap items-center justify-end gap-x-1 rounded-md px-1 text-caption1 font-medium text-accent-strong hover:underline lg:min-h-10"
      >
        {content}
        <ChevronRight className="size-3.5 text-text-muted" aria-hidden="true" />
      </Link>
    );
  }
  return (
    <span className="num inline-flex items-center justify-end gap-1 text-caption1 font-medium text-text-primary">
      {content}
    </span>
  );
}

export function DistancePaceRuler({ rows }: { readonly rows: readonly DistanceEquivalenceRow[] }) {
  const comparisons = rows.map((row) => ({
    ...row,
    pbPace: row.pbTimeS != null && row.pbTimeS > 0 ? Math.round(row.pbTimeS * 1000 / row.distanceM) : null,
  }));
  const paces = comparisons.flatMap((row) => [row.equivalentPaceS, row.pbPace]).filter((pace): pace is number => pace != null);
  if (!paces.length) return null;
  const min = Math.min(...paces);
  const max = Math.max(...paces);
  const pos = (pace: number) => max > min ? 4 + 92 * (pace - min) / (max - min) : 50;
  return (
    <figure aria-label="四距离配速对比标尺" className="space-y-1 rounded-xl bg-surface-subtle px-3 py-2.5">
      <figcaption className="flex flex-wrap items-center gap-x-3 text-caption1 text-text-secondary">
        <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-fill-strain" aria-hidden="true" />等效</span>
        <span className="flex items-center gap-1.5"><i className="size-2 rotate-45 bg-fill-recovery" aria-hidden="true" />PB</span>
        <span className="ml-auto">快 → 慢 · /km</span>
      </figcaption>
      <ul className="divide-y divide-border-subtle">
        {comparisons.map((row) => (
          <li key={row.key} data-distance-ruler-row={row.key} className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-2 pb-2">
            <span className="text-caption1 font-semibold text-text-primary">{row.label}</span>
            <span className="num py-2 text-caption1 font-semibold text-text-primary">
              <span className="sr-only">等效 </span>
              {row.equivalentTimeS != null ? formatClock(row.equivalentTimeS) : NO_VALUE}
              {row.equivalentPaceS != null ? (
                <span className="ml-1 inline-block font-normal text-text-muted">{formatPaceFromSeconds(row.equivalentPaceS)}/km</span>
              ) : null}
            </span>
            <div className="flex justify-end text-right"><PbCell row={row} /></div>
            <div className="relative col-span-2 col-start-2 h-4">
              <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px bg-border-subtle" />
              {row.equivalentPaceS != null ? <span aria-hidden="true" className="absolute top-0 size-2 -translate-x-1/2 rounded-full bg-fill-strain" style={{ left: `${pos(row.equivalentPaceS)}%` }} /> : null}
              {row.pbPace != null ? (
                <>
                  <span aria-hidden="true" className="absolute bottom-0 size-2 -translate-x-1/2 rotate-45 bg-fill-recovery" style={{ left: `${pos(row.pbPace)}%` }} />
                  <span className="sr-only">PB 配速 {formatPaceFromSeconds(row.pbPace)}/km</span>
                </>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <div aria-hidden="true" className="num ml-12 flex justify-between text-caption1 text-text-muted">
        <span>{formatPaceFromSeconds(min)}</span><span>{max !== min ? formatPaceFromSeconds(max) : null}</span>
      </div>
    </figure>
  );
}
