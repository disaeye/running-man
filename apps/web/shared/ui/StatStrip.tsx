"use client";

import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import { cn } from "@shared/lib/utils";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { useCountUp } from "@shared/lib/use-count-up";
import type { TermKey } from "@shared/config/terms";

const MetricInlineDisclosure = dynamic(
  () => import("@shared/ui/MetricInlineDisclosure").then((m) => m.MetricInlineDisclosure),
  { ssr: false, loading: () => null },
);

export type StatDomainTone = "neutral" | "strain" | "recovery" | "sleep" | "warm";

export interface StatItem {
  readonly key: string;
  readonly label: string;
  readonly value: string | null | undefined;
  /**
   * The number behind `value`, when there is one. Supplying it lets the strip
   * count the reading up when it changes; `value` stays the string to show
   * before and after the animation, so a formatted pace or a duration is never
   * rounded mid-flight by the animation itself.
   */
  readonly numeric?: number | null;
  /** Formats `numeric` at animation time. Defaults to `value`. */
  readonly format?: (value: number) => string;
  /** A `view-transition-name` that pairs this reading with a list row's. */
  readonly sharedElement?: { viewTransitionName: string };
  readonly unit?: string;
  readonly delta?: string | null;
  readonly deltaTone?: "neutral" | "positive" | "negative" | "warn";
  readonly tone?: StatDomainTone;
  /** 可选单元内微进度刻度百分比（0–100） */
  readonly barPct?: number | null;
  readonly detail?: ReactNode;
  readonly termKey?: TermKey;
  readonly testId?: string;
}

interface StatStripProps {
  readonly items: readonly StatItem[];
  readonly columns?: 2 | 3 | 4 | 6 | 8;
  readonly compact?: boolean;
  readonly bordered?: boolean;
  /**
   * Render the first item's value at display scale. A screen whose conclusion
   * is one number should say so; `check_type_budget.mjs` requires every screen
   * to show at least one glyph at 28px or larger.
   */
  readonly emphasis?: boolean;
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
  strain: "bg-chart-load",
  recovery: "bg-fill-recovery",
  sleep: "bg-fill-sleep",
  warm: "bg-fill-warm",
};

const HAS_CJK_RE = /[\u4e00-\u9fff]/;

function isTextualPlaceholder(item: StatItem): boolean {
  if (item.numeric != null) return false;
  if (!item.value) return false;
  return HAS_CJK_RE.test(item.value) && !/\d/.test(item.value);
}

/**
 * A stat's reading, counted up when it changes.
 *
 * The animation only runs when `numeric` is supplied and its value moves; the
 * first paint shows the final string, so nothing is delayed or shifted.
 */
function StatValue({ item }: { readonly item: StatItem }) {
  const animated = useCountUp(item.numeric);
  const text = item.numeric != null && animated != null && item.format ? item.format(animated) : item.value;
  return <span style={item.sharedElement}>{text}</span>;
}

const DELTA_CAPSULE: Record<NonNullable<StatItem["deltaTone"]>, string> = {
  neutral: "border border-border-subtle bg-surface-overlay text-text-secondary",
  positive: "border border-domain-recovery/25 bg-tint-recovery text-domain-recovery",
  negative: "border border-error/25 bg-error/10 text-error",
  warn: "border border-domain-warm/25 bg-tint-warm text-domain-warm",
};

/**
 * Apple 健康式开放分割指标横条：
 * - bordered=true：悬浮纯白 20px 圆角卡片内嵌舒朗排列；
 * - bordered=false：无灰框，采用细分割线排布大号等宽读数，告别“四格灰盒子”后台感。
 */
export function StatStrip({
  items,
  columns = 4,
  compact = false,
  bordered = true,
  emphasis = false,
  surface = "light",
  className,
}: StatStripProps) {
  const isDark = surface === "dark";
  const openDivider =
    columns <= 3
      ? "gap-3 sm:gap-0 sm:divide-x sm:divide-border-subtle"
      : "gap-4 lg:gap-0 lg:divide-x lg:divide-border-subtle";

  return (
    <div
      data-surface={isDark && bordered ? "dark" : undefined}
      className={cn(
        "grid min-w-0",
        isDark
          ? "gap-2.5"
          : bordered
            ? "gap-x-5 gap-y-4 rounded-2xl border border-border-subtle/80 bg-surface-card p-4 shadow-[var(--shadow-card)] dark:border-border-subtle sm:p-5"
            : openDivider,
        COLS_CLASS[columns],
        className,
      )}
    >
      {items.map((item, idx) => {
        const missing = item.value == null || item.value === "" || item.value === NO_VALUE;
        const placeholderText = !missing && isTextualPlaceholder(item);
        const tone = item.tone ?? "neutral";
        const spanFullMobile =
          idx === items.length - 1 && items.length % 2 === 1 && (columns === 3 || columns === 6);
        const clampedBar =
          item.barPct != null && Number.isFinite(item.barPct)
            ? Math.max(0, Math.min(100, item.barPct))
            : null;
        const openPad =
          columns <= 3
            ? "sm:px-4 sm:first:pl-0 sm:last:pr-0"
            : "lg:px-5 lg:first:pl-0 lg:last:pr-0";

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
                  : cn(openPad, compact ? "py-0.5" : "py-1"),
              spanFullMobile && "col-span-2 sm:col-span-1",
            )}
          >
            <div
              className={cn(
                "flex items-center gap-1 text-caption1",
                isDark ? "text-on-dark-soft" : "text-text-muted",
              )}
            >
              <span className="truncate">{item.label}</span>
              {item.termKey ? <MetricInlineDisclosure termKey={item.termKey} /> : null}
            </div>

            <div className="mt-1 flex items-baseline">
              <span
                className={cn(
                  "num truncate tracking-tight",
                  missing
                    ? cn("text-subheadline font-medium", isDark ? "text-on-dark-soft" : "text-text-muted")
                    : placeholderText
                      ? cn("text-headline font-semibold", isDark ? "text-on-dark-soft" : "text-text-secondary")
                      : cn(
                          "font-bold",
                          isDark ? "text-on-dark" : "text-text-primary",
                          emphasis && idx === 0
                            ? "text-metric-xl"
                            : compact
                              ? "text-title2"
                              : "text-title1 sm:text-metric-lg",
                        ),
                )}
              >
                {missing ? NO_VALUE : <StatValue item={item} />}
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

            {item.detail}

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
                    "h-full rounded-full transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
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
