"use client";

import { useMemo, useState } from "react";
import { Award, Calendar, Clock, MapPin, Mountain, RefreshCw, Search, X } from "lucide-react";
import { Input } from "@shared/ui/input";
import { SegmentedTabs, type SegmentedOption } from "@shared/ui/SegmentedTabs";
import {
  DISTANCE_CATEGORY_LABELS,
  type DistanceCategory,
  type MarathonEdition,
  type MarathonEvent,
} from "@shared/types/marathons";
import { refreshMarathonEvent, useMarathons } from "../hooks/useMarathons";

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

type FilterChip =
  | "all"
  | "WMM"
  | "CMM"
  | "WA_PLATINUM"
  | "WA_GOLD"
  | "CAA_A1"
  | "CAA_A2"
  | "CAA_B"
  | "CAA_C";
type DistanceChip = "all" | "marathon" | "half" | "10k" | "5k";

const DISTANCE_CHIPS: readonly SegmentedOption<DistanceChip>[] = [
  { value: "all", label: "全部项目" },
  { value: "marathon", label: "全马" },
  { value: "half", label: "半马" },
  { value: "10k", label: "10公里" },
  { value: "5k", label: "5公里" },
];

const TIER_CHIPS: readonly { value: FilterChip; label: string }[] = [
  { value: "all", label: "全部级别" },
  { value: "WMM", label: "世界大满贯" },
  { value: "CMM", label: "中国大满贯" },
  { value: "WA_PLATINUM", label: "WA白金" },
  { value: "WA_GOLD", label: "WA金标" },
  { value: "CAA_A1", label: "田协A1" },
  { value: "CAA_A2", label: "田协A2" },
  { value: "CAA_B", label: "田协B类" },
  { value: "CAA_C", label: "田协C类" },
];

const CERT_BADGE_LABELS: Record<string, string> = {
  WA_PLATINUM: "WA白金",
  WA_GOLD: "WA金标",
  WA_ELITE: "WA精英",
  WA_LABEL: "WA标牌",
  CAA_A1: "A1",
  CAA_A2: "A2",
  CAA_B: "B类",
  CAA_C: "C类",
};

const COURSE_PROFILE_LABELS: Record<string, string> = {
  flat: "平坦快速",
  rolling: "缓坡起伏",
  hilly: "爬坡挑战",
  high_altitude: "高海拔",
};

function preferredDistance(event: MarathonEvent): DistanceCategory {
  const valid: DistanceCategory[] = ["marathon", "half", "10k", "5k"];
  for (const cat of valid) {
    if (event.distances.includes(cat)) return cat;
  }
  return "marathon";
}

function formatCourseMeta(ev: MarathonEvent): string[] {
  const parts: string[] = [];
  if (ev.course_profile) {
    parts.push(COURSE_PROFILE_LABELS[ev.course_profile] ?? ev.course_profile);
  }
  if (ev.elevation_m != null) parts.push(`海拔 ${ev.elevation_m}m`);
  if (ev.elevation_gain_m != null) parts.push(`爬升 +${ev.elevation_gain_m}m`);
  if (ev.cutoff_hours != null) parts.push(`关门 ${ev.cutoff_hours}h`);
  return parts;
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
  const [distanceChip, setDistanceChip] = useState<DistanceChip>("all");
  const [refreshingKey, setRefreshingKey] = useState<string | null>(null);
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);
  const { events, loading, refresh } = useMarathons({
    q: search || undefined,
    series: chip === "WMM" || chip === "CMM" ? chip : undefined,
    certification: chip !== "all" && chip !== "WMM" && chip !== "CMM" ? chip : undefined,
    distance: distanceChip !== "all" ? distanceChip : undefined,
    upcoming_only: upcomingOnly,
  });

  const selectedEvent = useMemo(
    () => events.find((ev) => ev.event_key === selectedEventKey) ?? null,
    [events, selectedEventKey],
  );

  const visibleEvents = useMemo(() => events.slice(0, compact ? 12 : 24), [events, compact]);

  const handleLiveRefresh = async (ev: MarathonEvent) => {
    if (refreshingKey) return;
    setRefreshingKey(ev.event_key);
    setRefreshMsg(null);
    try {
      const res = await refreshMarathonEvent(ev.event_key);
      setRefreshMsg(res.message || "已向官网查询最新档期");
      await refresh();
      if (res.event && selectedEventKey === ev.event_key) {
        onSelect({
          event: res.event,
          edition: res.event.next_edition ?? res.event.editions[0] ?? null,
          distance: preferredDistance(res.event),
        });
      }
    } catch {
      setRefreshMsg("官网实时刷新失败，请稍后重试");
    } finally {
      setRefreshingKey(null);
    }
  };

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
        <div className="flex flex-col gap-2 rounded-lg bg-accent/12 px-3 py-2.5 text-caption1 ring-1 ring-accent/35">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-semibold text-accent-strong">{selectedEvent.name_zh}</p>
              <p className="text-text-secondary">
                {selectedEvent.city_zh}
                {selectedEvent.next_edition?.race_date
                  ? ` · ${selectedEvent.next_edition.race_date}`
                  : selectedEvent.next_edition
                    ? ` · ${selectedEvent.next_edition.year} 待定`
                    : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleLiveRefresh(selectedEvent)}
              disabled={refreshingKey === selectedEvent.event_key}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-card px-2.5 py-1 text-caption1 font-medium text-text-primary transition-colors hover:bg-surface-raised disabled:opacity-50"
            >
              <RefreshCw
                className={`size-3 ${refreshingKey === selectedEvent.event_key ? "animate-spin" : ""}`}
                aria-hidden
              />
              {refreshingKey === selectedEvent.event_key ? "刷新中…" : "官网刷新"}
            </button>
          </div>
          {formatCourseMeta(selectedEvent).length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-caption1 text-text-secondary">
              <Mountain className="size-3 text-accent-strong" aria-hidden />
              <span>{formatCourseMeta(selectedEvent).join(" · ")}</span>
            </div>
          ) : null}
          {selectedEvent.course_summary ? (
            <p className="text-caption1 text-text-muted">{selectedEvent.course_summary}</p>
          ) : null}
          {refreshMsg ? <p className="text-caption1 text-accent-strong">{refreshMsg}</p> : null}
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
        value={distanceChip}
        options={DISTANCE_CHIPS}
        onChange={setDistanceChip}
        ariaLabel="筛选赛事距离类型"
        fullWidth
      />

      <div className="flex flex-wrap gap-1.5">
        {TIER_CHIPS.map((t) => {
          const active = chip === t.value;
          return (
            <button
              key={t.value}
              type="button"
              onClick={() => setChip(t.value)}
              className={`rounded-full px-2.5 py-1 text-caption1 font-medium transition-colors ${
                active
                  ? "bg-accent text-on-accent"
                  : "bg-surface-card text-text-secondary hover:bg-surface-raised"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div className={`flex flex-col gap-1 overflow-y-auto ${compact ? "max-h-48" : "max-h-64"}`}>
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
            const isTentative = edition?.date_status === "tentative" || !edition?.race_date;
            const courseMeta = formatCourseMeta(ev);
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
                      <span className="shrink-0 rounded-full bg-accent/20 px-1.5 py-0.5 text-caption1 text-accent-strong">
                        WMM
                      </span>
                    ) : null}
                    {ev.certifications.slice(0, 2).map((c) => (
                      <span
                        key={c}
                        className="shrink-0 rounded-full bg-surface-overlay px-1.5 py-0.5 text-caption1 text-text-secondary"
                      >
                        {CERT_BADGE_LABELS[c] ?? c}
                      </span>
                    ))}
                    {edition && isTentative ? (
                      <span className="shrink-0 rounded-full bg-surface-overlay px-1.5 py-0.5 text-caption1 text-text-muted">
                        {edition.year} 待定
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
                    {ev.cutoff_hours != null ? (
                      <span className="inline-flex items-center gap-0.5">
                        <Clock className="size-3" aria-hidden />
                        {ev.cutoff_hours}h
                      </span>
                    ) : null}
                  </div>
                  {courseMeta.length > 0 ? (
                    <p className="mt-0.5 truncate text-caption1 text-text-secondary">
                      {courseMeta.join(" · ")}
                    </p>
                  ) : null}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
