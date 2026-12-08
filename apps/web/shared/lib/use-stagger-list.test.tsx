// @vitest-environment jsdom
// pyright: reportMissingImports=false
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STAGGER_MAX_ITEMS, staggerStyle, useStaggerList } from "./use-stagger-list";

function Probe({ count }: { readonly count: number }) {
  const active = useStaggerList(count);
  return <span data-testid="active">{active ? "yes" : "no"}</span>;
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
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useStaggerList", () => {
  it("does not stagger the first render", () => {
    render(<Probe count={5} />);
    expect(screen.getByTestId("active").textContent).toBe("no");
  });

  it("staggers once the item count changes", () => {
    const { rerender } = render(<Probe count={5} />);
    rerender(<Probe count={3} />);
    expect(screen.getByTestId("active").textContent).toBe("yes");
  });

  it("re-arms after the entrance finished, so the next change staggers again", async () => {
    const { rerender } = render(<Probe count={5} />);
    rerender(<Probe count={3} />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    expect(screen.getByTestId("active").textContent).toBe("no");
    rerender(<Probe count={8} />);
    expect(screen.getByTestId("active").textContent).toBe("yes");
  });

  it("never staggers under prefers-reduced-motion", () => {
    const { rerender } = render(<Probe count={5} />);
    setReducedMotion(true);
    rerender(<Probe count={3} />);
    expect(screen.getByTestId("active").textContent).toBe("no");
  });

  it("does not stagger an empty list", () => {
    const { rerender } = render(<Probe count={5} />);
    rerender(<Probe count={0} />);
    expect(screen.getByTestId("active").textContent).toBe("no");
  });
});

describe("staggerStyle", () => {
  it("passes the row index through", () => {
    expect(staggerStyle(3)).toEqual({ "--stagger-index": 3 });
  });

  it("clamps past the last staggered row, so a long list does not drag", () => {
    expect(staggerStyle(STAGGER_MAX_ITEMS + 5)).toEqual({ "--stagger-index": STAGGER_MAX_ITEMS - 1 });
  });
});
