"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { FilterBar } from "@shared/ui/FilterBar";
import { Button } from "@shared/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@shared/ui/dialog";
import { isProductSport } from "@shared/config/sport-config";
import type { ActivitySummary } from "@shared/types/activity";
import {
  ActivityFilterControls,
  INTENSITY_LABELS,
  type ActivityIntensity,
} from "./ActivityFilterControls";

export { INTENSITY_LABELS };

export interface ActivityFilterState {
  from: string;
  to: string;
  sport: string;
  race?: "all" | "race" | "training";
  intensity: ActivityIntensity;
  gpsOnly: boolean;
  source: string;
  q?: string;
}

interface ActivityFiltersProps {
  readonly filters: ActivityFilterState;
  readonly onChange: (filters: ActivityFilterState) => void;
  readonly onReset?: () => void;
  readonly activities: ActivitySummary[];
  readonly sports: readonly string[];
}

export function countActiveActivityFilters(filters: ActivityFilterState): number {
  let count = 0;
  if (filters.sport !== "all") count += 1;
  if (filters.race && filters.race !== "all") count += 1;
  if (filters.intensity !== "all") count += 1;
  if (filters.gpsOnly) count += 1;
  if (filters.source !== "all") count += 1;
  if (filters.q?.trim()) count += 1;
  return count;
}

export function ActivityFilters({ filters, onChange, onReset, activities, sports }: ActivityFiltersProps) {
  const [searchText, setSearchText] = useState(filters.q ?? "");
  const [prevQ, setPrevQ] = useState(filters.q ?? "");
  if ((filters.q ?? "") !== prevQ) {
    setPrevQ(filters.q ?? "");
    setSearchText(filters.q ?? "");
  }
  const composingRef = useRef(false);
  const filtersRef = useRef(filters);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  useEffect(() => {
    if (composingRef.current) return;
    if ((filtersRef.current.q ?? "") === searchText) return;
    const timer = setTimeout(() => {
      onChange({ ...filtersRef.current, q: searchText });
    }, 220);
    return () => clearTimeout(timer);
  }, [searchText, onChange]);

  const availableActivities = useMemo(
    () => activities.filter((activity) => isProductSport(activity.sport)),
    [activities],
  );

  const sourceOptions = useMemo(() => {
    const sources = new Set(
      availableActivities.map((a) => a.source).filter((s): s is string => s != null),
    );
    return Array.from(sources).sort();
  }, [availableActivities]);

  const set = (patch: Partial<ActivityFilterState>) => onChange({ ...filters, ...patch });
  const activeCount = countActiveActivityFilters(filters);
  const secondaryCount =
    (filters.race && filters.race !== "all" ? 1 : 0) + (filters.source !== "all" ? 1 : 0);
  const [moreOpen, setMoreOpen] = useState(secondaryCount > 0);
  const showMore = moreOpen || secondaryCount > 0;

  return (
    <>
      <FilterBar
        left={
          <div className="flex w-full items-center gap-2 md:w-auto md:flex-1">
            <input
              type="search"
              aria-label="搜索训练名称"
              placeholder="搜索名称…"
              value={searchText}
              onCompositionStart={() => {
                composingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                composingRef.current = false;
                setSearchText(e.currentTarget.value);
              }}
              onChange={(e) => setSearchText(e.target.value)}
              className="focus-ring min-h-11 min-w-0 flex-1 rounded-lg border border-border-default bg-surface-overlay/50 px-3 py-1.5 text-subheadline text-text-primary md:min-h-10 md:max-w-56"
            />
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              data-testid="mobile-filter-sheet-trigger"
              className={`focus-ring inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-subheadline transition-colors md:hidden ${
                activeCount > 0
                  ? "border-accent/40 bg-accent/10 font-medium text-accent-strong"
                  : "border-border-default bg-surface-overlay/50 text-text-secondary hover:bg-surface-overlay"
              }`}
            >
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              <span>筛选{activeCount > 0 ? ` (${activeCount})` : ""}</span>
            </button>
          </div>
        }
        right={
          !sheetOpen ? (
            <div className="hidden md:contents">
              <ActivityFilterControls
                filters={filters}
                sports={sports}
                sourceOptions={sourceOptions}
                activeCount={activeCount}
                secondaryCount={secondaryCount}
                showMore={showMore}
                onToggleMore={() => setMoreOpen((prev) => !prev)}
                onPatch={set}
                onReset={onReset}
              />
            </div>
          ) : null
        }
      />

      <Dialog open={sheetOpen} onOpenChange={setSheetOpen}>
        <DialogContent mobileSheet className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>筛选训练记录</DialogTitle>
          </DialogHeader>
          <div className="mt-3 flex flex-col gap-3">
            <ActivityFilterControls
              filters={filters}
              sports={sports}
              sourceOptions={sourceOptions}
              activeCount={activeCount}
              secondaryCount={secondaryCount}
              showMore
              compactSheet
              onToggleMore={() => {}}
              onPatch={set}
              onReset={onReset}
            />
            <div className="mt-1 flex gap-2">
              {activeCount > 0 && onReset ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    onReset();
                    setSheetOpen(false);
                  }}
                  className="flex-1"
                >
                  清空条件
                </Button>
              ) : null}
              <Button type="button" onClick={() => setSheetOpen(false)} className="flex-1">
                完成筛选
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
