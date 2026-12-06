"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { cn } from "@shared/lib/utils";
import { usePrefersReducedMotion } from "@shared/lib/use-prefers-reduced-motion";

/** How far the reader must pull before a release refreshes. */
const TRIGGER_PX = 72;
/** Movement below this is treated as a scroll, not a pull. */
const DEAD_ZONE_PX = 12;
/** Resistance: the indicator trails the finger so the pull feels weighted. */
const RESISTANCE = 0.5;

interface PullToRefreshProps {
  readonly onRefresh: () => Promise<unknown> | unknown;
  readonly children: React.ReactNode;
  readonly className?: string;
}

/**
 * Pull-to-refresh for the mobile shell.
 *
 * A training app is opened to check today's numbers, and on a phone the
 * established gesture for "is this current?" is a pull. Without it the reader
 * has to find a sync button, which is what the training page used to stack in
 * its header.
 *
 * It only engages at the top of the scroll, so it never fights a normal
 * scroll, and it yields when the reader asked for less motion.
 */
export function PullToRefresh({ onRefresh, children, className = "" }: PullToRefreshProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [offset, setOffset] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const start = useRef<{ y: number; engaged: boolean } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const atTop = useCallback(() => {
    if (typeof window === "undefined") return true;
    return window.scrollY <= 0;
  }, []);

  useEffect(() => {
    if (reducedMotion || refreshing) return;
    const node = containerRef.current;
    if (!node) return;

    const onTouchStart = (event: TouchEvent) => {
      if (!atTop() || event.touches.length !== 1) {
        start.current = null;
        return;
      }
      start.current = { y: event.touches[0]!.clientY, engaged: false };
    };

    const onTouchMove = (event: TouchEvent) => {
      const origin = start.current;
      if (!origin) return;
      const delta = event.touches[0]!.clientY - origin.y;
      if (delta <= 0) {
        setOffset(0);
        return;
      }
      if (!origin.engaged && delta < DEAD_ZONE_PX) return;
      origin.engaged = true;
      setOffset(Math.min(TRIGGER_PX * 1.5, delta * RESISTANCE));
    };

    const onTouchEnd = () => {
      const shouldRefresh = start.current?.engaged && offset >= TRIGGER_PX * RESISTANCE * 2;
      start.current = null;
      if (!shouldRefresh) {
        setOffset(0);
        return;
      }
      setRefreshing(true);
      void Promise.resolve(onRefresh()).finally(() => {
        setRefreshing(false);
        setOffset(0);
      });
    };

    node.addEventListener("touchstart", onTouchStart, { passive: true });
    node.addEventListener("touchmove", onTouchMove, { passive: true });
    node.addEventListener("touchend", onTouchEnd);
    node.addEventListener("touchcancel", onTouchEnd);
    return () => {
      node.removeEventListener("touchstart", onTouchStart);
      node.removeEventListener("touchmove", onTouchMove);
      node.removeEventListener("touchend", onTouchEnd);
      node.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [atTop, offset, onRefresh, reducedMotion, refreshing]);

  const activeOffset = reducedMotion ? 0 : offset;
  const activeRefreshing = reducedMotion ? false : refreshing;
  const progress = Math.min(1, activeOffset / (TRIGGER_PX * RESISTANCE * 2));
  return (
    <div ref={containerRef} className={cn("relative", className)}>
      {activeOffset > 0 || activeRefreshing ? (
        <div
          aria-hidden="true"
          style={{ height: activeRefreshing ? TRIGGER_PX * 0.5 : activeOffset }}
          className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-center overflow-hidden"
        >
          <RefreshCw
            className={cn("size-5 text-text-muted", activeRefreshing && "animate-spin")}
            style={activeRefreshing ? undefined : { transform: `rotate(${progress * 180}deg)` }}
          />
        </div>
      ) : null}
      <div style={activeOffset > 0 ? { transform: `translateY(${activeOffset}px)` } : undefined}>
        {children}
      </div>
    </div>
  );
}
