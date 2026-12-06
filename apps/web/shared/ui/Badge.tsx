import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@shared/lib/utils";

export type BadgeVariant =
  | "neutral"
  | "info"
  | "accent"
  | "current"
  | "success"
  | "warning"
  | "error"
  | "sleep"
  | "warm"
  | "dark"
  | "outline";

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  readonly variant?: BadgeVariant;
  readonly dot?: boolean;
}

const VARIANT_STYLES: Record<BadgeVariant, string> = {
  neutral: "border-border-subtle bg-surface-overlay text-text-secondary",
  // Informational/category labels are static metadata, not interactive or current state.
  info: "border-border-subtle bg-surface-overlay text-text-secondary",
  // Deprecated compatibility alias; use `current` only for a selected/current item.
  accent: "border-border-subtle bg-surface-overlay text-text-secondary",
  // Explicit current-state styling; callers should prefer this to `accent`.
  current: "border-accent/25 bg-tint-strain text-accent-strong",
  success: "border-domain-recovery/25 bg-tint-recovery text-domain-recovery",
  // `warning` and `warm` were the same capsule — domain-warm border, tint-warm
  // fill, domain-warm text — written twice with a 25% and a 30% border. Two
  // alphas for one visual is exactly how a page accumulates a box style per
  // call site, so they are one variant now.
  warning: "border-domain-warm/30 bg-tint-warm text-domain-warm",
  error: "border-error/30 bg-error/10 text-error",
  sleep: "border-domain-sleep/25 bg-tint-sleep text-domain-sleep",
  warm: "border-domain-warm/30 bg-tint-warm text-domain-warm",
  dark: "border-border-dark bg-surface-dark-elevated text-on-dark",
  outline: "border-border-default bg-transparent text-text-secondary",
};

const DOT_COLOR: Record<BadgeVariant, string> = {
  neutral: "bg-text-muted",
  info: "bg-text-muted",
  accent: "bg-text-muted",
  current: "bg-fill-strain",
  success: "bg-fill-recovery",
  warning: "bg-fill-warm",
  error: "bg-error",
  sleep: "bg-fill-sleep",
  warm: "bg-fill-warm",
  dark: "bg-text-muted",
  outline: "bg-text-muted",
};

/**
 * 全站全圆角状态胶囊原语（rounded-full + 可选圆点状态指示）。
 */
export function Badge({
  variant = "neutral",
  dot = false,
  className = "",
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-caption1 font-medium leading-[1.4] whitespace-nowrap",
        VARIANT_STYLES[variant],
        className,
      )}
      {...props}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={cn("size-1.5 shrink-0 rounded-full", DOT_COLOR[variant])}
        />
      ) : null}
      {children}
    </span>
  );
}

export type TagTone = "muted" | "primary" | "success" | "warn" | "bad" | "info" | "sleep" | "warm" | "outline";

const TONE_MAP: Record<TagTone, BadgeVariant> = {
  muted: "neutral",
  primary: "current",
  success: "success",
  warn: "warning",
  bad: "error",
  info: "info",
  sleep: "sleep",
  warm: "warm",
  outline: "outline",
};

export function Tag({
  children,
  tone = "muted",
  dot = false,
  className = "",
}: {
  readonly children: ReactNode;
  readonly tone?: TagTone;
  readonly dot?: boolean;
  readonly className?: string;
}) {
  return (
    <Badge variant={TONE_MAP[tone]} dot={dot} className={className}>
      {children}
    </Badge>
  );
}
