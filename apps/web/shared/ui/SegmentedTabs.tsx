"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@shared/lib/utils";

export interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

interface SegmentedTabsProps<T extends string> {
  readonly value: T;
  readonly options: readonly (T | SegmentedOption<T>)[];
  readonly onChange: (value: T) => void;
  readonly ariaLabel?: string;
  readonly asTabs?: boolean;
  readonly fullWidth?: boolean;
  readonly className?: string;
}

function useSlidingPill(activeIndex: number) {
  const trackRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);

  const measure = useCallback(() => {
    const activeButton = activeIndex >= 0 ? buttonRefs.current[activeIndex] : null;
    if (!activeButton) {
      setIndicator((prev) => (prev === null ? prev : null));
      return;
    }
    const left = activeButton.offsetLeft;
    const width = activeButton.offsetWidth;
    setIndicator((prev) => (prev && prev.left === left && prev.width === width ? prev : { left, width }));
  }, [activeIndex]);

  useLayoutEffect(() => {
    measure();
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    return () => observer.disconnect();
  }, [measure]);

  return { trackRef, buttonRefs, indicator };
}

function nextTabIndex(key: string, current: number, length: number): number | null {
  if (key === "ArrowRight") return (current + 1) % length;
  if (key === "ArrowLeft") return (current - 1 + length) % length;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}

/**
 * 全站统一分段切换器（8px 圆角中性灰槽 + 原生 App 级滑动指示滑块）。
 * 严禁使用品牌主色填充选中 Tab，把品牌色专留给真正的主 CTA 操作按钮。
 */
export function SegmentedTabs<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  asTabs = false,
  fullWidth = false,
  className,
}: SegmentedTabsProps<T>) {
  const entries: readonly SegmentedOption<T>[] = options.map((opt) =>
    typeof opt === "string" ? { value: opt, label: opt } : opt,
  );
  const activeIndex = entries.findIndex((e) => e.value === value);
  const { trackRef, buttonRefs, indicator } = useSlidingPill(activeIndex);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const nextIdx = nextTabIndex(event.key, index, entries.length);
    if (nextIdx == null) return;
    event.preventDefault();
    const targetEntry = entries[nextIdx];
    if (!targetEntry) return;
    onChange(targetEntry.value);
    buttonRefs.current[nextIdx]?.focus();
  };

  return (
    <div
      ref={trackRef}
      role={asTabs ? "tablist" : "group"}
      aria-label={ariaLabel}
      className={cn(
        "relative inline-flex items-center gap-1 rounded-lg bg-surface-overlay p-1",
        fullWidth && "flex w-full",
        className,
      )}
    >
      {indicator ? (
        <span
          aria-hidden="true"
          data-variant="surface-pill"
          className="motion-indicator top-1 bottom-1"
          style={{
            width: `${indicator.width}px`,
            transform: `translate3d(${indicator.left}px, 0, 0)`,
          }}
        />
      ) : null}
      {entries.map((entry, idx) => {
        const selected = entry.value === value;
        const sizeClass = fullWidth
          ? "flex-1 px-1.5 text-caption1 sm:px-3 sm:text-subheadline"
          : "px-3 text-subheadline";
        const stateClass = selected
          ? cn("font-semibold text-text-primary", !indicator && "bg-surface-raised shadow-[var(--shadow-card)]")
          : "font-medium text-text-secondary hover:text-text-primary";
        return (
          <button
            key={entry.value}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            role={asTabs ? "tab" : undefined}
            aria-selected={asTabs ? selected : undefined}
            aria-pressed={!asTabs ? selected : undefined}
            onClick={() => onChange(entry.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "tactile focus-ring relative z-10 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full whitespace-nowrap transition-colors lg:min-h-10 lg:min-w-10",
              sizeClass,
              stateClass,
            )}
          >
            {entry.label}
          </button>
        );
      })}
    </div>
  );
}
