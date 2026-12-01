"use client";

import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { DateRangePicker } from "@shared/ui/DateRangePicker";
import { getSportConfig } from "@shared/config/sport-config";
import type { ActivityFilterState } from "./ActivityFilters";

export type ActivityIntensity = "all" | "easy" | "moderate" | "hard" | "unknown";

export const INTENSITY_LABELS: Record<ActivityIntensity, string> = {
  all: "全部强度",
  easy: "轻松",
  moderate: "中等",
  hard: "高强度",
  unknown: "强度未知",
};

const INTENSITY_OPTIONS: { value: ActivityIntensity; label: string }[] = [
  { value: "all", label: INTENSITY_LABELS.all },
  { value: "easy", label: INTENSITY_LABELS.easy },
  { value: "moderate", label: INTENSITY_LABELS.moderate },
  { value: "hard", label: INTENSITY_LABELS.hard },
  { value: "unknown", label: INTENSITY_LABELS.unknown },
];

interface ActivityFilterControlsProps {
  readonly filters: ActivityFilterState;
  readonly sports: readonly string[];
  readonly sourceOptions: readonly string[];
  readonly activeCount: number;
  readonly secondaryCount: number;
  readonly showMore: boolean;
  readonly compactSheet?: boolean;
  readonly onToggleMore: () => void;
  readonly onPatch: (patch: Partial<ActivityFilterState>) => void;
  readonly onReset?: () => void;
}

const selectCls =
  "focus-ring min-h-11 w-full rounded-lg border border-border-default bg-surface-overlay/50 px-3 py-1.5 text-base text-text-primary hover:bg-surface-overlay md:min-h-10 md:w-auto md:text-subheadline";

/** 筛选控件集合：桌面端内联展开，移动端收拢到 FilterSheet，避免重复控件冲突。 */
export function ActivityFilterControls({
  filters,
  sports,
  sourceOptions,
  activeCount,
  secondaryCount,
  showMore,
  compactSheet = false,
  onToggleMore,
  onPatch,
  onReset,
}: ActivityFilterControlsProps) {
  const showSecondary = compactSheet || showMore;

  return (
    <>
      <DateRangePicker
        from={filters.from}
        to={filters.to}
        onChange={(from, to) => onPatch({ from, to })}
        showQuickRanges={compactSheet}
      />

      <select
        aria-label="活动类型"
        value={filters.sport}
        onChange={(e) => onPatch({ sport: e.target.value })}
        className={selectCls}
      >
        <option value="all">全部类型</option>
        {sports.map((key) => (
          <option key={key} value={key}>
            {getSportConfig(key).label}
          </option>
        ))}
      </select>

      <select
        aria-label="训练强度"
        value={filters.intensity}
        onChange={(e) => onPatch({ intensity: e.target.value as ActivityIntensity })}
        className={selectCls}
      >
        {INTENSITY_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>

      <button
        type="button"
        aria-pressed={filters.gpsOnly}
        title="仅显示含 GPS 轨迹的活动"
        onClick={() => onPatch({ gpsOnly: !filters.gpsOnly })}
        className={`focus-ring min-h-11 min-w-11 rounded-lg border px-3 text-subheadline transition-colors md:min-h-10 md:min-w-10 ${
          filters.gpsOnly
            ? "border-accent/40 bg-accent/10 font-semibold text-accent-strong"
            : "border-border-default bg-surface-overlay/50 text-text-secondary hover:bg-surface-overlay"
        }`}
      >
        {compactSheet ? "仅看含 GPS 轨迹" : "GPS"}
      </button>

      {!compactSheet ? (
        <button
          type="button"
          aria-expanded={showMore}
          onClick={onToggleMore}
          className={`focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-subheadline transition-colors md:min-h-10 ${
            showMore || secondaryCount > 0
              ? "border-accent/40 bg-accent/10 text-accent-strong"
              : "border-border-default bg-surface-overlay/50 text-text-secondary hover:bg-surface-overlay"
          }`}
        >
          <SlidersHorizontal className="size-3.5" aria-hidden="true" />
          <span>更多{secondaryCount > 0 ? ` (${secondaryCount})` : ""}</span>
        </button>
      ) : null}

      {showSecondary ? (
        <>
          <select
            aria-label="活动分类"
            value={filters.race ?? "all"}
            onChange={(e) => onPatch({ race: e.target.value as ActivityFilterState["race"] })}
            className={selectCls}
          >
            <option value="all">全部训练</option>
            <option value="training">日常训练</option>
            <option value="race">比赛</option>
          </select>

          {sourceOptions.length > 0 ? (
            <select
              aria-label="数据来源"
              value={filters.source}
              onChange={(e) => onPatch({ source: e.target.value })}
              className={selectCls}
            >
              <option value="all">全部来源</option>
              {sourceOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          ) : null}
        </>
      ) : null}

      {activeCount > 0 && onReset ? (
        <button
          type="button"
          onClick={onReset}
          className="focus-ring inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-caption1 text-text-muted hover:bg-surface-overlay hover:text-text-primary md:min-h-10"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          <span>重置</span>
        </button>
      ) : null}
    </>
  );
}
