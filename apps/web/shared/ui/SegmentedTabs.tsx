"use client";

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

/**
 * 全站统一分段切换器（8px 圆角中性灰槽 + 白色/炭灰滑块）。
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

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") nextIdx = (index + 1) % entries.length;
    else if (event.key === "ArrowLeft") nextIdx = (index - 1 + entries.length) % entries.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = entries.length - 1;
    if (nextIdx == null) return;
    event.preventDefault();
    const targetEntry = entries[nextIdx];
    if (!targetEntry) return;
    onChange(targetEntry.value);
    const parent = event.currentTarget.parentElement;
    const buttons = parent?.querySelectorAll<HTMLButtonElement>("button");
    buttons?.[nextIdx]?.focus();
  };

  return (
    <div
      role={asTabs ? "tablist" : "group"}
      aria-label={ariaLabel}
      className={cn(
        "inline-flex items-center gap-1 rounded-lg bg-surface-overlay p-1",
        fullWidth && "flex w-full",
        className,
      )}
    >
      {entries.map((entry, idx) => {
        const selected = entry.value === value;
        return (
          <button
            key={entry.value}
            type="button"
            role={asTabs ? "tab" : undefined}
            aria-selected={asTabs ? selected : undefined}
            aria-pressed={!asTabs ? selected : undefined}
            onClick={() => onChange(entry.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "tactile focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-3 text-subheadline whitespace-nowrap transition-colors lg:min-h-10 lg:min-w-10",
              fullWidth && "flex-1",
              selected
                ? "bg-surface-raised font-semibold text-text-primary shadow-[var(--shadow-card)]"
                : "font-medium text-text-secondary hover:text-text-primary",
            )}
          >
            {entry.label}
          </button>
        );
      })}
    </div>
  );
}
