"use client";

import { useEffect, useState, type RefObject } from "react";
import useSWR from "swr";
import { Info, Plus, Search } from "lucide-react";
import { apiFetch } from "@shared/lib/api";
import { Button } from "@shared/ui/button";
import { Input } from "@shared/ui/input";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { Badge } from "@shared/ui/Badge";
import { RUNNER_CHAIN_LABEL, type CatalogExerciseItem, type ExerciseCatalogPage } from "../types";

const ROW_HEIGHT = 56;
const OVERSCAN = 5;
const CATEGORIES = ["全部", "腿", "核心", "背", "胸", "肩", "臂", "全身"] as const;

interface ExerciseCatalogPanelProps {
  readonly enabled: boolean;
  readonly onSelectExercise: (exercise: CatalogExerciseItem) => void;
  readonly onInspectExercise: (exerciseId: number) => void;
  readonly searchTestId?: string;
  readonly itemTestIdPrefix?: string;
  readonly searchInputRef?: RefObject<HTMLInputElement | null>;
  readonly viewportHeight?: number;
}

/**
 * 虚拟化力量动作检索面板（1,300+ exercises-dataset 动作与跑者精选库）。
 * PC 端常驻右栏，移动端由 Sheet 抽屉承载。
 */
export function ExerciseCatalogPanel({
  enabled,
  onSelectExercise,
  onInspectExercise,
  searchTestId = "exercise-search-input",
  itemTestIdPrefix = "picker-exercise",
  searchInputRef,
  viewportHeight = 380,
}: ExerciseCatalogPanelProps) {
  const [scope, setScope] = useState<"runner" | "all">("runner");
  const [category, setCategory] = useState<string>("全部");
  const [queryInput, setQueryInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [extraState, setExtraState] = useState<{ key: string; items: CatalogExerciseItem[] }>({
    key: "",
    items: [],
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(queryInput.trim()), 200);
    return () => clearTimeout(timer);
  }, [queryInput]);

  const baseParams = new URLSearchParams({ scope, limit: "80", offset: "0" });
  if (debouncedQuery) baseParams.set("q", debouncedQuery);
  if (category !== "全部") baseParams.set("category", category);
  const queryKey = baseParams.toString();

  const { data: firstPage, isLoading } = useSWR<ExerciseCatalogPage>(
    enabled ? `/strength/catalog?${queryKey}` : null,
    { fetcher: (url: string) => apiFetch<ExerciseCatalogPage>(url) },
  );

  const appended = extraState.key === queryKey ? extraState.items : [];
  const items = [...(firstPage?.items ?? []), ...appended];
  const totalMatching = firstPage?.total_matching ?? 0;
  const runnerCount = firstPage?.runner_count ?? 0;
  const allCount = firstPage?.all_count ?? 0;

  const loadMore = async () => {
    if (isLoading || loadingMore || items.length >= totalMatching) return;
    setLoadingMore(true);
    const params = new URLSearchParams(baseParams);
    params.set("offset", String(items.length));
    try {
      const res = await apiFetch<ExerciseCatalogPage>(`/strength/catalog?${params}`);
      setExtraState({ key: queryKey, items: [...appended, ...res.items] });
    } finally {
      setLoadingMore(false);
    }
  };

  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const visibleItems = items.slice(startIdx, startIdx + visibleCount);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <SegmentedTabs
        fullWidth
        ariaLabel="动作库范围"
        options={[
          { value: "runner" as const, label: `跑者精选 (${runnerCount || "–"})` },
          { value: "all" as const, label: `全部动作库 (${allCount || "–"})` },
        ]}
        value={scope}
        onChange={(next) => { setScope(next); setScrollTop(0); }}
      />

      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-muted" aria-hidden="true" />
        <Input
          ref={searchInputRef}
          value={queryInput}
          onChange={(e) => setQueryInput(e.target.value)}
          placeholder="搜索动作名称、肌群（中/英文）…"
          className="pl-9"
          data-testid={searchTestId}
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => { setCategory(cat); setScrollTop(0); }}
            className={`tactile focus-ring min-h-10 rounded-lg border px-2.5 text-caption1 font-medium transition-colors ${
              category === cat
                ? "border-primary/40 bg-primary/10 text-accent-strong"
                : "border-border-subtle bg-surface-overlay text-text-secondary hover:bg-surface-active hover:text-text-primary"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div
        className="relative overflow-y-auto rounded-lg border border-border-subtle bg-surface-overlay/50"
        style={{ height: `${viewportHeight}px` }}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        {items.length === 0 && !isLoading ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-caption1 text-text-muted">
            未匹配到动作
          </div>
        ) : (
          <div style={{ height: `${items.length * ROW_HEIGHT}px`, position: "relative" }}>
            <div style={{ transform: `translateY(${startIdx * ROW_HEIGHT}px)` }}>
              {visibleItems.map((item) => (
                <div
                  key={item.id}
                  style={{ height: `${ROW_HEIGHT}px` }}
                  className="flex items-center justify-between gap-2 border-b border-border-subtle px-3"
                  data-testid={`${itemTestIdPrefix}-${item.id}`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectExercise(item)}
                    className="flex min-w-0 flex-1 flex-col items-start justify-center overflow-hidden text-left"
                  >
                    <span className="w-full truncate text-subheadline font-medium text-text-primary">
                      {item.name_cn}
                    </span>
                    <span className="flex w-full min-w-0 items-center gap-1.5 text-caption1 text-text-muted">
                      {item.runner_chain ? (
                        <Badge variant="neutral">{RUNNER_CHAIN_LABEL[item.runner_chain] ?? item.runner_chain}</Badge>
                      ) : null}
                      <span className="shrink-0">{item.equipment ?? item.category}</span>
                      <span aria-hidden="true" className="shrink-0">·</span>
                      <span className="min-w-0 truncate">{item.name_en}</span>
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={`查看 ${item.name_cn} 动作演示`}
                      onClick={() => onInspectExercise(item.id)}
                      className="focus-ring inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-text-muted hover:bg-surface-active hover:text-text-primary"
                    >
                      <Info className="size-4" aria-hidden="true" />
                    </button>
                    <Button type="button" size="sm" variant="secondary" onClick={() => onSelectExercise(item)}>
                      <Plus className="size-3.5" aria-hidden="true" />
                      添加
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {items.length < totalMatching ? (
        <Button type="button" variant="outline" size="sm" className="w-full" disabled={loadingMore} onClick={() => void loadMore()}>
          {loadingMore ? "加载中…" : `加载更多（已显示 ${items.length} / ${totalMatching}）`}
        </Button>
      ) : null}
    </div>
  );
}
