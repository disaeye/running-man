import type { ReactNode } from "react";
import { cn } from "@shared/lib/utils";

interface FilterBarProps {
  readonly left?: ReactNode;
  readonly right?: ReactNode;
  readonly className?: string;
}

/**
 * 统一筛选工具条容器：左侧搜索与类型切换，右侧时间与导入操作。
 */
export function FilterBar({ left, right, className }: FilterBarProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2.5 rounded-2xl border border-border-subtle bg-surface-card p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between",
        className,
      )}
    >
      {left ? <div className="flex min-w-0 flex-wrap items-center gap-2">{left}</div> : null}
      {right ? <div className="flex flex-wrap items-center gap-2 sm:justify-end">{right}</div> : null}
    </div>
  );
}
