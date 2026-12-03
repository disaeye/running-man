"use client";

import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { cn } from "@shared/lib/utils";

export interface PageHeaderProps {
  readonly title: ReactNode;
  /** 可选日期或区间上下文说明，不用于装饰性眉标。 */
  readonly meta?: ReactNode;
  readonly description?: ReactNode;
  /** 置于标题右侧的内联分段切换槽（例如 周历 | 月历 | 记录）。 */
  readonly inlineControl?: ReactNode;
  readonly action?: ReactNode;
  readonly back?: boolean;
  readonly onBack?: () => void;
  readonly children?: ReactNode;
  readonly className?: string;
}

/**
 * 全站统一页头锚点栏：左侧主标题 + 可选内联切换，右侧操作区。
 */
export function PageHeader({
  title,
  meta,
  description,
  inlineControl,
  action,
  back = false,
  onBack,
  children,
  className = "",
}: PageHeaderProps) {
  const hasControls = Boolean(inlineControl || action);
  const compactRow = Boolean(!inlineControl && !back && action);
  const heading = (
    <div className={cn("flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5", compactRow && "flex-col sm:flex-row sm:items-baseline")}>
      <h1
        data-page-title
        className={cn(
          "min-w-0 font-semibold leading-snug tracking-tight text-text-primary text-title2 sm:text-display-sm",
          compactRow ? "max-w-full truncate" : "shrink-0 break-words",
        )}
      >
        {title}
      </h1>
      {meta ? (
        <span className="num truncate text-caption1 font-normal text-text-muted">{meta}</span>
      ) : null}
    </div>
  );

  return (
    <header className={cn("space-y-2.5 pb-1 lg:space-y-2 lg:border-b lg:border-border-subtle lg:pb-3", className)}>
      <div
        className={cn(
          "flex gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4",
          compactRow ? "flex-row items-center justify-between" : "flex-col",
        )}
      >
        {back ? (
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label="返回"
              className="focus-ring tactile -ml-1 flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-border-default bg-surface-overlay text-text-secondary hover:bg-surface-active hover:text-text-primary lg:min-h-10 lg:min-w-10"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
            {heading}
          </div>
        ) : (
          heading
        )}
        {hasControls ? (
          <div
            className={cn(
              "flex min-w-0 items-center gap-2",
              compactRow
                ? "shrink-0 justify-end"
                : "w-full flex-wrap justify-between sm:flex-1 sm:flex-nowrap sm:justify-end",
            )}
          >
            {inlineControl ? (
              <div className="w-full sm:mr-auto sm:w-auto">{inlineControl}</div>
            ) : null}
            {action ? (
              <div
                className={cn(
                  "flex items-center justify-end gap-2",
                  compactRow ? "shrink-0" : "w-full flex-wrap sm:w-auto sm:flex-nowrap",
                )}
              >
                {action}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {description ? (
        <p className="text-subheadline leading-relaxed text-text-secondary">{description}</p>
      ) : null}
      {children ? <div className="pt-1">{children}</div> : null}
    </header>
  );
}

/**
 * 标准工作区页面容器：统一顶栏 + 纵向 16px 栅格节奏。
 */
export function Page({
  title,
  meta,
  inlineControl,
  right,
  back,
  onBack,
  children,
}: {
  readonly title: ReactNode;
  readonly meta?: ReactNode;
  readonly inlineControl?: ReactNode;
  readonly right?: ReactNode;
  readonly back?: boolean;
  readonly onBack?: () => void;
  readonly children: ReactNode;
}) {
  return (
    <div className="page-stack">
      <PageHeader
        title={title}
        meta={meta}
        inlineControl={inlineControl}
        action={right}
        back={back}
        onBack={onBack}
      />
      <div className="space-y-4">{children}</div>
    </div>
  );
}
