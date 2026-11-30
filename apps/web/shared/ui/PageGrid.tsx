import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@shared/lib/utils";

interface PageGridProps extends HTMLAttributes<HTMLDivElement> {
  readonly children: ReactNode;
}

/**
 * 12 列桌面等高栅格（items-stretch 保证同行左右卡片底边严格平齐）。
 */
export function PageGrid({ children, className, ...props }: PageGridProps) {
  return (
    <div
      className={cn("grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch", className)}
      {...props}
    >
      {children}
    </div>
  );
}

type GridCols = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12;

const SPAN_CLASSES: Record<GridCols, string> = {
  3: "lg:col-span-3",
  4: "lg:col-span-4",
  5: "lg:col-span-5",
  6: "lg:col-span-6",
  7: "lg:col-span-7",
  8: "lg:col-span-8",
  9: "lg:col-span-9",
  12: "lg:col-span-12",
};

interface GridSpanProps extends HTMLAttributes<HTMLDivElement> {
  readonly span: GridCols;
  readonly children: ReactNode;
}

export function GridSpan({ span, children, className, ...props }: GridSpanProps) {
  return (
    <div className={cn("flex min-w-0 flex-col [&>*]:flex-1", SPAN_CLASSES[span], className)} {...props}>
      {children}
    </div>
  );
}
