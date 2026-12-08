// @vitest-environment jsdom
// pyright: reportMissingImports=false
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EmptyState } from "./EmptyState";

/**
 * The three framings an empty region can take, and why each exists.
 *
 * Before `variant` there were six hand-written dashed frames across the app,
 * with three radii and three border colours, so "empty" looked different on
 * every screen. These tests pin the contract a caller relies on: the variant
 * decides the frame, and the default is the one that replaces a whole card.
 */
describe("EmptyState", () => {
  it("frames a whole empty card with a dashed border by default", () => {
    render(<EmptyState title="暂无最佳成绩" />);
    const node = screen.getByText("暂无最佳成绩").closest("[data-empty-state]");
    expect(node).toHaveAttribute("data-empty-state", "dashed");
    expect(node?.className).toContain("border-dashed");
    expect(node?.className).toContain("rounded-lg");
  });

  it("frames an empty row inside a populated card with no border at all", () => {
    render(<EmptyState variant="inline" title="暂无力量课程" />);
    const node = screen.getByText("暂无力量课程").closest("[data-empty-state]");
    expect(node).toHaveAttribute("data-empty-state", "inline");
    expect(node?.className).not.toContain("border-dashed");
    expect(node?.className).not.toContain("rounded-");
  });

  it("gives an empty chart a minimum height so the page does not jump", () => {
    render(<EmptyState variant="chart" title="该时间范围暂无数据" />);
    const node = screen.getByText("该时间范围暂无数据").closest("[data-empty-state]");
    expect(node).toHaveAttribute("data-empty-state", "chart");
    expect(node?.className).toContain("min-h-40");
    expect(node?.className).not.toContain("border-dashed");
  });

  it("keeps the message out of the heading outline", () => {
    // An <h2> here would make the empty state a sibling of the card that
    // contains it, so "最近训练" and its own "还没有训练记录" would be peers.
    render(<EmptyState title="还没有训练记录" description="同步后在此显示" />);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByText("还没有训练记录").tagName).toBe("P");
    expect(screen.getByText("同步后在此显示")).toBeTruthy();
  });

  it("renders the action slot when one is given", () => {
    render(<EmptyState title="还没有里程碑" action={<button type="button">添加</button>} />);
    expect(screen.getByRole("button", { name: "添加" })).toBeTruthy();
  });
});
