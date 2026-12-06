import { describe, expect, it } from "vitest";
import { clampRatio, classifyGesture, scrubPointIndex, scrubValueLabel } from "./chart-scrub";

describe("shared chart scrub helpers", () => {
  it("distinguishes horizontal reading from vertical page scroll", () => {
    expect(classifyGesture(12, 4, "pending")).toBe("reading");
    expect(classifyGesture(4, 12, "pending")).toBe("scrolling");
  });

  it("maps the scrub ratio to the nearest data point and labels the value", () => {
    expect(scrubPointIndex(0, 5)).toBe(0);
    expect(scrubPointIndex(0.5, 5)).toBe(2);
    expect(scrubPointIndex(1, 5)).toBe(4);
    expect(scrubPointIndex(0.5, 0)).toBe(0);
    expect(scrubValueLabel("配速", "4:26/km")).toBe("配速 4:26/km");
    expect(scrubValueLabel("配速", undefined)).toBe("配速 无读数");
  });

  it("keeps ratios inside the plot bounds", () => {
    expect(clampRatio(50, 0, 100)).toBe(0.5);
    expect(clampRatio(-1, 0, 100)).toBe(0);
    expect(clampRatio(101, 0, 100)).toBe(1);
  });
});
