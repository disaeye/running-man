/**
 * Runtime chart token reader — reads CSS variables from :root/.dark
 * so ECharts colors respond to theme changes (light/dark).
 *
 * Usage: call inside useEffect/useECharts callback, not at module level.
 *
 * v7 additions:
 * - OKABE_ITO: colorblind-safe categorical palette (8 colors) for non-semantic series.
 * - PMC semantic colors (ctl/atl/tsb) remain convention blue/violet/gold via CSS vars.
 * - chart-accent: Winter Sky Indigo accent (#5a6f9a) via CSS var.
 */

/**
 * Okabe-Ito colorblind-safe categorical palette (8 colors).
 * Source: https://jfly.uni-graz.at/wp-content/uploads/2020/09/ColorblindFriendlyPoints.pdf
 * Use for non-semantic series (e.g., multi-stream charts, category comparisons).
 * PMC series use semantic colors (ctl/atl/tsb) from CSS vars, NOT this palette.
 */
export const OKABE_ITO: readonly string[] = [
  "#E69F00", // orange
  "#56B4E9", // sky blue
  "#009E73", // bluish green
  "#F0E442", // yellow
  "#0072B2", // blue
  "#D55E00", // vermillion
  "#CC79A7", // reddish purple
  "#000000", // black
];

export interface ChartColors {
  /** Data series, assigned in order. A chart must not borrow a status token. */
  series1: string;
  series2: string;
  series3: string;
  series4: string;
  series5: string;
  series6: string;
  /** One fixed colour per single-metric subject. */
  chartPace: string;
  chartHeartRate: string;
  chartAltitude: string;
  chartLoad: string;
  chartPower: string;
  chartCadence: string;
  ctl: string;
  atl: string;
  tsb: string;
  move: string;
  exercise: string;
  stand: string;
  hrRest: string;
  sleep: string;
  weight: string;
  success: string;
  warning: string;
  error: string;
  accent: string;
  zone1: string;
  zone2: string;
  zone3: string;
  zone4: string;
  zone5: string;
  sportRun: string;
  sportVirtualRun: string;
  sportTrailRun: string;
  sportRide: string;
  sportVirtualRide: string;
  sportBike: string;
  sportSwim: string;
  sportWalk: string;
  sportHike: string;
  sportAlpineSki: string;
  sportWorkout: string;
  sportWeightTraining: string;
  dataEmphasis: string;
  loadHeatmap: string;
  calendarToday: string;
  activePhase: string;
  surfaceRaised: string;
  surfaceCard: string;
  surfaceBase: string;
  surfaceOverlay: string;
  borderSubtle: string;
  borderDefault: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
}


const linearToByte = (ch: number) => {
  const clamped = Math.max(0, Math.min(1, ch));
  const srgb = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(srgb * 255);
};

function formatRgbCss(r: number, g: number, b: number, alphaStr?: string, alphaPct?: string): string {
  if (alphaStr) {
    const raw = Number(alphaStr);
    const alpha = alphaPct === "%" ? raw / 100 : raw;
    if (Number.isFinite(alpha) && alpha < 0.999) {
      return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
    }
  }
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/** Expand CSS Color 4 oklch(...) (and optional / alpha) to #rrggbb or rgba(). */
function oklchToHex(value: string): string | null {
  const m = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+)(%?))?\s*\)$/i.exec(value);
  if (!m) return null;
  let l = Number(m[1]);
  if (m[2] === "%") l /= 100;
  const c = Number(m[3]);
  const h = (Number(m[4]) * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.2914855480 * b;
  const lc = l_ ** 3;
  const mc = m_ ** 3;
  const sc = s_ ** 3;
  return formatRgbCss(
    linearToByte(+4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc),
    linearToByte(-1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc),
    linearToByte(-0.0041960863 * lc - 0.7034186147 * mc + 1.7076147010 * sc),
    m[5],
    m[6],
  );
}

/** Expand LightningCSS-compiled CSS Color 4 D50 lab(...) to #rrggbb or rgba(). */
function labToHex(value: string): string | null {
  const m = /^lab\(\s*([\d.]+)(%?)\s+([+-]?[\d.]+)\s+([+-]?[\d.]+)(?:\s*\/\s*([\d.]+)(%?))?\s*\)$/i.exec(value);
  if (!m) return null;
  const L = Number(m[1]);
  const a = Number(m[3]);
  const b = Number(m[4]);
  const fy = (L + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;
  const d = 6 / 29;
  const inv = (t: number) => (t > d ? t ** 3 : 3 * d * d * (t - 4 / 29));
  const X = (0.3457 / 0.3585) * inv(fx);
  const Y = inv(fy);
  const Z = ((1 - 0.3457 - 0.3585) / 0.3585) * inv(fz);
  return formatRgbCss(
    linearToByte(+3.1341359569958707 * X - 1.6173863321612538 * Y - 0.4906619460083532 * Z),
    linearToByte(-0.978795502912089 * X + 1.916254567259524 * Y + 0.0334427744036112 * Z),
    linearToByte(+0.0719553798841167 * X - 0.2289768264158322 * Y + 1.405386058324125 * Z),
    m[5],
    m[6],
  );
}

export function normalizeCssColor(value: string): string {
  const v = value.trim();
  if (!v) return "";
  const m8 = /^#([0-9a-fA-F]{8})$/.exec(v);
  const hex8 = m8?.[1];
  if (hex8) return `#${hex8.slice(0, 6)}`;
  const m6 = /^#([0-9a-fA-F]{6})$/.exec(v);
  const hex6 = m6?.[1];
  if (hex6) return `#${hex6}`;
  const m3 = /^#([0-9a-fA-F]{3})$/.exec(v);
  const short = m3?.[1] ?? "";
  if (short.length === 3) {
    const r = short[0] ?? "0";
    const g = short[1] ?? "0";
    const b = short[2] ?? "0";
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(v);
  if (rgb) {
    const toHex = (n: string | undefined) =>
      Math.max(0, Math.min(255, Number(n ?? 0))).toString(16).padStart(2, "0");
    return `#${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`;
  }
  const oklchHex = oklchToHex(v);
  if (oklchHex) return oklchHex;
  const labHex = labToHex(v);
  if (labHex) return labHex;
  return v;
}

/**
 * Convert #rrggbb color with an 8-bit hex alpha byte (e.g. "42") to CSS rgba(...)
 * so ECharts Canvas gradients always preserve real translucency instead of falling back to opaque fill.
 */
export function withAlpha(color: string, alphaHex: string): string {
  const base = normalizeCssColor(color);
  if (!base) return "transparent";
  const match = /^#([0-9a-fA-F]{6})$/.exec(base);
  if (!match?.[1]) return base;
  const r = Number.parseInt(match[1].slice(0, 2), 16);
  const g = Number.parseInt(match[1].slice(2, 4), 16);
  const b = Number.parseInt(match[1].slice(4, 6), 16);
  const cleanHex = alphaHex.replace(/^#/, "").slice(0, 2).padStart(2, "0");
  const alpha = Math.max(0, Math.min(1, Number.parseInt(cleanHex, 16) / 255));
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

function readVar(name: string): string {
  if (typeof window === "undefined") return "";
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return normalizeCssColor(value);
}

/** Read all chart-relevant CSS variables. Call inside useEffect. */
export function getChartColors(): ChartColors {
  return {
    series1: readVar("--color-series-1"),
    series2: readVar("--color-series-2"),
    series3: readVar("--color-series-3"),
    series4: readVar("--color-series-4"),
    series5: readVar("--color-series-5"),
    series6: readVar("--color-series-6"),
    chartPace: readVar("--color-chart-pace"),
    chartHeartRate: readVar("--color-chart-heart-rate"),
    chartAltitude: readVar("--color-chart-altitude"),
    chartLoad: readVar("--color-chart-load"),
    chartPower: readVar("--color-chart-power"),
    chartCadence: readVar("--color-chart-cadence"),
    ctl: readVar("--color-ctl"),
    atl: readVar("--color-atl"),
    tsb: readVar("--color-tsb"),
    move: readVar("--color-move"),
    exercise: readVar("--color-exercise"),
    stand: readVar("--color-stand"),
    hrRest: readVar("--color-hr-rest"),
    sleep: readVar("--color-sleep"),
    weight: readVar("--color-weight"),
    success: readVar("--color-success"),
    warning: readVar("--color-warning"),
    error: readVar("--color-error"),
    accent: readVar("--color-chart-accent"),
    zone1: readVar("--color-zone-1"),
    zone2: readVar("--color-zone-2"),
    zone3: readVar("--color-zone-3"),
    zone4: readVar("--color-zone-4"),
    zone5: readVar("--color-zone-5"),
    sportRun: readVar("--color-sport-run"),
    sportVirtualRun: readVar("--color-sport-virtualrun"),
    sportTrailRun: readVar("--color-sport-trailrun"),
    sportRide: readVar("--color-sport-ride"),
    sportVirtualRide: readVar("--color-sport-virtualride"),
    sportBike: readVar("--color-sport-bike"),
    sportSwim: readVar("--color-sport-swim"),
    sportWalk: readVar("--color-sport-walk"),
    sportHike: readVar("--color-sport-hike"),
    sportAlpineSki: readVar("--color-sport-alpineski"),
    sportWorkout: readVar("--color-sport-workout"),
    sportWeightTraining: readVar("--color-sport-weighttraining"),
    dataEmphasis: readVar("--color-data-emphasis"),
    loadHeatmap: readVar("--color-load-heatmap"),
    calendarToday: readVar("--color-calendar-today"),
    activePhase: readVar("--color-active-phase"),
    surfaceRaised: readVar("--color-surface-raised"),
    surfaceCard: readVar("--color-surface-card"),
    surfaceBase: readVar("--color-surface-base"),
    surfaceOverlay: readVar("--color-surface-overlay"),
    borderSubtle: readVar("--color-border-subtle"),
    borderDefault: readVar("--color-border-default"),
    textPrimary: readVar("--color-text-primary"),
    textSecondary: readVar("--color-text-secondary"),
    textMuted: readVar("--color-text-muted"),
  };
}
