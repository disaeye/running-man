import type { ChartColors } from "@shared/lib/chart-tokens";

export type TelemetryColorKey =
  | "ctl"
  | "atl"
  | "tsb"
  | "accent"
  | "sleep"
  | "hrRest"
  | "weight"
  | "success"
  | "warning"
  | "error"
  | "dataEmphasis"
  | "zone1"
  | "zone2"
  | "zone3"
  | "zone4"
  | "zone5";

export interface TelemetryLineSeries {
  readonly id?: string;
  readonly label: string;
  readonly data: readonly (number | null)[];
  readonly colorKey?: TelemetryColorKey;
  readonly lineStyle?: "solid" | "dashed" | "dotted";
  readonly area?: boolean;
  readonly smooth?: boolean;
  readonly format?: (value: number) => string;
}

export interface TelemetryBarSeries {
  readonly id?: string;
  readonly label: string;
  readonly data: readonly (number | null)[];
  readonly colorKey?: TelemetryColorKey;
  readonly format?: (value: number) => string;
}

export interface TelemetryReferenceBand {
  readonly min: number;
  readonly max: number;
  readonly label?: string;
}

export function resolveSeriesColor(colors: ChartColors, key: TelemetryColorKey = "accent"): string {
  return colors[key] || colors.accent;
}

export function formatDefaultYTick(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return Math.abs(value) < 10 ? value.toFixed(2) : value.toFixed(1);
}
