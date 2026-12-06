"use client";

import { useEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "@shared/lib/use-prefers-reduced-motion";

export interface CountUpOptions {
  /** Milliseconds the count takes. */
  readonly durationMs?: number;
}

const DEFAULT_DURATION_MS = 520;

/**
 * Animate a number towards a new value — but only when the value *changes*.
 *
 * The first render always shows the final value. A count-up on first paint
 * delays the number the reader came for and costs a layout shift, so it would
 * make the page slower to use while looking busier. What the animation is for
 * is a *change*: a sync lands, a period switches, a filter narrows the set, and
 * the reader gets to see the number move rather than silently swap.
 *
 * Under `prefers-reduced-motion` the value is returned as-is.
 */
export function useCountUp(value: number | null | undefined, options: CountUpOptions = {}): number | null {
  const { durationMs = DEFAULT_DURATION_MS } = options;
  const reducedMotion = usePrefersReducedMotion();
  const [displayed, setDisplayed] = useState<number | null>(value ?? null);
  const previous = useRef<number | null>(value ?? null);
  const mounted = useRef(false);

  useEffect(() => {
    const target = value ?? null;
    // First render: adopt the value, never animate it.
    if (!mounted.current) {
      mounted.current = true;
      previous.current = target;
      setDisplayed(target);
      return;
    }
    const from = previous.current;
    previous.current = target;
    if (reducedMotion || from == null || target == null || from === target) {
      setDisplayed(target);
      return;
    }

    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      // ease-out: the number settles rather than stopping dead.
      const eased = 1 - (1 - progress) ** 3;
      setDisplayed(from + (target - from) * eased);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, durationMs, reducedMotion]);

  return displayed;
}
