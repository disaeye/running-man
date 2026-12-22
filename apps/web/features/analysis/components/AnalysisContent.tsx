"use client";

import { useMemo, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Calendar, ChevronRight, Sparkles } from "lucide-react";
import { PageCard } from "@shared/ui/Card";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { FilterPanel } from "@shared/ui/FilterPanel";
import { Skeleton } from "@shared/ui/Skeleton";
import { athleteRange, useAthleteTimezoneState } from "@shared/lib/training-day";
import { analysisTabUrl, resolveAnalysisPageTab, type AnalysisTabId } from "@shared/config/canonical-routes";
import type { RangePreset } from "./AnalysisRangePanel";

import { AnalysisLoadRecovery } from "./AnalysisLoadRecovery";
import { AnalysisPerformance } from "./AnalysisPerformance";
import { AnalysisStrengthCross } from "./AnalysisStrengthCross";

const TabSkeleton = () => (
  <div className="space-y-4" aria-busy="true">
    <Skeleton variant="rectangular" height={120} />
    <Skeleton variant="rectangular" height={260} />
  </div>
);

const FilterBodySkeleton = () => (
  <div className="space-y-3" aria-busy="true">
    <Skeleton variant="rectangular" height={44} />
  </div>
);

const AnalysisRangePanel = dynamic(
  () => import("./AnalysisRangePanel").then((m) => m.AnalysisRangePanel),
  { ssr: false, loading: FilterBodySkeleton },
);
const AnalysisBodyLife = dynamic(
  () => import("./AnalysisBodyLife").then((m) => m.AnalysisBodyLife),
  { ssr: false, loading: TabSkeleton },
);

const TABS: readonly { value: AnalysisTabId; label: string }[] = [
  { value: "performance", label: "能力演进" },
  { value: "load", label: "负荷与恢复" },
  { value: "strength", label: "力量平衡" },
  { value: "body", label: "身体基线" },
];

const FOCUS_LABEL: Record<string, string> = {
  aerobic: "有氧跑力",
  endurance: "长距离耐力",
};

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
      <div className="flex items-center gap-2">
        <SegmentedTabs asTabs ariaLabel="分析维度" options={TABS} value={tab} onChange={switchTab} className="min-w-0 flex-1" fullWidth />
        <FilterPanel
          label="时间"
          activeCount={activeRangeValue === "custom" ? 1 : 0}
          testId="analysis-range"
          renderContent={() => (
            <AnalysisRangePanel
              activeRangeValue={activeRangeValue}
              custom={custom}
              effectiveCustom={effectiveCustom}
              onRangeChange={handleRangeChange}
              onUpdateCustomRange={updateCustomRange}
            />
          )}
        />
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

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Link
          href={`/agent?ask=${encodeURIComponent("请结合我近期的体能、疲劳和能力趋势，给出下一阶段训练重点建议")}`}
          className="focus-ring tactile flex items-center justify-between gap-2 rounded-2xl border border-primary/30 bg-surface-card px-4 py-3 text-caption1 font-medium text-text-primary transition-colors hover:bg-surface-active/60"
        >
          <span className="flex items-center gap-2">
            <Sparkles className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>让 AI 教练解读当前趋势</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
        </Link>
        <Link
          href="/training"
          className="focus-ring tactile flex items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-surface-card px-4 py-3 text-caption1 font-medium text-text-secondary transition-colors hover:bg-surface-active/60 hover:text-text-primary"
        >
          <span className="flex items-center gap-2">
            <Calendar className="size-4 shrink-0 text-domain-sleep" aria-hidden="true" />
            <span>回到课表调整本周训练</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

export function AnalysisCard({ children }: { children: ReactNode }) {
  return <PageCard>{children}</PageCard>;
}
