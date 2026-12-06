import { type HTMLAttributes, type ReactNode } from "react";
import { cn } from "@shared/lib/utils";

/**
 * How an empty region is framed.
 *
 * - `dashed` — a whole card or panel has nothing to show. The dashed frame is
 *   the affordance: "this area exists, it is waiting for data".
 * - `inline` — one row inside an otherwise populated card is empty. A frame
 *   here would read as a second card, so it is a quiet line of text.
 * - `chart` — a chart's plot area is empty. Fixed height, so the page does not
 *   jump when data arrives.
 *
 * Before this existed there were six different dashed frames across the app,
 * with three radii and three border colours; none of them agreed on what
 * "empty" looked like.
 */
export type EmptyStateVariant = "dashed" | "inline" | "chart";

interface EmptyStateProps extends HTMLAttributes<HTMLDivElement> {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  variant?: EmptyStateVariant;
}

const VARIANT_CLASS: Record<EmptyStateVariant, string> = {
  dashed: "rounded-lg border border-dashed border-border-default bg-surface-overlay/45 px-6 py-12",
  inline: "px-4 py-6",
  chart: "min-h-40 rounded-lg bg-surface-overlay/60 px-6 py-10",
};

export function EmptyState({
  icon,
  title,
  description,
  action,
  variant = "dashed",
  className = "",
  ...props
}: EmptyStateProps) {
  return (
    <div
      data-empty-state={variant}
      className={cn(
        "flex flex-col items-center justify-center gap-3 text-center",
        VARIANT_CLASS[variant],
        className,
      )}
      {...props}
    >
      {icon && (
        <div className="text-text-muted [&>svg]:h-10 [&>svg]:w-10">
          {icon}
        </div>
      )}
      {/*
       * A message, not a section. This used to be an <h2>, which put the empty
       * state at the same outline level as the card that contained it: the
       * "最近训练" section and its own "还没有训练记录" line became siblings.
       */}
      <p className="text-callout font-semibold text-text-primary">
        {title}
      </p>
      {description && (
        <p className="max-w-sm text-subheadline text-text-secondary">
          {description}
        </p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
