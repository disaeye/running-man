"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PageCard } from "@shared/ui/Card";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { DateRangePicker } from "@shared/ui/DateRangePicker";
import { athleteRange, useAthleteTimezoneState } from "@shared/lib/training-day";
import { analysisTabUrl, resolveAnalysisPageTab, type AnalysisTabId } from "@shared/config/canonical-routes";
import { AnalysisLoadRecovery } from "./AnalysisLoadRecovery";
import { AnalysisPerformance } from "./AnalysisPerformance";
import { AnalysisStrengthCross } from "./AnalysisStrengthCross";
import { AnalysisBodyLife } from "./AnalysisBodyLife";

type RangePreset = "28" | "84" | "180" | "custom";

const TABS: readonly { value: AnalysisTabId; label: string }[] = [
  { value: "performance", label: "能力演进" },
  { value: "load", label: "负荷与恢复" },
  { value: "strength", label: "力量平衡" },
  { value: "body", label: "身体基线" },
];

const FOCUS_LABEL: Record<string, string> = {
  aerobic: "有氧跑力",
  endurance: "长距离耐力",
  polarization: "强度极化",
  strength: "力量均衡",
  adherence: "计划执行",
};

const RANGE_OPTIONS: readonly { value: RangePreset; label: string }[] = [
  { value: "28", label: "4周" },
  { value: "84", label: "12周" },
  { value: "180", label: "半年" },
  { value: "custom", label: "自定义" },
];

export function AnalysisContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const tab: AnalysisTabId = resolveAnalysisPageTab(searchParams.get("tab"));
  const focus = searchParams.get("focus") ?? "";
  const daysParam = Number(searchParams.get("days"));
  const initialPreset = daysParam === 28 || daysParam === 84 || daysParam === 180 ? String(daysParam) : "84";
  const urlFrom = searchParams.get("from") ?? "";
  const urlTo = searchParams.get("to") ?? "";
  const hasUrlCustom = Boolean(urlFrom && urlTo);
  const { timezone, resolved } = useAthleteTimezoneState();
  const [presetDays, setPresetDays] = useState<number>(Number(initialPreset));
  const [custom, setCustom] = useState(hasUrlCustom);
  const [customRange, setCustomRange] = useState<{ from: string; to: string }>({ from: urlFrom, to: urlTo });

  const presetRange = useMemo(
    () => (resolved ? athleteRange(presetDays, timezone) : { from: "", to: "" }),
    [presetDays, timezone, resolved],
  );
  const effectiveCustom = customRange.from && customRange.to ? customRange : presetRange;
  const activeRange = custom ? effectiveCustom : presetRange;
  const activeRangeValue: RangePreset = custom ? "custom" : (String(presetDays) as RangePreset);

  function handleRangeChange(next: RangePreset) {
    if (next === "custom") {
      if (!customRange.from || !customRange.to) setCustomRange(presetRange);
      setCustom(true);
      return;
    }
    const days = Number(next);
    setPresetDays(days);
    setCustom(false);
    const params = new URLSearchParams(searchParams);
    params.set("days", String(days));
    params.delete("from");
    params.delete("to");
    router.replace(`?${params.toString()}`, { scroll: false });
  }

  function switchTab(next: AnalysisTabId) {
    const base = analysisTabUrl(next);
    const params = new URLSearchParams();
    if (custom && effectiveCustom.from && effectiveCustom.to) {
      params.set("from", effectiveCustom.from);
      params.set("to", effectiveCustom.to);
    } else if (presetDays !== 84 || searchParams.has("days")) {
      params.set("days", String(presetDays));
    }
    const qs = params.toString();
    if (qs) {
      const sep = base.includes("?") ? "&" : "?";
      router.replace(`${base}${sep}${qs}`, { scroll: false });
      return;
    }
    router.replace(base, { scroll: false });
  }

  function updateCustomRange(from: string, to: string) {
    setCustom(true);
    setCustomRange({ from, to });
    const params = new URLSearchParams(searchParams);
    params.delete("days");
    params.set("from", from);
    params.set("to", to);
    router.replace(`?${params.toString()}`, { scroll: false });
  }

  const focusName = FOCUS_LABEL[focus];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
        <SegmentedTabs asTabs ariaLabel="分析维度" options={TABS} value={tab} onChange={switchTab} className="w-full sm:w-auto" fullWidth />
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <div role="group" aria-label="分析时间窗口" className="flex flex-wrap items-center gap-1.5">
            {RANGE_OPTIONS.map((opt) => {
              const selected = activeRangeValue === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleRangeChange(opt.value)}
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
              onChange={updateCustomRange}
              showQuickRanges={false}
            />
          ) : null}
        </div>
      </div>

      {focusName ? (
        <p className="text-caption1 font-medium text-accent-strong">
          聚焦：{focusName}
        </p>
      ) : null}

      <div key={tab} className="view-swap space-y-4">
        {tab === "load" ? (
          <AnalysisLoadRecovery from={activeRange.from} to={activeRange.to} focus={focus} />
        ) : tab === "performance" ? (
          <AnalysisPerformance from={activeRange.from} to={activeRange.to} focus={focus} />
        ) : tab === "strength" ? (
          <AnalysisStrengthCross from={activeRange.from} to={activeRange.to} />
        ) : (
          <AnalysisBodyLife from={activeRange.from} to={activeRange.to} />
        )}
      </div>
    </div>
  );
}

export function AnalysisCard({ children }: { children: ReactNode }) {
  return <PageCard>{children}</PageCard>;
}
