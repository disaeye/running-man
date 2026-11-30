"use client";

import { useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useActivities } from "@features/activity/hooks/useActivities";
import { useClientDayRange } from "@shared/lib/client-date";
import { StatStrip } from "@shared/ui/StatStrip";
import { Card } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import { ActiveFilterChips } from "@features/activity/components/ActiveFilterChips";
import {
  ActivityFilters,
  countActiveActivityFilters,
  INTENSITY_LABELS,
  type ActivityFilterState,
} from "@features/activity/components/ActivityFilters";
import { ActivityTable } from "@features/activity/components/ActivityTable";
import { useSessionClassifications } from "@features/activity/hooks/useSessionClassifications";
import { filterActivities } from "@features/activity/lib/filter-activities";
import { buildActivityTotals } from "@features/activity/lib/activity-totals";
import { useActivitySports } from "@features/activity/hooks/useActivitySports";
import { getSportConfig } from "@shared/config/sport-config";
import { RecomputeStatusCard } from "@features/data/components/RecomputeStatusCard";

const DEFAULT_RANGE_DAYS = 90;

function filtersFromParams(searchParams: URLSearchParams): ActivityFilterState {
  const sport = searchParams.get("sport") ?? "all";
  const race = searchParams.get("race") ?? "all";
  const intensity = searchParams.get("intensity") ?? "all";
  const source = searchParams.get("source") ?? "all";
  return {
    from: searchParams.get("from") ?? "",
    to: searchParams.get("to") ?? "",
    sport,
    race: race === "race" || race === "training" ? race : "all",
    intensity: ["easy", "moderate", "hard", "unknown"].includes(intensity)
      ? (intensity as ActivityFilterState["intensity"])
      : "all",
    gpsOnly: searchParams.get("gps") === "1",
    source,
    q: searchParams.get("q") ?? "",
  };
}

/**
 * 全量运动记录台账视图（/training?view=log）：筛选栏 + 4 格汇总带 + 高密度排序表/移动列表。
 */
export function TrainingLogView() {
  const defaultRange = useClientDayRange(DEFAULT_RANGE_DAYS);
  const dataSports = useActivitySports();
  const searchParams = useSearchParams();
  const router = useRouter();
  const filters = useMemo(
    () => filtersFromParams(new URLSearchParams(searchParams.toString())),
    [searchParams],
  );
  const activeFilters = useMemo(
    () => (filters.from ? filters : { ...filters, ...defaultRange }),
    [filters, defaultRange],
  );

  const pushParams = useCallback(
    (next: ActivityFilterState) => {
      const params = new URLSearchParams();
      params.set("view", "log");
      if (next.from) params.set("from", next.from);
      if (next.to) params.set("to", next.to);
      if (next.sport !== "all") params.set("sport", next.sport);
      if (next.race && next.race !== "all") params.set("race", next.race);
      if (next.intensity !== "all") params.set("intensity", next.intensity);
      if (next.gpsOnly) params.set("gps", "1");
      if (next.source !== "all") params.set("source", next.source);
      if (next.q) params.set("q", next.q);
      router.replace(`/training?${params.toString()}`, { scroll: false });
    },
    [router],
  );

  const { data, loading, error, reload } = useActivities(activeFilters.from, activeFilters.to);
  const classifications = useSessionClassifications(activeFilters.from, activeFilters.to);
  const filtered = useMemo(() => filterActivities(data, activeFilters), [data, activeFilters]);
  const totals = useMemo(() => buildActivityTotals(filtered), [filtered]);
  const activeFilterCount = countActiveActivityFilters(activeFilters);

  const resetAllFilters = () =>
    pushParams({
      from: filters.from,
      to: filters.to,
      sport: "all",
      race: "all",
      intensity: "all",
      gpsOnly: false,
      source: "all",
      q: "",
    });

  const widenRange = () =>
    pushParams({
      from: "",
      to: "",
      sport: "all",
      race: "all",
      intensity: "all",
      gpsOnly: false,
      source: "all",
      q: "",
    });

  return (
    <div data-testid="activities-page" className="view-swap space-y-4">
      <ActivityFilters
        filters={activeFilters}
        onChange={pushParams}
        onReset={resetAllFilters}
        activities={data}
        sports={dataSports}
      />

      <ActiveFilterChips filters={activeFilters} onChange={pushParams} onReset={resetAllFilters} />

      <StatStrip items={totals} columns={4} compact />
      <RecomputeStatusCard />

      {!loading && !error && filtered.length === 0 ? (
        <Card padding="lg" data-testid="activities-empty">
          <h2 className="text-title2 font-semibold text-text-primary">当前筛选下没有训练记录</h2>
          <p className="mt-1.5 text-subheadline text-text-secondary">
            范围：{activeFilters.from} 至 {activeFilters.to} ·{" "}
            {activeFilters.sport === "all" ? "全部项目" : getSportConfig(activeFilters.sport).label} ·{" "}
            {INTENSITY_LABELS[activeFilters.intensity]}
            {activeFilters.q ? ` · 关键词「${activeFilters.q}」` : ""}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {activeFilterCount > 0 ? (
              <Button type="button" onClick={resetAllFilters}>
                清空筛选条件
              </Button>
            ) : null}
            {filters.from ? (
              <Button
                type="button"
                variant={activeFilterCount > 0 ? "secondary" : "default"}
                onClick={widenRange}
              >
                查看最近 90 天
              </Button>
            ) : null}
          </div>
        </Card>
      ) : error ? (
        <Card padding="lg">
          <p className="text-subheadline text-error">{error}</p>
          <Button type="button" size="sm" variant="secondary" className="mt-3" onClick={reload}>
            重新加载
          </Button>
        </Card>
      ) : (
        <ActivityTable
          activities={filtered}
          classifications={classifications.byActivityId}
          loading={loading}
          error={error}
        />
      )}
    </div>
  );
}
