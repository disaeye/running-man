"use client";

import { usePrefersReducedMotion } from "@shared/lib/use-prefers-reduced-motion";

/** A short tap, not a buzz: 8ms is at the edge of what a phone reports as a tick. */
export const HAPTIC_TAP_MS = 8;

/**
 * Haptic feedback for the two moments that deserve it.
 *
 * Only a committed action gets a tick — logging today's training, saving a
 * workout. A tap on every button would make the phone vibrate through ordinary
 * navigation, which is how users end up turning haptics off entirely.
 *
 * Returns `false` when nothing was felt, so a caller can tell a silent device
 * from a satisfied one. The API is absent on iOS Safari, so every call has to
 * be optional.
 */
export function useHaptics() {
  const reducedMotion = usePrefersReducedMotion();

  function tap(): boolean {
    if (reducedMotion) return false;
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return false;
    try {
      return navigator.vibrate(HAPTIC_TAP_MS);
    } catch {
      // Some browsers throw when vibration is blocked by policy.
      return false;
    }
  }

  return { tap };
}
