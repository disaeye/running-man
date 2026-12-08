// pyright: reportMissingImports=false
import { describe, expect, it } from "vitest";
import { CHART_SUBJECT_TOKEN, ROUTE_SPEED_RAMP } from "@shared/lib/chart-subject";
import { NO_DATA_COLOR, speedToColor } from "@features/activity/components/map/map-data";

describe("B4 & B7 chart subject and route ramp roles", () => {
  it("maps pace, heart rate, and altitude to dedicated chart-* tokens", () => {
    expect(CHART_SUBJECT_TOKEN.pace).toBe("var(--color-chart-pace)");
    expect(CHART_SUBJECT_TOKEN.heartRate).toBe("var(--color-chart-heart-rate)");
    expect(CHART_SUBJECT_TOKEN.altitude).toBe("var(--color-chart-altitude)");

    for (const token of Object.values(CHART_SUBJECT_TOKEN)) {
      expect(token).not.toContain("--color-ctl");
      expect(token).not.toContain("--color-hr-rest");
      expect(token).not.toContain("--color-weight");
    }
  });

  it("keeps slow-to-fast route speed ramp away from danger red", () => {
    expect(ROUTE_SPEED_RAMP.low).toBe("var(--color-chart-ramp-low)");
    expect(ROUTE_SPEED_RAMP.high).toBe("var(--color-chart-ramp-high)");
    for (const end of [ROUTE_SPEED_RAMP.low, ROUTE_SPEED_RAMP.high]) {
      expect(end).not.toMatch(/error|hr-rest|recovery-poor/);
    }

    const slow = speedToColor(1, 1, 5);
    const fast = speedToColor(5, 1, 5);
    expect(slow).toContain("--color-chart-ramp-low");
    expect(fast).toContain("--color-chart-ramp-high");
    expect(slow).not.toMatch(/error|hr-rest|recovery-poor/);
    expect(speedToColor(null, 1, 5)).toBe(NO_DATA_COLOR);
  });
});
