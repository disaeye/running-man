import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@shared/lib/utils";

export type CardAccent = "none" | "accent" | "success" | "warn" | "error";
export type CardTone = "default" | "dark" | "strain" | "recovery" | "sleep" | "warm";

export interface CardProps extends HTMLAttributes<HTMLElement> {
  readonly padding?: "none" | "sm" | "md" | "lg";
  readonly variant?: "content" | "action";
  readonly tone?: CardTone;
  readonly as?: "div" | "section";
  readonly accent?: CardAccent;
}

const PADDING = {
  none: "",
  sm: "p-3 sm:p-4",
  md: "p-4 sm:p-5",
  lg: "p-5 sm:p-6",
} as const;

const TONE_CLASS: Record<CardTone, string> = {
  default: "border border-border-subtle bg-surface-card text-text-primary shadow-[var(--shadow-card)]",
  dark: "border border-border-dark bg-surface-dark text-on-dark shadow-[var(--shadow-panel)]",
  strain: "border border-domain-strain/18 bg-tint-strain text-text-primary shadow-[var(--shadow-card)]",
  recovery: "border border-domain-recovery/18 bg-tint-recovery text-text-primary shadow-[var(--shadow-card)]",
  sleep: "border border-domain-sleep/18 bg-tint-sleep text-text-primary shadow-[var(--shadow-card)]",
  warm: "border border-domain-warm/18 bg-tint-warm text-text-primary shadow-[var(--shadow-card)]",
};

const INDICATOR_DOT: Record<Exclude<CardTone, "default" | "dark">, string> = {
  strain: "bg-fill-strain",
  recovery: "bg-fill-recovery",
  sleep: "bg-fill-sleep",
  warm: "bg-fill-warm",
};

/**
 * 全站内容面板原语（同心 20px rounded-2xl 圆角、温暖漫反射微影与日光珊瑚焦点卡）。
 */
export function Card({
  padding = "md",
  variant = "content",
  tone = "default",
  as = "div",
  accent: _accent = "none",
  className = "",
  children,
  ...props
}: CardProps) {
  const Component = as;
  const resolvedClass =
    tone === "default" && variant === "action"
      ? "border border-border-default bg-surface-raised text-text-primary shadow-[var(--shadow-panel)]"
      : TONE_CLASS[tone];
  return (
    <Component
      data-surface={tone === "dark" ? "dark" : undefined}
      className={cn(
        "flex min-w-0 flex-col rounded-2xl",
        PADDING[padding],
        resolvedClass,
        className,
      )}
      {...props}
    >
      {children}
    </Component>
  );
}

/**
 * 带统一标题行、可选领域前导方标与右侧操作槽的标准内容卡片。
 */
export function PageCard({
  title,
  subtitle,
  action,
  children,
  className = "",
  hero = false,
  tone = "default",
  indicatorTone,
  accent: _accent = "none",
  testId,
}: {
  readonly title?: ReactNode;
  readonly subtitle?: ReactNode;
  readonly action?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
  readonly hero?: boolean;
  readonly tone?: CardTone;
  readonly indicatorTone?: Exclude<CardTone, "default" | "dark">;
  readonly accent?: CardProps["accent"];
  readonly testId?: string;
}) {
  const isDark = tone === "dark";
  return (
    <Card
      as="section"
      padding="md"
      variant={hero ? "action" : "content"}
      tone={tone}
      data-testid={testId}
      className={className}
    >
      {title || subtitle || action ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            {title ? (
              <h2
                className={cn(
                  "flex items-center gap-2 text-subheadline font-semibold",
                  isDark ? "text-on-dark" : "text-text-primary",
                )}
              >
                {indicatorTone ? (
                  <span
                    aria-hidden="true"
                    className={cn("h-3.5 w-1 shrink-0 rounded-full", INDICATOR_DOT[indicatorTone])}
                  />
                ) : null}
                <span>{title}</span>
              </h2>
            ) : null}
            {subtitle ? (
              <p
                className={cn(
                  "mt-0.5 text-caption1",
                  isDark ? "text-on-dark-soft" : "text-text-muted",
                )}
              >
                {subtitle}
              </p>
            ) : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
      ) : null}
      <div className="min-w-0 flex-1">{children}</div>
    </Card>
  );
}
