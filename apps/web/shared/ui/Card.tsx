import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@shared/lib/utils";

export type CardAccent = "none" | "accent" | "success" | "warn" | "error";
export type CardTone = "default" | "dark" | "strain" | "recovery" | "sleep" | "warm";

export interface CardProps extends HTMLAttributes<HTMLElement> {
  readonly padding?: "none" | "sm" | "md" | "lg";
  readonly variant?: "content" | "action";
  readonly tone?: CardTone;
  readonly as?: "div" | "section";
  /**
   * A semantic hairline on the card edge. Per DESIGN.md §3.2 only a warning or
   * a danger may carry one: `accent` / `success` would put a coloured frame on
   * a card that is not asking for a decision, which is how the training page
   * ended up reading as an error screen.
   */
  readonly accent?: CardAccent;
}

const PADDING = {
  none: "",
  sm: "p-3 sm:p-4",
  md: "p-4 sm:p-5",
  lg: "p-5 sm:p-6",
} as const;

const TONE_CLASS: Record<CardTone, string> = {
  default: "border border-border-subtle/80 bg-surface-card text-text-primary shadow-[var(--shadow-card)] dark:border-border-subtle dark:shadow-none",
  dark: "border border-border-dark bg-surface-dark text-on-dark shadow-[var(--shadow-panel)] dark:border-border-subtle dark:bg-surface-card dark:shadow-none",
  // Strain is workload data, not a brand state; keep unified OLED card surface in dark mode.
  strain: "border border-border-subtle/80 bg-surface-subtle text-text-primary shadow-[var(--shadow-card)] dark:border-border-subtle dark:bg-surface-card dark:shadow-none",
  recovery: "border border-domain-recovery/22 bg-tint-recovery text-text-primary shadow-[var(--shadow-card)] dark:bg-surface-card dark:shadow-none",
  sleep: "border border-domain-sleep/22 bg-tint-sleep text-text-primary shadow-[var(--shadow-card)] dark:bg-surface-card dark:shadow-none",
  warm: "border border-domain-warm/22 bg-tint-warm text-text-primary shadow-[var(--shadow-card)] dark:bg-surface-card dark:shadow-none",
};

/**
 * Accent frames, warning and danger only. `accent` and `success` are accepted
 * so a caller does not break, but they render as a plain card: a coloured frame
 * is a signal that something needs attention, and spending it on neutral
 * content is what made the training page read as an error screen.
 */
const INDICATOR_CLASS: Record<Exclude<CardTone, "default" | "dark">, string> = {
  strain: "bg-chart-load",
  recovery: "bg-fill-recovery",
  sleep: "bg-fill-sleep",
  warm: "bg-fill-warm",
};

const ACCENT_CLASS: Record<CardAccent, string> = {
  none: "",
  accent: "",
  success: "",
  warn: "border-domain-warm/55",
  error: "border-error/55",
};

/**
 * 全站内容面板原语（同心 20px rounded-2xl 圆角、可见细边 + 轻柔漫反射微影）。
 *
 * The surface, radius and border belong to this component: a caller that
 * overrides `bg-*` or `rounded-*` through `className` produces a box that no
 * longer matches the ladder, which is how 32 box styles accumulated on the home
 * page. `scripts/check_web_tokens.py` rejects those overrides.
 */
export function Card({
  padding = "md",
  variant = "content",
  tone = "default",
  as = "div",
  accent = "none",
  className = "",
  children,
  ...props
}: CardProps) {
  const Component = as;
  const surface =
    tone === "default" && variant === "action"
      ? "border border-primary/30 bg-surface-raised text-text-primary shadow-[var(--shadow-panel)] dark:border-border-default dark:shadow-none"
      : TONE_CLASS[tone];
  return (
    <Component
      data-surface={tone === "dark" ? "dark" : undefined}
      data-accent={accent === "none" ? undefined : accent}
      className={cn(
        "flex min-w-0 flex-col rounded-2xl",
        PADDING[padding],
        surface,
        ACCENT_CLASS[accent],
        className,
      )}
      {...props}
    >
      {children}
    </Component>
  );
}

/**
 * The one card a screen is about: a conclusion, a display-scale number and the
 * primary action. Every page gets exactly one, and it is the only container
 * allowed to carry the brand atmosphere — that is what gives a screen a focal
 * point instead of a stack of equal white cards, and it is where the brand
 * violet's 5–8% share of the screen comes from.
 */
export function HeroCard({
  children,
  className = "",
  ...props
}: Omit<CardProps, "padding" | "variant" | "tone">) {
  return (
    <Card
      padding="lg"
      variant="action"
      className={cn("hero-focal-card gap-3 sm:gap-4", className)}
      {...props}
    >
      {children}
    </Card>
  );
}

/**
 * A grouping inside a card, with no corner of its own.
 *
 * A 20px card with 16px padding can only hold a 4px corner, so a curved panel
 * inside it reads as "more curved than its container". Grouping by fill and
 * spacing instead of by a nested frame removes the whole class of concentric
 * violations.
 */
export function InsetGroup({
  children,
  className = "",
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-inset-group
      className={cn("min-w-0 bg-surface-overlay/60 p-3 sm:p-3.5", className)}
      {...props}
    >
      {children}
    </div>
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
  accent = "none",
  testId,
}: {
  readonly title?: ReactNode;
  readonly subtitle?: ReactNode;
  readonly action?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
  readonly hero?: boolean;
  readonly tone?: CardTone;
  /** A dot before the title, tinted with the card's domain. Not a frame. */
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
      accent={accent}
      data-testid={testId}
      className={cn(hero && "hero-focal-card", className)}
    >
      {title || subtitle || action ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            {title ? (
              <h2
                className={cn(
                  "flex items-center gap-1.5 text-callout font-semibold tracking-tight",
                  isDark ? "text-on-dark" : "text-text-primary",
                )}
              >
                {indicatorTone ? (
                  <span
                    aria-hidden="true"
                    className={cn("size-1.5 shrink-0 rounded-full", INDICATOR_CLASS[indicatorTone])}
                  />
                ) : null}
                {title}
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
