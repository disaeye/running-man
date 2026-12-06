// pyright: reportMissingImports=false
import { describe, expect, it } from "vitest";
import { toneStyle } from "./workout-tone";

describe("workout tone role boundaries", () => {
  it("keeps ordinary strain data neutral in calendar rows", () => {
    const style = toneStyle("strain");
    expect(style.badge).toBe("neutral");
    expect(style.dotClass).toBe("bg-text-muted");
    expect(style.cardWash).toBe("bg-surface-subtle/85");
    expect(style.cardWash).not.toContain("tint-strain");
    expect(style.cardWash).not.toContain("primary");
  });

  it("uses the chart-load role only for a quantitative load bar", () => {
    const style = toneStyle("strain");
    expect(style.barClass).toBe("bg-chart-load");
    expect(style.barClass).not.toContain("fill-strain");
  });
});
