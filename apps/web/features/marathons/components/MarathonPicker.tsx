"use client";

import { useMemo, useState } from "react";
import { Award, Calendar, MapPin, Search, X } from "lucide-react";
import { Input } from "@shared/ui/input";
import { SegmentedTabs, type SegmentedOption } from "@shared/ui/SegmentedTabs";
import {
  DISTANCE_CATEGORY_LABELS,
  type DistanceCategory,
  type MarathonEdition,
  type MarathonEvent,
} from "@shared/types/marathons";
import { useMarathons } from "../hooks/useMarathons";

export interface MarathonSelection {
  event: MarathonEvent;
  edition: MarathonEdition | null;
  distance: DistanceCategory;
}

interface Props {
  selectedEventKey: string | null;
  onSelect: (selection: MarathonSelection) => void;
  onClear?: () => void;
  upcomingOnly?: boolean;
  compact?: boolean;
}

type FilterChip = "all" | "WMM" | "CMM" | "CAA_A1";

const FILTER_CHIPS: readonly SegmentedOption<FilterChip>[] = [
  { value: "all", label: "全部" },
  { value: "WMM", label: "世界大满贯" },
  { value: "CMM", label: "中国大满贯" },
  { value: "CAA_A1", label: "国内 A1" },
];

function preferredDistance(event: MarathonEvent): DistanceCategory {
  const valid: DistanceCategory[] = ["marathon", "half", "10k", "5k"];
  for (const cat of valid) {
    if (event.distances.includes(cat)) return cat;
  }
  return "marathon";
}

export function MarathonPicker({
  selectedEventKey,
  onSelect,
  onClear,
  upcomingOnly = false,
  compact = false,
}: Props) {
  const [search, setSearch] = useState("");
  const [chip, setChip] = useState<FilterChip>("all");
  const { events, loading } = useMarathons({
    q: search || undefined,
    series: chip === "WMM" || chip === "CMM" ? chip : undefined,
    certification: chip === "CAA_A1" ? "CAA_A1" : undefined,
    upcoming_only: upcomingOnly,
  });

  const selectedEvent = useMemo(
    () => events.find((ev) => ev.event_key === selectedEventKey) ?? null,
    [events, selectedEventKey],
  );

  const visibleEvents = useMemo(() => events.slice(0, compact ? 12 : 24), [events, compact]);

  return (
    <div className="flex flex-col gap-3 rounded-xl bg-surface-overlay/35 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-subheadline font-medium text-text-primary">
          从马拉松赛事目录选择
        </span>
        {selectedEventKey && onClear ? (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex min-h-8 items-center gap-1 rounded-full bg-surface-raised px-2.5 text-caption1 text-text-secondary transition-colors hover:text-text-primary"
          >
            <X className="size-3.5" aria-hidden />
            切回自定义
          </button>
        ) : null}
      </div>

      {selectedEvent ? (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-accent/12 px-3 py-2 text-caption1 ring-1 ring-accent/35">
          <div className="min-w-0">
            <p className="truncate font-semibold text-accent-strong">{selectedEvent.name_zh}</p>
            <p className="text-text-secondary">
              {selectedEvent.city_zh}
              {selectedEvent.next_edition?.race_date
                ? ` · ${selectedEvent.next_edition.race_date}`
                : ""}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-accent/20 px-2 py-0.5 text-caption1 text-accent-strong">
            已关联
          </span>
        </div>
      ) : null}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-muted" aria-hidden />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索赛事名或城市，如 上海、北京、东京…"
          className="pl-9"
        />
      </div>

      <SegmentedTabs
        value={chip}
        options={FILTER_CHIPS}
        onChange={setChip}
        ariaLabel="筛选马拉松赛事类别"
        fullWidth
      />

      <div className={`flex flex-col gap-1 overflow-y-auto ${compact ? "max-h-44" : "max-h-56"}`}>
        {loading ? (
          <p className="py-4 text-center text-caption1 text-text-muted">加载赛事目录中…</p>
        ) : visibleEvents.length === 0 ? (
          <p className="py-4 text-center text-caption1 text-text-muted">
            未找到匹配赛事，可直接下方手动填写自定义赛事
          </p>
        ) : (
          visibleEvents.map((ev) => {
            const active = ev.event_key === selectedEventKey;
            const edition = ev.next_edition ?? ev.editions[0] ?? null;
            return (
              <button
                key={ev.event_key}
                type="button"
                onClick={() =>
                  onSelect({
                    event: ev,
                    edition,
                    distance: preferredDistance(ev),
                  })
                }
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left transition-colors ${
                  active
                    ? "bg-accent/15 ring-1 ring-accent/45"
                    : "bg-surface-card/75 hover:bg-surface-raised"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-subheadline font-medium text-text-primary">
                      {ev.name_zh}
                    </span>
                    {ev.series.includes("WMM") ? (
                      <span className="shrink-0 rounded bg-accent/20 px-1.5 py-0.5 text-caption1 text-accent-strong">
                        WMM
                      </span>
                    ) : ev.certifications.includes("CAA_A1") ? (
                      <span className="shrink-0 rounded bg-surface-overlay px-1.5 py-0.5 text-caption1 text-text-secondary">
                        A1
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-caption1 text-text-muted">
                    <span className="inline-flex items-center gap-0.5">
                      <MapPin className="size-3" aria-hidden />
                      {ev.city_zh}
                    </span>
                    {edition?.race_date ? (
                      <span className="inline-flex items-center gap-0.5">
                        <Calendar className="size-3" aria-hidden />
                        {edition.race_date}
                      </span>
                    ) : null}
                    <span className="inline-flex items-center gap-0.5">
                      <Award className="size-3" aria-hidden />
                      {ev.distances
                        .map((d) => DISTANCE_CATEGORY_LABELS[d as DistanceCategory] ?? d)
                        .join("/")}
                    </span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
