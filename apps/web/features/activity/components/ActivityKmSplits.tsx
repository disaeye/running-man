"use client";

import { useMemo, useState } from "react";
import type { StreamMap } from "@shared/types/activity";
import type { ActivityLap } from "@features/activity/hooks/useActivityLaps";
import { buildTimeline, splitByDistance, validSplitSampleTime } from "@features/activity/lib/splits";
import { fastestPaceIndex } from "@features/activity/components/SplitRow";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { formatDistance, formatPaceFromSeconds } from "@shared/lib/format";
import { NO_VALUE } from "@shared/lib/use-data-state";

interface SplitItem {
  index: number;
  timeSec?: number | null;
  paceSec: number | null;
  avgHr: number | null;
  distanceKm: number;
  partial: boolean;
}

type SplitMode = "laps" | "km";

export function ActivityKmSplits({
  streams,
  laps = [],
  intervalSummary = [],
  onSelectTime,
}: {
  streams: StreamMap;
  laps?: readonly ActivityLap[];
  intervalSummary?: readonly string[];
  onSelectTime?: (timeSec: number) => void;
}) {
  const hasLaps = laps.length > 1;
  const lapsAreAutoKm =
    hasLaps && laps.every((lap) => lap.distance_m != null && Math.abs(lap.distance_m - 1000) <= 150);
  const [picked, setPicked] = useState<SplitMode | null>(null);
  const [expanded, setExpanded] = useState(false);
  const mode: SplitMode = picked ?? (hasLaps && !lapsAreAutoKm ? "laps" : "km");

  const timeline = useMemo(() => buildTimeline(streams), [streams]);
  const splits = useMemo<SplitItem[]>(() => {
    if (mode === "laps" && hasLaps) {
      return laps.map((lap) => ({
        index: lap.lap_index + 1,
        paceSec: lap.avg_pace && lap.avg_pace > 0 ? lap.avg_pace : null,
        avgHr: lap.avg_hr != null ? Math.round(lap.avg_hr) : null,
        distanceKm: (lap.distance_m ?? 0) / 1000,
        partial: false,
      }));
    }

    return splitByDistance(timeline, 1000).map((row, index) => ({
      index: index + 1,
      timeSec: validSplitSampleTime(streams, row.startTime, row.endTime),
      paceSec: row.avgSpeed && row.avgSpeed > 0 ? 1000 / row.avgSpeed : null,
      avgHr: row.avgHr != null ? Math.round(row.avgHr) : null,
      distanceKm: row.distanceM / 1000,
      partial: row.distanceM < 999,
    }));
  }, [timeline, streams, laps, mode, hasLaps]);

  if (splits.length === 0) {
    return <p className="text-subheadline text-text-muted">暂无分段数据</p>;
  }

  const speeds = splits.map((s) => (s.paceSec && s.paceSec > 0 ? 1000 / s.paceSec : null));
  const distances = splits.map((s) => s.distanceKm * 1000);
  const bestIdx = fastestPaceIndex(
    speeds,
    mode === "km" ? { distances, strideM: 1000 } : undefined,
  );
  const fastestPace = bestIdx >= 0 ? (splits[bestIdx]?.paceSec ?? 0) : 0;
  let slowestIdx = -1;
  let slowestPace = 0;
  splits.forEach((s, idx) => {
    if (s.paceSec == null || s.paceSec <= 0) return;
    if (mode === "km" && s.distanceKm < 0.5) return;
    if (s.paceSec > slowestPace) {
      slowestPace = s.paceSec;
      slowestIdx = idx;
    }
  });
  if (slowestIdx === bestIdx) slowestIdx = -1;

  let weightedDist = 0;
  let weightedSec = 0;
  for (const s of splits) {
    if (s.paceSec != null && s.paceSec > 0 && s.distanceKm > 0) {
      weightedDist += s.distanceKm;
      weightedSec += s.paceSec * s.distanceKm;
    }
  }
  const averagePace = weightedDist > 0 ? weightedSec / weightedDist : null;

  const canCollapse = splits.length > 8;
  const visibleSplits = canCollapse && !expanded ? splits.slice(0, 6) : splits;

  return (
    <div className="space-y-3" data-testid="activity-splits">
      <div className="flex flex-wrap items-center justify-between gap-2 text-caption1 text-text-muted">
        {hasLaps ? (
          <SegmentedTabs
            asTabs
            ariaLabel="分段模式"
            options={[
              { value: "laps" as const, label: "按圈" },
              { value: "km" as const, label: "每公里" },
            ]}
            value={mode}
            onChange={(value) => { setPicked(value); setExpanded(false); }}
          />
        ) : (
          <span>每公里</span>
        )}
        <span className="num">
          {splits.length} {mode === "laps" && hasLaps ? "圈" : "段"} · 分段均配速{" "}
          {averagePace ? formatPaceFromSeconds(Math.round(averagePace)) : NO_VALUE}
        </span>
      </div>

      {mode === "laps" && intervalSummary.length > 0 ? (
        <p className="text-caption1 text-text-muted">来源分组：{intervalSummary.join("、")}</p>
      ) : null}

      <div className="grid grid-cols-[2.25rem_minmax(0,1fr)_3.25rem_7.75rem] items-center gap-2 border-b border-border-subtle pb-1.5 text-caption1 text-text-muted">
        <span>{mode === "laps" && hasLaps ? "圈" : "分段"}</span>
        <span>配速对比</span>
        <span className="text-right">配速</span>
        <span className="text-right">心率 · 距离</span>
      </div>

      <div className="max-h-[360px] space-y-1 overflow-y-auto pr-1">
        {visibleSplits.map((split, pos) => {
          const pace = split.paceSec;
          const origIdx = canCollapse && !expanded ? pos : splits.indexOf(split);
          const isFastest = origIdx === bestIdx && pace != null;
          const isSlowest = origIdx === slowestIdx && pace != null;
          const barPct = pace && fastestPace ? Math.min(100, Math.max(15, (fastestPace / pace) * 100)) : 0;

          return (
            <button
              key={split.index}
              type="button"
              disabled={split.timeSec == null || !onSelectTime}
              aria-label={`查看第 ${split.index} 段运动流`}
              onClick={() => { if (split.timeSec != null) onSelectTime?.(split.timeSec); }}
              className={`focus-ring grid min-h-11 w-full grid-cols-[2.25rem_minmax(0,1fr)_3.25rem_7.75rem] items-center gap-2 rounded-lg px-1.5 text-left text-caption1 hover:bg-surface-active disabled:cursor-default lg:min-h-10 ${
                isFastest ? "bg-tint-recovery/55" : ""
              }`}
            >
              <span className={`num flex items-center gap-1 ${isFastest ? "font-semibold text-domain-recovery" : isSlowest ? "font-medium text-domain-warm" : "text-text-muted"}`}>
                <span>{split.index}</span>
                {isFastest ? <span className="size-1.5 rounded-full bg-fill-recovery" title="最快分段" aria-label="最快" /> : null}
                {isSlowest ? <span className="size-1.5 rounded-full bg-fill-warm" title="最慢分段" aria-label="最慢" /> : null}
              </span>
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface-overlay">
                <div
                  className={`h-full rounded-full ${isFastest ? "bg-fill-recovery" : isSlowest ? "bg-fill-warm" : "bg-primary/45"}`}
                  style={{ width: `${barPct}%` }}
                />
              </div>
              <span className={`num text-right font-medium ${isFastest ? "text-domain-recovery" : isSlowest ? "text-domain-warm" : "text-text-primary"}`}>
                {pace ? formatPaceFromSeconds(Math.round(pace)) : NO_VALUE}
              </span>
              <span className="num text-right text-text-muted">
                {split.avgHr != null ? `${split.avgHr} bpm` : NO_VALUE} ·{" "}
                <span className={split.partial ? "text-warning" : undefined}>{formatDistance(split.distanceKm * 1000)}</span>
              </span>
            </button>
          );
        })}
        {canCollapse ? (
          <div className="pt-1 text-center">
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="tactile focus-ring min-h-11 rounded-lg px-4 text-caption1 font-medium text-accent-strong hover:bg-surface-overlay lg:min-h-10"
            >
              {expanded
                ? "收起长分段列表"
                : `展开全部 ${splits.length} ${mode === "laps" && hasLaps ? "圈" : "段"}（其余 ${splits.length - 6} ${mode === "laps" && hasLaps ? "圈" : "段"}）`}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
