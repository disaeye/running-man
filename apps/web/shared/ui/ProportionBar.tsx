"use client";

import { useState } from "react";
import { cn } from "@shared/lib/utils";

export interface ProportionSegment {
  readonly key: string;
  readonly label: string;
  readonly pct: number;
  readonly colorClass: string;
  readonly subLabel?: string;
}

interface ProportionBarProps {
  readonly segments: readonly ProportionSegment[];
  readonly columns?: 3 | 4 | 5;
  readonly showGrid?: boolean;
  readonly dark?: boolean;
  readonly ariaLabel?: string;
  readonly className?: string;
}

const GRID_COLUMNS: Record<3 | 4 | 5, string> = {
  3: "grid-cols-3",
  4: "grid-cols-2 sm:grid-cols-4",
  5: "grid-cols-5",
};

/**
 * 多维占比分布横条（加厚 14px 高饱和色块条 + 对齐数值网格，支持深曜石/日光双底）。
 */
export function ProportionBar({
  segments,
  columns = 5,
  showGrid = true,
  dark = false,
  ariaLabel = "分布占比",
  className,
}: ProportionBarProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const nonEmpty = segments.filter((seg) => seg.pct > 0);

  return (
    <div className={cn("space-y-3", className)}>
      <div
        role="img"
        aria-label={ariaLabel}
        className={cn(
          "flex h-3 w-full gap-0.5 overflow-hidden rounded-full",
          dark ? "bg-surface-dark-soft" : "bg-surface-overlay",
        )}
      >
        {nonEmpty.map((seg) => (
          <div
            key={seg.key}
            style={{ width: `${seg.pct}%` }}
            onMouseEnter={() => setActiveKey(seg.key)}
            onMouseLeave={() => setActiveKey(null)}
            title={`${seg.label} ${seg.pct}%${seg.subLabel ? ` (${seg.subLabel})` : ""}`}
            className={cn(
              "h-full transition-opacity duration-150 first:rounded-l-full last:rounded-r-full",
              seg.colorClass,
              activeKey && activeKey !== seg.key ? "opacity-45" : "opacity-100",
            )}
          />
        ))}
      </div>

      {showGrid ? (
        <div className={cn("grid gap-1.5 text-center", GRID_COLUMNS[columns])}>
          {segments.map((seg) => {
            const focused = activeKey === seg.key;
            return (
              <div
                key={seg.key}
                onMouseEnter={() => setActiveKey(seg.key)}
                onMouseLeave={() => setActiveKey(null)}
                className={cn(
                  "rounded-md px-1 py-1 transition-colors",
                  focused
                    ? dark
                      ? "bg-surface-dark-elevated"
                      : "bg-surface-overlay"
                    : "",
                )}
              >
                <div
                  className={cn(
                    "num text-subheadline font-semibold",
                    dark ? "text-on-dark" : "text-text-primary",
                  )}
                >
                  {seg.pct}%
                </div>
                <div
                  className={cn(
                    "flex items-center justify-center gap-1 text-caption1",
                    dark ? "text-on-dark-soft" : "text-text-muted",
                  )}
                >
                  <span className={cn("size-2 shrink-0 rounded-full", seg.colorClass)} aria-hidden="true" />
                  <span className="truncate">{seg.label}</span>
                </div>
                {seg.subLabel ? (
                  <div
                    className={cn(
                      "num text-caption1 leading-tight",
                      dark ? "text-on-dark-soft" : "text-text-muted",
                    )}
                  >
                    {seg.subLabel}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
