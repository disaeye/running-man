"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@shared/lib/utils";
import { useTheme, type ThemeMode } from "@shared/lib/theme-provider";

const THEME_OPTIONS: readonly {
  readonly value: ThemeMode;
  readonly label: string;
  readonly Icon: typeof Moon;
}[] = [
  { value: "light", label: "日光浅色", Icon: Sun },
  { value: "dark", label: "夜间深色", Icon: Moon },
  { value: "system", label: "跟随系统", Icon: Monitor },
];

/**
 * 紧凑双主题切换按钮（rounded-lg 8px 小圆角，>= 40px 触控尺寸）。
 */
export function ThemeToggle({
  tone = "light",
  className,
}: {
  readonly tone?: "light" | "dark";
  readonly className?: string;
}) {
  const { resolved, toggle } = useTheme();

  return (
    <button
      type="button"
      data-testid="theme-toggle"
      aria-label="切换日间或夜间主题"
      title={`切换浅色/深色主题 (Alt+T · 当前${resolved === "dark" ? "夜间" : "日光"})`}
      onClick={(event) => {
        const origin =
          event.clientX === 0 && event.clientY === 0
            ? null
            : { clientX: event.clientX, clientY: event.clientY };
        toggle(origin);
      }}
      className={cn(
        "tactile focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border transition-colors",
        tone === "dark"
          ? "border-border-dark bg-surface-dark-elevated text-on-dark-soft hover:bg-surface-dark-soft hover:text-on-dark"
          : "border-border-default bg-surface-card text-text-secondary hover:bg-surface-active hover:text-text-primary",
        className,
      )}
    >
      <Sun className="hidden size-4 dark:block" aria-hidden="true" />
      <Moon className="block size-4 dark:hidden" aria-hidden="true" />
    </button>
  );
}

/**
 * 三态界面外观选择器：中性灰槽 + 白色/炭灰滑块（绝不用主品牌色填充 Tab）。
 */
export function ThemeModeSelector({ className }: { readonly className?: string }) {
  const { mode, setMode } = useTheme();

  return (
    <div
      role="group"
      aria-label="界面外观模式"
      data-testid="theme-mode-selector"
      className={cn("grid grid-cols-3 gap-1 rounded-lg bg-surface-overlay p-1", className)}
    >
      {THEME_OPTIONS.map((option) => {
        const selected = mode === option.value;
        const Icon = option.Icon;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={(event) => {
              const origin =
                event.clientX === 0 && event.clientY === 0
                  ? null
                  : { clientX: event.clientX, clientY: event.clientY };
              setMode(option.value, origin);
            }}
            className={cn(
              "tactile focus-ring inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2.5 text-caption1 transition-colors lg:min-h-10",
              selected
                ? "bg-surface-raised font-semibold text-text-primary shadow-[var(--shadow-card)]"
                : "font-medium text-text-secondary hover:text-text-primary",
            )}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
