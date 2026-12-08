// @vitest-environment jsdom
// pyright: reportMissingImports=false
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChartFrame, CHART_HEIGHT_PX } from "./ChartFrame";
import { classifyGesture, clampRatio } from "@shared/lib/chart-scrub";

describe("ChartFrame", () => {
  it("titles a chart with its conclusion, not its metric name", () => {
    render(<ChartFrame title="比上周快 4 秒"><svg /></ChartFrame>);
    expect(screen.getByText("比上周快 4 秒")).toBeTruthy();
  });

  it("renders a legend whenever series are given", () => {
    render(
      <ChartFrame
        title="负荷与恢复"
        legend={[
          { label: "CTL", color: "var(--color-series-5)", value: "18.0" },
          { label: "ATL", color: "var(--color-series-6)", lineStyle: "dashed" },
        ]}
      >
        <svg />
      </ChartFrame>,
    );
    expect(screen.getByText("CTL")).toBeTruthy();
    expect(screen.getByText("18.0")).toBeTruthy();
    expect(screen.getByText("ATL")).toBeTruthy();
  });

  it("shows no legend for a single unnamed series", () => {
    render(<ChartFrame title="阈值配速趋势"><svg /></ChartFrame>);
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("limits a plot to one of three fixed heights", () => {
    for (const [height, px] of Object.entries(CHART_HEIGHT_PX)) {
      const { container, unmount } = render(
        <ChartFrame title="t" height={height as keyof typeof CHART_HEIGHT_PX}><svg /></ChartFrame>,
      );
      expect(container.querySelector("[data-chart-height]")?.getAttribute("data-chart-height")).toBe(height);
      expect(container.querySelector("figure > div")?.getAttribute("style")).toContain(`${px}px`);
      unmount();
    }
    expect(Object.keys(CHART_HEIGHT_PX)).toEqual(["compact", "stream", "standard"]);
  });

  it("requires a title or legend identity, text summary, and shared scrub contract", () => {
    const { container } = render(
      <ChartFrame
        title="每日负荷"
        summary={[{ label: "TSS", start: "10", turning: null, end: "30", points: 4 }]}
        ariaLabel="每日 TSS 读数"
        scrubLabel={(ratio) => `TSS ${Math.round(ratio * 100)}`}
      >
        <svg />
      </ChartFrame>,
    );
    const figure = container.querySelector("figure")!;
    const plot = figure.querySelector("[data-chart-scrub]")!;
    expect(figure.querySelector("figcaption")?.textContent).toBe("每日负荷");
    expect(plot).toHaveAttribute("aria-label", "每日 TSS 读数");
    expect(figure.querySelector('[data-testid="chart-data-summary-toggle"]')).not.toBeNull();
  });

  it("rejects a fourth height tier at compile time", () => {
    // `auto` was a content-sized fourth tier, which made "three heights"
    // unverifiable on the page: `data-chart-height` could be anything. The
    // type is the gate, so this assignment must not type-check.
    // @ts-expect-error - "auto" is not a ChartHeight
    const fourth: keyof typeof CHART_HEIGHT_PX = "auto";
    expect(Object.keys(CHART_HEIGHT_PX)).not.toContain(fourth);
  });

  it("replaces the plot with the shared empty state", () => {
    render(<ChartFrame title="t" empty="该时间范围暂无数据"><svg /></ChartFrame>);
    const empty = screen.getByText("该时间范围暂无数据").closest("[data-empty-state]");
    expect(empty).toHaveAttribute("data-empty-state", "chart");
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("signals an adapter when its plot should grow in", () => {
    const { container, rerender } = render(<ChartFrame title="t"><svg /></ChartFrame>);
    expect(container.querySelector("[data-chart-draw]")?.getAttribute("data-chart-draw")).toBe("ready");
    rerender(<ChartFrame title="t" empty="暂无数据"><svg /></ChartFrame>);
    expect(container.querySelector("[data-chart-draw]")?.getAttribute("data-chart-draw")).toBe("empty");
  });

  it("keeps the plot box the same height empty or full, so data never shifts the page", () => {
    const { container, rerender } = render(<ChartFrame title="t" height="standard"><svg /></ChartFrame>);
    const box = container.querySelector("[data-chart-draw]");
    const full = box?.getAttribute("style");
    rerender(<ChartFrame title="t" height="standard" empty="暂无数据"><svg /></ChartFrame>);
    expect(container.querySelector("[data-chart-draw]")?.getAttribute("style")).toBe(full);
    expect(full).toContain("220px");
  });

  it("keeps the text alternative for the data", () => {
    render(
      <ChartFrame
        title="t"
        summary={[{ label: "CTL", start: "10", turning: null, end: "18", points: 12 }]}
      >
        <svg />
      </ChartFrame>,
    );
    expect(screen.getByTestId("chart-data-summary-toggle")).toBeTruthy();
  });
});

describe("chart scrub", () => {
  it("reads a horizontal touch drag and scrolls a vertical one", () => {
    expect(classifyGesture(3, 2, "pending")).toBe("pending");
    expect(classifyGesture(12, 4, "pending")).toBe("reading");
    expect(classifyGesture(4, 12, "pending")).toBe("scrolling");
  });

  it("does not reclassify a drag once its direction is decided", () => {
    expect(classifyGesture(2, 30, "reading")).toBe("reading");
    expect(classifyGesture(30, 2, "scrolling")).toBe("scrolling");
  });

  it("clamps a reading to the plot", () => {
    expect(clampRatio(50, 0, 100)).toBe(0.5);
    expect(clampRatio(-20, 0, 100)).toBe(0);
    expect(clampRatio(180, 0, 100)).toBe(1);
    expect(clampRatio(50, 0, 0)).toBe(0);
  });
});

describe("ChartFrame scrub wiring", () => {
  it("exposes shared pointer handlers on every chart plot", () => {
    const { container } = render(<ChartFrame title="t"><div data-testid="plot" /></ChartFrame>);
    const plot = container.querySelector('[data-chart-scrub="shared"]');
    expect(plot).not.toBeNull();
    expect(plot).toHaveAttribute("data-chart-scrub-active", "false");
    expect(plot).toHaveProperty("onpointerdown");
    expect(plot).toHaveProperty("onpointermove");
    expect(plot).toHaveProperty("onpointerup");
  });

  it("shows and clears a mouse crosshair", () => {
    const { container } = render(<ChartFrame title="t" scrubLabel={(ratio) => `TSS ${Math.round(ratio * 100)}`}><div data-testid="plot" /></ChartFrame>);
    const plot = container.querySelector('[data-chart-scrub="shared"]')!;
    vi.spyOn(plot, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 40, width: 100, height: 40, toJSON: () => ({}),
    });
    fireEvent.pointerMove(plot, { pointerType: "mouse", clientX: 25, clientY: 10 });
    expect(container.querySelector("[data-chart-crosshair]")).toHaveStyle({ left: "25%" });
    expect(container.querySelector("[data-chart-scrub-value]")).toHaveTextContent("TSS 25");
    expect(plot).toHaveAttribute("data-chart-scrub-active", "true");
    fireEvent.pointerLeave(plot, { pointerType: "mouse" });
    expect(container.querySelector("[data-chart-crosshair]")).toBeNull();
    expect(plot).toHaveAttribute("data-chart-scrub-active", "false");
  });

  it("retains a touch reading until the close button is activated", () => {
    const { container } = render(<ChartFrame title="t" scrubLabel={(ratio) => `TSS ${Math.round(ratio * 100)}`}><div data-testid="plot" /></ChartFrame>);
    const plot = container.querySelector('[data-chart-scrub="shared"]')!;
    vi.spyOn(plot, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 40, width: 100, height: 40, toJSON: () => ({}),
    });
    fireEvent.pointerDown(plot, { pointerType: "touch", pointerId: 7, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(plot, { pointerType: "touch", pointerId: 7, clientX: 35, clientY: 11 });
    fireEvent.pointerUp(plot, { pointerType: "touch", pointerId: 7, clientX: 35, clientY: 11 });
    expect(container.querySelector("[data-chart-crosshair]")).toHaveStyle({ left: "35%" });
    expect(container.querySelector("[data-chart-scrub-value]")).toHaveTextContent("TSS 35");
    fireEvent.click(screen.getByRole("button", { name: "关闭t选定读数" }));
    expect(container.querySelector("[data-chart-crosshair]")).toBeNull();
  });
});
