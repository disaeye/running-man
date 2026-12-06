"use client";

import { useCallback, useState, type ReactNode } from "react";
import { cn } from "@shared/lib/utils";
import { useChartScrub, type ScrubSource } from "@shared/lib/chart-scrub";
import { ChartDataSummary, type ChartSummaryItem } from "@shared/ui/ChartDataSummary";
import { EmptyState } from "@shared/ui/EmptyState";

/**
 * The plot heights a chart may take. Seven heights shipped — 24, 36, 68, 76,
 * 142, 220, 289 — so a 76px twelve-minute pace trace and a 24px sparkline sat
 * in the same layout and neither could be read.
 *
 * There is no content-sized tier. A fourth `auto` tier existed for a bar list
 * whose rows decide the height, which left the "three heights" claim unverifiable
 * on the page: `data-chart-height` could be anything. A content-sized chart now
 * declares the tier it fits — the five-pillar bar list is 190px and sits in
 * `standard`.
 */
export type ChartHeight = "compact" | "stream" | "standard";

export const CHART_HEIGHT_PX: Record<ChartHeight, number> = {
  compact: 40,
  stream: 76,
  standard: 220,
};

export interface ChartLegendEntry {
  readonly label: string;
  readonly color: string;
  readonly lineStyle?: "solid" | "dashed" | "dotted" | "bar";
  /** The series' latest reading, shown next to its name. */
  readonly value?: string;
}

export interface ChartFrameProps {
  /**
   * A conclusion, not a metric name: "比上周快 4 秒", not "阈值配速趋势".
   *
   * Omit it only when the chart is embedded in a container that already
   * supplies the heading — a sparkline in a stat tile, a radar inside a card
   * with its own title. A second title there is a regression, not a framing.
   */
  readonly title?: string;
  readonly subtitle?: string;
  readonly height?: ChartHeight;
  readonly legend?: readonly ChartLegendEntry[];
  /** Accessible description for direct interaction with data plots. */
  readonly ariaLabel?: string;
  /** When the plot has nothing to draw. */
  readonly empty?: string;
  readonly provenance?: string;
  readonly summary?: readonly ChartSummaryItem[];
  /** Adapter-specific value readout at the shared scrub position. */
  readonly onScrub?: (ratio: number | null, source: ScrubSource) => void;
  /** External selection, such as a linked split row, shown in the same scrub UI. */
  readonly selectedRatio?: number | null;
  /** Fraction of plot width reserved on each side by an adapter's data geometry. */
  readonly scrubInset?: number;
  readonly scrubLabel?: string | ((ratio: number, source: ScrubSource) => string);
  readonly children: ReactNode;
  readonly className?: string;
  readonly testId?: string;
}

interface Cursor {
  readonly ratio: number;
  readonly source: ScrubSource;
}

function formatScrubLabel(
  label: ChartFrameProps["scrubLabel"],
  cursor: Cursor,
): string {
  if (typeof label === "function") return label(cursor.ratio, cursor.source);
  return label ?? "图表选定读数";
}

function LegendMark({ entry }: { readonly entry: ChartLegendEntry }) {
  if (entry.lineStyle === "dashed" || entry.lineStyle === "dotted") {
    return (
      <span
        aria-hidden="true"
        className={cn("w-3.5 shrink-0 border-t-2", entry.lineStyle === "dotted" ? "border-dotted" : "border-dashed")}
        style={{ borderColor: entry.color }}
      />
    );
  }
  return (
    <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} />
  );
}

/**
 * What every chart in the app shares: a conclusion as its title, a legend that
 * is always present when there is more than one series, one of three heights, a
 * single empty state, and a text alternative for the data.
 *
 * What it deliberately does not own is how the plot is drawn. The adapters may
 * use ECharts, SVG, or divs, but framing and pointer interaction are shared:
 * every non-empty plot surface here gets the same mouse/touch scrub behavior,
 * crosshair, and explicit close affordance.
 */
export function ChartFrame({
  title,
  subtitle,
  height = "standard",
  ariaLabel: suppliedAriaLabel,
  legend,
  empty,
  provenance,
  summary,
  onScrub,
  selectedRatio = null,
  scrubInset = 0,
  scrubLabel,
  children,
  className = "",
  testId,
}: ChartFrameProps) {
  const showLegend = (legend?.length ?? 0) > 0;
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const handleScrub = useCallback((ratio: number | null, source: ScrubSource) => {
    setCursor(ratio == null ? null : { ratio, source });
    onScrub?.(ratio, source);
  }, [onScrub]);
  const scrub = useChartScrub({ onScrub: handleScrub, inset: scrubInset });
  const closeSelection = useCallback(() => handleScrub(null, "selection"), [handleScrub]);
  const titleText = typeof title === "string" ? title : "图表";
  const displayCursor = cursor ?? (selectedRatio == null ? null : { ratio: selectedRatio, source: "selection" as const });
  const accessibleCursorLabel = displayCursor
    ? `${titleText}：${formatScrubLabel(scrubLabel, displayCursor)}，${displayCursor.source === "selection" ? "已固定" : "指针位置"}`
    : "";
  const identity = suppliedAriaLabel ?? titleText;

  return (
    <figure data-testid={testId} data-chart-height={height} className={cn("min-w-0 space-y-2", className)}>
      {title || subtitle ? (
        <figcaption className="min-w-0">
          {title ? <p className="text-callout font-semibold tracking-tight text-text-primary">{title}</p> : null}
          {subtitle ? <p className="mt-0.5 text-caption1 text-text-muted">{subtitle}</p> : null}
        </figcaption>
      ) : null}

      {showLegend ? (
        <ul data-chart-legend className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption1">
          {legend!.map((entry) => (
            <li key={entry.label} className="num inline-flex items-center gap-1.5 text-text-primary">
              <LegendMark entry={entry} />
              <span>{entry.label}</span>
              {entry.value ? <span className="font-semibold">{entry.value}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {/*
        The plot box always occupies its height, empty or not, so data arriving
        never moves the page. The frame owns the pointer area and crosshair;
        adapters only translate the shared ratio into their native data domain.
      */}
      <div
        aria-label={identity}
        role="group"
        data-chart-draw={empty ? "empty" : "ready"}
        data-chart-scrub="shared"
        data-chart-scrub-active={displayCursor ? "true" : "false"}
        style={{ height: CHART_HEIGHT_PX[height] }}
        className="chart-plot relative w-full touch-pan-y"
        {...scrub}
      >
        {empty ? <EmptyState variant="chart" title={empty} className="h-full" /> : children}
        {displayCursor ? (
          <>
            <span
              data-chart-crosshair
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 z-20 w-px bg-text-primary/70"
              style={{ left: `${(scrubInset + displayCursor.ratio * (1 - scrubInset * 2)) * 100}%` }}
            />
            <span
              data-chart-scrub-value
              className="absolute right-1 bottom-1 z-20 rounded-lg bg-surface-card/90 px-2 py-0.5 text-caption1 font-medium text-text-primary shadow-[var(--shadow-card)]"
            >
              {formatScrubLabel(scrubLabel, displayCursor)}
            </span>
            {displayCursor.source === "selection" ? (
              <button
                type="button"
                aria-label={`关闭${titleText}选定读数`}
                onClick={closeSelection}
                className="focus-ring absolute top-0 right-0 z-30 min-h-11 rounded-lg bg-surface-card/90 px-2 text-caption1 text-text-secondary"
              >
                关闭
              </button>
            ) : null}
            <span className="sr-only" aria-live="polite">{accessibleCursorLabel}</span>
          </>
        ) : null}
      </div>

      {provenance || (summary?.length ?? 0) > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          {provenance ? <p className="text-caption1 text-text-muted">{provenance}</p> : <span />}
          {summary && summary.length > 0 ? <ChartDataSummary items={summary} /> : null}
        </div>
      ) : null}
    </figure>
  );
}
