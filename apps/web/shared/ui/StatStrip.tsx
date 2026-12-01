"use client";

import type { ReactNode } from "react";
import { cn } from "@shared/lib/utils";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { MetricInlineDisclosure } from "@shared/ui/MetricInlineDisclosure";
import type { TermKey } from "@shared/config/terms";

export type StatDomainTone = "neutral" | "strain" | "recovery" | "sleep" | "warm";

export interface StatItem {
  readonly key: string;
  readonly label: string;
  readonly value: string | null | undefined;
  readonly unit?: string;
  readonly delta?: string | null;
  readonly deltaTone?: "neutral" | "positive" | "negative" | "warn";
  readonly tone?: StatDomainTone;
  /** 可选单元内微进度刻度百分比（0–100） */
  readonly barPct?: number | null;
  readonly termKey?: TermKey;
  readonly testId?: string;
}

interface StatStripProps {
  readonly items: readonly StatItem[];
  readonly columns?: 2 | 3 | 4 | 6 | 8;
  readonly compact?: boolean;
  readonly bordered?: boolean;
  readonly surface?: "light" | "dark";
  readonly className?: string;
  readonly extraSlot?: ReactNode;
}

const COLS_CLASS: Record<NonNullable<StatStripProps["columns"]>, string> = {
  2: "grid-cols-2",
  3: "grid-cols-2 sm:grid-cols-3",
  4: "grid-cols-2 lg:grid-cols-4",
  6: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6",
  8: "grid-cols-2 sm:grid-cols-4 lg:grid-cols-8",
};

const TONE_DOT: Record<Exclude<StatDomainTone, "neutral">, string> = {
  strain: "bg-fill-strain",
  recovery: "bg-fill-recovery",
  sleep: "bg-fill-sleep",
  warm: "bg-fill-warm",
};

const DELTA_CAPSULE: Record<NonNullable<StatItem["deltaTone"]>, string> = {
  neutral: "border border-border-subtle bg-surface-overlay text-text-secondary",
  positive: "border border-domain-recovery/25 bg-tint-recovery text-domain-recovery",
  negative: "border border-error/25 bg-error/10 text-error",
  warn: "border border-domain-warm/25 bg-tint-warm text-domain-warm",
};

/**
 * Strava 开放式呼吸感指标横条（bordered=true 呈整洁 20px 白卡内疏朗排版；bordered=false 呈 14px 无边框色调块）。
 * 彻底废除四色相邻格子牢笼；支持柔和圆角微进度条与双主题焦点卡适配；缺值自动隐藏单位。
 */
export function StatStrip({
  items,
  columns = 4,
  compact = false,
  bordered = true,
  surface = "light",
  className,
}: StatStripProps) {
  const isDark = surface === "dark";

  return (
    <div
      data-surface={isDark && bordered ? "dark" : undefined}
      className={cn(
        "grid min-w-0",
        isDark
          ? "gap-2.5"
          : bordered
            ? "gap-x-5 gap-y-4 rounded-2xl border border-border-subtle bg-surface-card p-4 shadow-[var(--shadow-card)] sm:p-5"
            : "gap-2.5",
        COLS_CLASS[columns],
        className,
      )}
    >
      {items.map((item, idx) => {
        const missing = item.value == null || item.value === "" || item.value === NO_VALUE;
        const tone = item.tone ?? "neutral";
        const spanFullMobile =
          idx === items.length - 1 && items.length % 2 === 1 && (columns === 3 || columns === 6);
        const clampedBar =
          item.barPct != null && Number.isFinite(item.barPct)
            ? Math.max(0, Math.min(100, item.barPct))
            : null;

        return (
          <div
            key={item.key}
            data-testid={item.testId}
            className={cn(
              "flex min-w-0 flex-col justify-start",
              isDark
                ? cn("rounded-xl bg-surface-dark-elevated/95", compact ? "px-3 py-2.5" : "px-3.5 py-3")
                : bordered
                  ? "min-w-0"
                  : cn("rounded-xl bg-surface-subtle", compact ? "px-3 py-2.5" : "px-3.5 py-3"),
              spanFullMobile && "col-span-2 sm:col-span-1",
            )}
          >
            <div
              className={cn(
                "flex items-center gap-1.5 text-caption1",
                isDark ? "text-on-dark-soft" : "text-text-muted",
              )}
            >
              {tone !== "neutral" ? (
                <span
                  aria-hidden="true"
                  className={cn("size-1.5 shrink-0 rounded-full", TONE_DOT[tone])}
                />
              ) : null}
              <span className="truncate">{item.label}</span>
              {item.termKey ? <MetricInlineDisclosure termKey={item.termKey} /> : null}
            </div>

            <div className="mt-1.5 flex items-baseline">
              <span
                className={cn(
                  "num truncate",
                  missing
                    ? cn("text-subheadline font-medium", isDark ? "text-on-dark-soft" : "text-text-muted")
                    : cn("font-semibold", isDark ? "text-on-dark" : "text-text-primary", compact ? "text-title3" : "text-title2 sm:text-metric-lg"),
                )}
              >
                {missing ? NO_VALUE : item.value}
                {!missing && item.unit ? (
                  <>
                    {" "}
                    <span
                      className={cn(
                        "font-sans text-caption1 font-normal",
                        isDark ? "text-on-dark-soft" : "text-text-muted",
                      )}
                    >
                      {item.unit}
                    </span>
                  </>
                ) : null}
              </span>
            </div>

            {item.delta ? (
              item.deltaTone ? (
                <span
                  className={cn(
                    "num mt-1.5 inline-flex w-fit max-w-full rounded-full px-2 py-0.5 text-caption1 font-medium leading-snug whitespace-normal break-words",
                    DELTA_CAPSULE[item.deltaTone],
                  )}
                >
                  {item.delta}
                </span>
              ) : (
                <p
                  className={cn(
                    "num mt-1 truncate text-caption1",
                    isDark ? "text-on-dark-soft" : "text-text-secondary",
                  )}
                >
                  {item.delta}
                </p>
              )
            ) : null}

            {clampedBar != null ? (
              <div
                aria-hidden="true"
                className={cn(
                  "mt-2 h-1.5 w-full overflow-hidden rounded-full",
                  isDark ? "bg-surface-dark-soft" : "bg-surface-overlay",
                )}
              >
                <div
                  style={{ width: `${clampedBar}%` }}
                  className={cn(
                    "h-full rounded-full transition-all duration-300",
                    tone !== "neutral" ? TONE_DOT[tone] : isDark ? "bg-on-dark" : "bg-primary",
                  )}
                />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
