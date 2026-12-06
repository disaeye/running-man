"use client";

import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from "react";

/**
 * Pointer scrubbing shared by every chart, so a finger reads the same way on
 * all of them.
 *
 * The rules come from the activity stream charts, which were the only place
 * that got this right:
 *
 *  - a touch drag is classified once, on the first 8px of movement: horizontal
 *    means "read the chart", vertical means "scroll the page". Without that,
 *    reading a chart on a phone fights the scroll.
 *  - a touch reading **stays** after the finger lifts, until the reader closes
 *    it. A hover reading disappears with the pointer, which is why a mouse can
 *    share the same code.
 *  - a mouse read clears on leave.
 *
 * `onScrub` receives `null` when the reading should be cleared.
 */
export type ScrubSource = "mouse" | "selection";

export interface ChartScrubOptions {
  /** Called with a 0–1 position along the plot, or `null` to clear. */
  readonly onScrub: (ratio: number | null, source: ScrubSource) => void;
  /** Fraction of the element's width that is plot padding on each side. */
  readonly inset?: number;
}

type GestureMode = "pending" | "reading" | "scrolling";

interface GestureState {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  mode: GestureMode;
}

const THRESHOLD_PX = 8;

export function classifyGesture(dx: number, dy: number, current: GestureMode): GestureMode {
  if (current !== "pending") return current;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < THRESHOLD_PX) return "pending";
  return Math.abs(dx) > Math.abs(dy) ? "reading" : "scrolling";
}

export function clampRatio(clientX: number, left: number, width: number): number {
  if (width <= 0) return 0;
  return Math.min(1, Math.max(0, (clientX - left) / width));
}

export function scrubPointIndex(ratio: number, count: number): number {
  if (count <= 1) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(ratio * (count - 1))));
}

export function scrubValueLabel(label: string, value: string | number | undefined): string {
  return value == null ? `${label} 无读数` : `${label} ${value}`;
}

/**
 * Scrub handlers for a chart's plot area. Spread the returned props onto the
 * element that covers the plot; `touch-pan-y` leaves vertical scrolling to the browser.
 * The markers make handler installation and persistent touch selection observable.
 */
export function useChartScrub({ onScrub, inset = 0 }: ChartScrubOptions) {
  const gesture = useRef<GestureState | null>(null);
  const inputSource = useRef<"mouse" | "touch" | null>(null);

  const emit = useCallback(
    (clientX: number, element: HTMLElement, source: ScrubSource) => {
      const rect = element.getBoundingClientRect();
      const raw = clampRatio(clientX, rect.left, rect.width);
      const usable = 1 - inset * 2;
      onScrub(usable <= 0 ? raw : Math.min(1, Math.max(0, (raw - inset) / usable)), source);
    },
    [onScrub, inset],
  );

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType !== "touch") return;
      inputSource.current = "touch";
      gesture.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        mode: "pending",
      };
    },
    [],
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType !== "touch") {
        inputSource.current = "mouse";
        emit(event.clientX, event.currentTarget, "mouse");
        return;
      }
      const active = gesture.current;
      if (!active || active.pointerId !== event.pointerId) return;
      active.mode = classifyGesture(
        event.clientX - active.startX,
        event.clientY - active.startY,
        active.mode,
      );
      if (active.mode === "reading") emit(event.clientX, event.currentTarget, "selection");
    },
    [emit],
  );

  const onPointerUp = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    // A touch reading survives the finger lifting; only an explicit close clears it.
    gesture.current = null;
  }, []);

  const onPointerCancel = useCallback(() => {
    gesture.current = null;
  }, []);

  const onPointerLeave = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType === "touch" || inputSource.current !== "mouse") return;
      inputSource.current = null;
      onScrub(null, "mouse");
    },
    [onScrub],
  );

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onPointerLeave,
    "data-chart-scrub-handlers": "shared-pointer-v1",
    "data-chart-scrub-persistent": "touch-selection",
  };
}
