"use client";

import { Skeleton } from "@shared/ui/Skeleton";

/**
 * Stand-in for a lazily loaded dialog or bottom sheet.
 *
 * `next/dynamic` reports a 440–530ms window between the click and the real
 * dialog's chunk arriving. A `loading: () => null` there reads as a dead click.
 * This mirrors `DialogContent mobileSheet` directly with CSS instead of
 * pulling `@radix-ui/react-dialog` into first-screen bundles.
 */
export function DialogSkeleton() {
  return (
    <div className="fixed inset-0 z-50">
      <div aria-hidden="true" className="fixed inset-0 bg-black/45" />
      <div
        role="dialog"
        aria-modal="true"
        aria-busy="true"
        aria-label="正在加载"
        className="fixed inset-x-0 bottom-0 z-50 flex w-full flex-col gap-4 overflow-hidden rounded-t-2xl rounded-b-none border-t border-border-subtle bg-surface-card p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-elevated sm:inset-x-auto sm:bottom-auto sm:top-[50%] sm:left-[50%] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:border-border-default sm:pb-6"
      >
        <span
          className="mx-auto -mt-2.5 -mb-0.5 block h-1 w-9 shrink-0 rounded-full bg-text-muted/30 sm:hidden"
          aria-hidden="true"
        />
        <Skeleton height={24} width="40%" />
        <Skeleton variant="rectangular" height={80} />
        <div className="grid grid-cols-2 gap-2.5">
          <Skeleton variant="rectangular" height={48} />
          <Skeleton variant="rectangular" height={48} />
        </div>
        <Skeleton variant="rectangular" height={44} />
      </div>
    </div>
  );
}
