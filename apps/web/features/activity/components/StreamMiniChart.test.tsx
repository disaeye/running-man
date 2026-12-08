// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StreamMiniChart } from "./StreamMiniChart";

const points = [
  { timeSec: 0, value: 100 },
  { timeSec: 10, value: 140 },
  { timeSec: 20, value: 120 },
];
const formatValue = (value: number) => String(value);

describe("StreamMiniChart", () => {
  it("retains its scrub reading, crosshair and accessible summary when updated", () => {
    const props = {
      title: "心率",
      unit: "bpm",
      points,
      domain: { start: 0, end: 20 },
      color: "var(--color-chart-pace)",
      formatValue,
      onHoverTime: vi.fn(),
      hoverTimeSec: 10,
    };
    const { container, rerender } = render(<StreamMiniChart {...props} />);
    expect(container.querySelector("[data-chart-crosshair]")).not.toBeNull();
    expect(container.textContent).toContain("140 bpm");
    fireEvent.click(screen.getByRole("button", { name: "查看数据" }));
    const table = screen.getByTestId("chart-data-table");
    expect(within(table).getByText("3")).toBeInTheDocument();
    expect(within(table).getByText("0:10 140 bpm")).toBeInTheDocument();

    rerender(<StreamMiniChart {...props} hoverTimeSec={20} />);
    expect(container.textContent).toContain("120 bpm");
    expect(within(table).getByText("0:10 140 bpm")).toBeInTheDocument();
  });
});
