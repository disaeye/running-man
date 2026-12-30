import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { aggregateHealthConnectRecords } from "./health-connect-aggregate";

interface OpenApiSpec {
  paths: Record<string, Record<string, unknown>>;
  components: {
    schemas: Record<string, { properties?: Record<string, unknown> }>;
  };
}

const OPENAPI_PATH = path.resolve(__dirname, "../../../../contracts/v1/openapi.json");
const spec = JSON.parse(fs.readFileSync(OPENAPI_PATH, "utf-8")) as OpenApiSpec;

describe("Health Connect & data source routing contracts", () => {
  it("exposes data-sources preferences and health-connect sync routes in OpenAPI", () => {
    expect(spec.paths["/api/v1/data-sources/preferences"]?.get).toBeDefined();
    expect(spec.paths["/api/v1/data-sources/preferences"]?.put).toBeDefined();
    expect(spec.paths["/api/v1/data-sources/health-connect/sync"]?.post).toBeDefined();

    const wellnessProps = spec.components.schemas.WellnessEntryResponse?.properties ?? {};
    expect(wellnessProps).toHaveProperty("sleep_start");
    expect(wellnessProps).toHaveProperty("sleep_end");
    expect(wellnessProps).toHaveProperty("sleep_stages");
    expect(wellnessProps).toHaveProperty("sleep_source");
  });

  it("aggregates overnight sleep sessions onto local wake-up day with chronological stages", () => {
    const days = aggregateHealthConnectRecords({
      sleepSessions: [
        {
          startTime: "2026-12-28T23:10:00+08:00",
          endTime: "2026-12-29T06:40:00+08:00",
          stages: [
            // Intentionally out of order to verify chronological sorting
            { startTime: "2026-12-29T04:00:00+08:00", endTime: "2026-12-29T05:30:00+08:00", stage: 6 }, // REM 5400s
            { startTime: "2026-12-28T23:10:00+08:00", endTime: "2026-12-29T00:40:00+08:00", stage: 4 }, // Light 5400s
            { startTime: "2026-12-29T00:40:00+08:00", endTime: "2026-12-29T02:40:00+08:00", stage: 5 }, // Deep 7200s
            { startTime: "2026-12-29T02:40:00+08:00", endTime: "2026-12-29T03:00:00+08:00", stage: 1 }, // Awake 1200s
            { startTime: "2026-12-29T03:00:00+08:00", endTime: "2026-12-29T04:00:00+08:00", stage: 4 }, // Light 3600s
            { startTime: "2026-12-29T05:30:00+08:00", endTime: "2026-12-29T06:40:00+08:00", stage: 4 }, // Light 4200s
          ],
        },
      ],
      hrvRecords: [
        { time: "2026-12-29T05:00:00+08:00", heartRateVariabilityMillis: 62.4 },
        { time: "2026-12-29T06:30:00+08:00", heartRateVariabilityMillis: 68.0 },
      ],
      rhrRecords: [
        { time: "2026-12-29T06:30:00+08:00", beatsPerMinute: 47 },
        { time: "2026-12-29T07:00:00+08:00", beatsPerMinute: 49 },
      ],
      weightRecords: [{ time: "2026-12-29T07:15:00+08:00", weight: { inKilograms: 64.36 } }],
      stepsRecords: [
        { startTime: "2026-12-29T08:00:00+08:00", endTime: "2026-12-29T09:00:00+08:00", count: 4200 },
        { startTime: "2026-12-29T18:00:00+08:00", endTime: "2026-12-29T19:00:00+08:00", count: 6300 },
      ],
      spo2Records: [{ time: "2026-12-29T06:00:00+08:00", percentage: 98.4 }],
      respRecords: [{ time: "2026-12-29T06:00:00+08:00", rate: 14.2 }],
      activeCalRecords: [
        { startTime: "2026-12-29T08:00:00+08:00", endTime: "2026-12-29T09:00:00+08:00", energy: { inKilocalories: 512.4 } },
      ],
      floorsRecords: [{ startTime: "2026-12-29T12:00:00+08:00", endTime: "2026-12-29T12:30:00+08:00", floors: 8 }],
    });

    expect(days).toHaveLength(1);
    const d = days[0];
    expect(d.day).toBe("2026-12-29");
    expect(d.sleep_start).toBe("2026-12-28T23:10:00+08:00");
    expect(d.sleep_end).toBe("2026-12-29T06:40:00+08:00");
    expect(d.deep_sleep_s).toBe(7200);
    expect(d.rem_sleep_s).toBe(5400);
    expect(d.light_sleep_s).toBe(13200);
    expect(d.awake_sleep_s).toBe(1200);
    // sleep_secs excludes awake time when stage breakdown is available
    expect(d.sleep_secs).toBe(7200 + 5400 + 13200);
    expect(d.sleep_stages).toHaveLength(6);
    expect(d.sleep_stages?.[0]?.stage).toBe("light");
    expect(d.sleep_stages?.[1]?.stage).toBe("deep");
    expect(d.sleep_stages?.[4]?.stage).toBe("rem");
    expect(d.hrv).toBe(65.2);
    expect(d.resting_hr).toBe(48);
    expect(d.weight).toBe(64.4);
    expect(d.steps).toBe(10500);
    expect(d.spo2).toBe(98);
    expect(d.respiration_rate).toBe(14.2);
    expect(d.active_kcal).toBe(512);
    expect(d.floors_climbed).toBe(8);
  });

  it("falls back to session duration when Health Connect sleep session has no stages", () => {
    const days = aggregateHealthConnectRecords({
      sleepSessions: [
        {
          startTime: "2026-12-28T23:30:00+08:00",
          endTime: "2026-12-29T06:30:00+08:00",
        },
      ],
    });
    expect(days).toHaveLength(1);
    expect(days[0].sleep_secs).toBe(7 * 3600);
    expect(days[0].sleep_stages).toBeUndefined();
  });
});
