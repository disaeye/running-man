"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ActivitySummary } from "@shared/types/activity";
import type { CalendarEventDTO } from "@features/calendar/components/types";

interface HomeLatestRunCardProps {
  readonly recentActivities: readonly ActivitySummary[];
  readonly todayEvent: CalendarEventDTO | null;
}

function formatPace(distanceM: number | null, durationS: number | null): string {
  if (!distanceM || !durationS || distanceM < 100) return "--";
  const secPerKm = durationS / (distanceM / 1000);
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  return `${mins}'${String(secs).padStart(2, "0")}"`;
}

function formatDuration(seconds: number | null): string {
  if (!seconds || seconds <= 0) return "--";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.round(seconds % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Decode Google encoded polyline into normalized SVG path inside 360x104 box. */
function decodePolylineToSvgPath(encoded: string | null | undefined): string | null {
  if (!encoded || encoded.length < 4) return null;
  const pts: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    pts.push([lat * 1e-5, lng * 1e-5]);
  }
  if (pts.length < 2) return null;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const [la, ln] of pts) {
    if (la < minLat) minLat = la;
    if (la > maxLat) maxLat = la;
    if (ln < minLng) minLng = ln;
    if (ln > maxLng) maxLng = ln;
  }
  const spanLat = Math.max(1e-5, maxLat - minLat);
  const spanLng = Math.max(1e-5, maxLng - minLng);
  const padX = 28;
  const padY = 14;
  const w = 360 - padX * 2;
  const h = 92 - padY * 2;
  const scale = Math.min(w / spanLng, h / spanLat);
  const offsetX = padX + (w - spanLng * scale) / 2;
  const offsetY = padY + (h - spanLat * scale) / 2;

  return pts
    .map(([la, ln], i) => {
      const x = offsetX + (ln - minLng) * scale;
      const y = offsetY + (maxLat - la) * scale;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

/**
 * 纯净版 Strava 最近一次跑步卡片（去社交/去营销噪音）：
 * 展示标题、3 项核心指标与极简暗色 GPS 轨迹，点击直达活动详情。
 */
export function HomeLatestRunCard({ recentActivities, todayEvent }: HomeLatestRunCardProps) {
  const latest = recentActivities[0] ?? null;

  if (!latest) {
    return (
      <Link
        href="/training"
        data-testid="home-latest-run-empty"
        className="focus-ring tactile flex items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface-card p-4 transition-colors hover:border-border-default hover:bg-surface-active/60"
      >
        <div className="min-w-0">
          <h2 className="text-callout font-semibold text-text-primary">
            {todayEvent?.name ? `今日计划 · ${todayEvent.name}` : "今天尚未记录跑步"}
          </h2>
          <p className="mt-1 text-caption1 text-text-secondary">
            {todayEvent?.workout_prescription?.display_line
              ? todayEvent.workout_prescription.display_line
              : "进入记录页查看近期跑步历史与训练日历"}
          </p>
        </div>
        <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
      </Link>
    );
  }

  const kmText = latest.distance_m != null ? `${(latest.distance_m / 1000).toFixed(2)} km` : "--";
  const paceText = formatPace(latest.distance_m, latest.duration_s);
  const durText = formatDuration(latest.duration_s);
  const svgPath = decodePolylineToSvgPath(latest.summary_polyline);
  const timeLabel = latest.start_time ? latest.start_time.slice(5, 16).replace("T", " ") : "最近一次";

  return (
    <Link
      href={`/activities/${encodeURIComponent(latest.activity_id)}?returnTo=%2F`}
      data-testid="home-latest-run-card"
      className="focus-ring tactile block rounded-2xl border border-border-subtle bg-surface-card p-4 transition-colors hover:border-border-default hover:bg-surface-active/60"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-callout font-semibold text-text-primary">
            {latest.name || "跑步训练"}
          </h2>
          <p className="num mt-0.5 text-caption1 text-text-secondary">
            {timeLabel}
            {latest.avg_hr != null ? ` · 均心率 ${Math.round(latest.avg_hr)} bpm` : ""}
          </p>
        </div>
        <span className="shrink-0 text-caption1 font-medium text-primary">详情 ›</span>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <div>
          <div className="num text-headline font-bold text-text-primary">{kmText}</div>
          <div className="text-caption1 text-text-secondary">距离</div>
        </div>
        <div>
          <div className="num text-headline font-bold text-text-primary">{paceText}</div>
          <div className="text-caption1 text-text-secondary">配速</div>
        </div>
        <div>
          <div className="num text-headline font-bold text-text-primary">{durText}</div>
          <div className="text-caption1 text-text-secondary">用时</div>
        </div>
      </div>

      {svgPath ? (
        <div className="relative mt-3 h-[100px] w-full overflow-hidden rounded-xl border border-border-subtle bg-gps-map-bg">
          <svg
            viewBox="0 0 360 104"
            preserveAspectRatio="xMidYMid meet"
            className="size-full"
            aria-hidden="true"
          >
            <path
              d="M0 26 H360 M0 52 H360 M0 78 H360 M90 0 V104 M180 0 V104 M270 0 V104"
              stroke="var(--color-gps-map-grid)"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
            <path
              d={svgPath}
              fill="none"
              stroke="var(--color-sport-run)"
              strokeOpacity="0.22"
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={svgPath}
              fill="none"
              stroke="var(--color-sport-run)"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {latest.elevation_gain_m != null ? (
            <span className="num absolute bottom-2 left-3 text-caption1 text-text-secondary">
              爬升 {Math.round(latest.elevation_gain_m)} m
            </span>
          ) : null}
        </div>
      ) : null}
    </Link>
  );
}
