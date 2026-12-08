// @vitest-environment jsdom
// pyright: reportMissingImports=false
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCountUp } from "./use-count-up";

/**
 * The three rules that make a count-up an improvement rather than decoration:
 * it never delays the first paint, it runs when the value moves, and it is
 * skipped entirely when the reader asked for less motion.
 */
function Probe({ value }: { readonly value: number | null }) {
  const displayed = useCountUp(value);
  return <span data-testid="value">{displayed == null ? "none" : displayed.toFixed(1)}</span>;
}

let reducedMotion = false;
const listeners = new Set<() => void>();

function setReducedMotion(next: boolean) {
  reducedMotion = next;
  listeners.forEach((listener) => listener());
}

beforeEach(() => {
  reducedMotion = false;
  listeners.clear();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduce") ? reducedMotion : false,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    return setTimeout(() => callback(performance.now()), 16) as unknown as number;
  });
  vi.stubGlobal("cancelAnimationFrame", (handle: number) => clearTimeout(handle));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useCountUp", () => {
  it("shows the final value on first render, without animating", () => {
    render(<Probe value={47.5} />);
    // No frame has run yet; the first paint must already be the real number.
    expect(screen.getByTestId("value").textContent).toBe("47.5");
  });

  it("animates when the value changes", async () => {
    const { rerender } = render(<Probe value={40} />);
    expect(screen.getByTestId("value").textContent).toBe("40.0");
    rerender(<Probe value={50} />);
    // Immediately after the change the reading is still near the old value…
    expect(Number(screen.getByTestId("value").textContent)).toBeLessThan(50);
    // …and it settles on the new one once the frames have run.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    expect(screen.getByTestId("value").textContent).toBe("50.0");
  });

  it("does not animate when the value is unchanged", async () => {
    const { rerender } = render(<Probe value={40} />);
    rerender(<Probe value={40} />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    expect(screen.getByTestId("value").textContent).toBe("40.0");
  });

  it("skips the animation under prefers-reduced-motion", async () => {
    const { rerender } = render(<Probe value={40} />);
    setReducedMotion(true);
    rerender(<Probe value={50} />);
    // Straight to the new value: no intermediate frame.
    expect(screen.getByTestId("value").textContent).toBe("50.0");
  });

  it("passes a missing value through", () => {
    render(<Probe value={null} />);
    expect(screen.getByTestId("value").textContent).toBe("none");
  });
});
