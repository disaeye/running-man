/**
 * One place that maps a chart's subject to its colour.
 *
 * The shipped code picked a colour per chart by reaching for whichever semantic
 * token looked right: pace used `--color-ctl` (fitness), heart rate used
 * `--color-hr-rest` (resting heart rate), altitude used `--color-weight` (body
 * weight). A future palette change to any of those tokens would silently
 * repaint an unrelated chart. The route map had the mirror problem: slow was
 * painted with `--color-error`, so on the same screen red meant "slow" on the
 * map and "danger" everywhere else.
 *
 * Every subject now resolves to a role token from `tokens-roles.css`, which
 * exists precisely so a chart never borrows a status or semantic token. Adding
 * a fallback to the legacy token here would reintroduce the borrow.
 */
export type ChartSubject =
  | "pace"
  | "heartRate"
  | "altitude"
  | "load"
  | "power"
  | "cadence";

/** The role token each subject resolves to. */
export const CHART_SUBJECT_TOKEN: Record<ChartSubject, string> = {
  pace: "var(--color-chart-pace)",
  heartRate: "var(--color-chart-heart-rate)",
  altitude: "var(--color-chart-altitude)",
  load: "var(--color-chart-load)",
  power: "var(--color-chart-power)",
  cadence: "var(--color-chart-cadence)",
};

/**
 * A sequential ramp for a magnitude on a map or split bar.
 *
 * `low` / `high` are the two ends. Both must stay clear of the status colours:
 * a ramp that starts at `--color-error` tells a colour-blind reader that the
 * slowest stretch of the route is an error.
 */
export interface RampEnds {
  readonly low: string;
  readonly high: string;
}

export const ROUTE_SPEED_RAMP: RampEnds = {
  low: "var(--color-chart-ramp-low)",
  high: "var(--color-chart-ramp-high)",
};

/** Heart-rate intensity keeps the warning ramp: hard effort is a real warning. */
export const HR_INTENSITY_RAMP: RampEnds = {
  low: "var(--color-primary)",
  high: "var(--color-warning)",
};

/** Interpolate a ramp in OKLab so the midpoint is not muddy. */
export function rampColor(ramp: RampEnds, ratio: number): string {
  const clamped = Math.min(1, Math.max(0, ratio));
  return `color-mix(in oklab, ${ramp.high} ${(clamped * 100).toFixed(0)}%, ${ramp.low})`;
}

/** A CSS gradient matching `rampColor`, for the legend swatch. */
export function rampGradient(ramp: RampEnds): string {
  return `linear-gradient(to right, ${ramp.low}, ${ramp.high})`;
}
