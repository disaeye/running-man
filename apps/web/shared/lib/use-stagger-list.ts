"use client";

import { useEffect, useState } from "react";
import { usePrefersReducedMotion } from "@shared/lib/use-prefers-reduced-motion";

/** Items past this index all share the last delay: a long list must not feel sluggish. */
export const STAGGER_MAX_ITEMS = 8;

/** How long the entrance takes, including the last row's delay. */
const STAGGER_WINDOW_MS = 600;

/**
 * Whether a list's rows should enter one after another.
 *
 * The first render never staggers: the reader came for the rows, and delaying
 * them to play an entrance makes the page feel slower. Staggering starts when
 * the item count changes, which is what a filter change, a period switch or a
 * sync landing looks like — the point where "these are new results" is worth
 * showing.
 *
 * Under `prefers-reduced-motion` the answer is always "no".
 *
 * `epoch` counts changes during render (React's documented pattern for derived
 * state), so a change is visible in the same commit that produced the new rows.
 * The window closes on a timer, which is a subscription rather than a render
 * decision — hence `useSyncExternalStore` rather than a `setState` in an effect.
 */
export function useStaggerList(itemCount: number): boolean {
  const reducedMotion = usePrefersReducedMotion();
  const [seen, setSeen] = useState({ count: itemCount, epoch: 0 });
  const [closedEpoch, setClosedEpoch] = useState(0);

  if (seen.count !== itemCount) {
    setSeen({ count: itemCount, epoch: seen.epoch + 1 });
  }

  useEffect(() => {
    if (seen.epoch === 0 || closedEpoch === seen.epoch) return;
    const timer = setTimeout(() => setClosedEpoch(seen.epoch), STAGGER_WINDOW_MS);
    return () => clearTimeout(timer);
  }, [seen.epoch, closedEpoch]);

  return seen.epoch > 0 && closedEpoch !== seen.epoch && !reducedMotion && itemCount > 0;
}

/**
 * The CSS custom property that positions a row in the stagger sequence.
 *
 * `--stagger-index` is clamped by the stylesheet, so a caller can pass the raw
 * row index without checking the list length.
 */
export function staggerStyle(index: number): { "--stagger-index": number } {
  return { "--stagger-index": Math.min(index, STAGGER_MAX_ITEMS - 1) };
}
