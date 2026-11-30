import type { HTMLAttributes, ReactNode } from "react";
import { Card } from "@shared/ui/Card";

interface ChartShellProps extends HTMLAttributes<HTMLDivElement> {
  readonly title: string;
  readonly subtitle?: string;
  readonly provenance?: string;
  readonly legend?: ReactNode;
  readonly empty?: boolean;
  readonly emptyMessage?: string;
  readonly children?: ReactNode;
}

export function ChartShell({
  title,
  subtitle,
  provenance,
  legend,
  empty = false,
  emptyMessage = "暂无数据",
  className = "",
  children,
  ...props
}: ChartShellProps) {
  return (
    <Card padding="md" className={className} {...props}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-subheadline font-semibold text-text-primary">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-caption1 text-text-muted">{subtitle}</p> : null}
        </div>
        {legend ? <div className="flex shrink-0 items-center gap-3">{legend}</div> : null}
      </div>

      <div className="mt-3 min-h-[200px] flex-1">
        {empty ? (
          <div className="flex h-full min-h-[200px] items-center justify-center rounded-lg bg-surface-overlay/60">
            <p className="text-subheadline text-text-muted">{emptyMessage}</p>
          </div>
        ) : (
          children
        )}
      </div>

      {provenance ? <p className="mt-2.5 text-caption1 text-text-muted">{provenance}</p> : null}
    </Card>
  );
}
