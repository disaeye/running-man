import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@shared/lib/utils";

export type BadgeVariant =
  | "neutral"
  | "info"
  | "accent"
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
  info: "border-domain-strain/25 bg-tint-strain text-domain-strain",
  accent: "border-accent/25 bg-tint-strain text-accent-strong",
  success: "border-domain-recovery/25 bg-tint-recovery text-domain-recovery",
  warning: "border-domain-warm/25 bg-tint-warm text-domain-warm",
  error: "border-error/30 bg-error/10 text-error",
  sleep: "border-domain-sleep/25 bg-tint-sleep text-domain-sleep",
  warm: "border-domain-warm/30 bg-tint-warm text-domain-warm",
  dark: "border-border-dark bg-surface-dark-elevated text-on-dark",
  outline: "border-border-default bg-transparent text-text-secondary",
};

const DOT_COLOR: Record<BadgeVariant, string> = {
  neutral: "bg-text-muted",
  info: "bg-fill-strain",
  accent: "bg-fill-strain",
  success: "bg-fill-recovery",
  warning: "bg-fill-warm",
  error: "bg-error",
  sleep: "bg-fill-sleep",
  warm: "bg-fill-warm",
  dark: "bg-fill-strain",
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
  primary: "accent",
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
