"use client";

import { DateRangePicker } from "@shared/ui/DateRangePicker";

export type RangePreset = "28" | "84" | "180" | "custom";

const RANGE_OPTIONS: readonly { value: RangePreset; label: string }[] = [
  { value: "28", label: "4周" },
  { value: "84", label: "12周" },
  { value: "180", label: "半年" },
  { value: "custom", label: "自定义" },
];

interface AnalysisRangePanelProps {
  readonly activeRangeValue: RangePreset;
  readonly custom: boolean;
  readonly effectiveCustom: { readonly from: string; readonly to: string };
  readonly onRangeChange: (next: RangePreset) => void;
  readonly onUpdateCustomRange: (from: string, to: string) => void;
}

export function AnalysisRangePanel({
  activeRangeValue,
  custom,
  effectiveCustom,
  onRangeChange,
  onUpdateCustomRange,
}: AnalysisRangePanelProps) {
  return (
    <>
      <div role="group" aria-label="分析时间窗口" className="flex flex-wrap items-center gap-1.5">
        {RANGE_OPTIONS.map((opt) => {
          const selected = activeRangeValue === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onRangeChange(opt.value)}
              className={`tactile focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-3.5 text-caption1 transition-colors lg:min-h-10 ${
                selected
                  ? "bg-tint-strain font-semibold text-accent-strong"
                  : "bg-surface-card font-medium text-text-secondary shadow-[var(--shadow-card)] hover:text-text-primary"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {custom ? (
        <DateRangePicker
          from={effectiveCustom.from}
          to={effectiveCustom.to}
          onChange={onUpdateCustomRange}
          showQuickRanges={false}
        />
      ) : null}
    </>
  );
}
