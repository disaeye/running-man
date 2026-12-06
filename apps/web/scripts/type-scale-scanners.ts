/**
 * Scanners behind `type-scale.test.ts`.
 *
 * Split out so the gate stays inside the repository's 250-line limit and so the
 * scanners can be asserted against synthetic sources on their own.
 */

/** Below this, Chinese is not reliably legible. */
export const CJK_FLOOR_PX = 12;

/** DESIGN.md allows 11px for Latin-only micro-labels; nothing may go below it. */
export const LATIN_FLOOR_PX = 11;

export const CJK = /[\u4e00-\u9fa5]/;

const ALLOW_MARKER = "type-scale-allow";

export interface SvgTextSize {
  /** `fontSize` as written in the markup. */
  readonly declared: number;
  /** What a browser paints: declared × (rendered width ÷ viewBox width). */
  readonly effective: number;
  readonly content: string;
  readonly line: number;
}

/**
 * Arbitrary `text-[13px]` values, ignoring the token-backed utilities.
 *
 * `type-scale-allow` suppresses a line. The one legitimate use is a wordmark
 * sized to its container rather than to the reading scale: "Running Man" in the
 * 240px sidebar truncates at `title3`, so it keeps an explicit 17px. A brand
 * mark is not prose and the scale does not govern it.
 */
export function arbitrarySizes(source: string): { value: number; index: number }[] {
  const found: { value: number; index: number }[] = [];
  const re = /\btext-\[(\d+(?:\.\d+)?)px\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    // Look at the matched line and the two before it: an exemption usually
    // sits in a comment directly above the element it excuses.
    const lineStart = source.lastIndexOf("\n", match.index) + 1;
    const contextStart = Math.max(0, source.lastIndexOf("\n", Math.max(0, lineStart - 2)));
    if (source.slice(contextStart, match.index).includes(ALLOW_MARKER)) continue;
    found.push({ value: Number(match[1]), index: match.index });
  }
  return found;
}

/**
 * Class strings that apply `text-caption2` and whose element also contains
 * Chinese. Deliberately textual rather than AST-based: the rule is about what a
 * reader sees, and a false positive is a nudge to use a larger token.
 */
export function cjkBelowFloor(source: string): string[] {
  const offences: string[] = [];
  const re = /className="([^"]*\btext-caption2\b[^"]*)"[^>]*>([^<]{0,40})/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    const [, , text] = match;
    if (text && CJK.test(text)) offences.push(text.trim().slice(0, 24));
  }
  return offences;
}

function renderedWidth(attrs: string): number | null {
  const classes = /className="([^"]+)"/.exec(attrs)?.[1] ?? "";
  const arbitrary = /\bw-\[([\d.]+)px\]/.exec(classes);
  if (arbitrary) return Number(arbitrary[1]);
  const sized = /\b(?:size|w)-(\d+(?:\.\d+)?)\b/.exec(classes);
  // Tailwind's spacing scale: one unit is 0.25rem.
  return sized ? Number(sized[1]) * 4 : null;
}

function viewBoxWidth(attrs: string): number | null {
  const raw = /viewBox="([^"]+)"/.exec(attrs)?.[1];
  if (!raw || raw.includes("${")) return null;
  const parts = raw.trim().split(/[\s,]+/);
  const width = Number(parts[2]);
  return Number.isFinite(width) && width > 0 ? width : null;
}

/**
 * Every `<text>` inside an `<svg>`, with the size a browser actually paints.
 *
 * The class-based rules above cannot see these: `fontSize` is an SVG attribute,
 * and an SVG scaled down by its `viewBox` renders text smaller than declared —
 * `DistanceMedalSvg` declares 10px inside a 36-unit viewBox drawn at 32px, so
 * the label lands at 8.9px.
 */
export function svgTextSizes(source: string): SvgTextSize[] {
  const found: SvgTextSize[] = [];
  const svg = /<svg\b([^>]*)>([\s\S]*?)<\/svg>/g;
  let block: RegExpExecArray | null;
  while ((block = svg.exec(source)) !== null) {
    const attrs = block[1] ?? "";
    const body = block[2] ?? "";
    const width = renderedWidth(attrs);
    const viewBox = viewBoxWidth(attrs);
    const scale = width != null && viewBox != null ? width / viewBox : 1;
    const text = /<text\b([^>]*)>([\s\S]*?)<\/text>/g;
    let element: RegExpExecArray | null;
    while ((element = text.exec(body)) !== null) {
      const size = /fontSize=(?:"([\d.]+)"|\{([\d.]+)\})/.exec(element[1] ?? "");
      if (!size) continue;
      const declared = Number(size[1] ?? size[2]);
      const content = (element[2] ?? "").replace(/<[^>]*>/g, "").trim().slice(0, 24);
      const offset = block.index + (block[0] ?? "").indexOf(element[0]);
      found.push({
        declared,
        effective: Number((declared * scale).toFixed(2)),
        content,
        line: source.slice(0, offset).split("\n").length,
      });
    }
  }
  return found;
}

/** `--text-*` size declarations in a stylesheet, minus line-height/letter-spacing. */
export function stylesheetTextTokens(css: string): Record<string, string> {
  const found: Record<string, string> = {};
  const re = /^\s*--(text-[A-Za-z0-9-]+)\s*:\s*([^;]+);/gm;
  let match: RegExpExecArray | null;
  while ((match = re.exec(css)) !== null) {
    const name = match[1];
    const value = match[2];
    if (!name || !value) continue;
    if (name.endsWith("-line-height") || name.endsWith("-letter-spacing")) continue;
    found[name] = value.trim();
  }
  return found;
}

/** The smallest px a token can render at: `rem`, `px`, or a `clamp()` floor. */
export function tokenPx(value: string): number | null {
  const text = value.trim();
  const clamp = /^clamp\(([^,]+),/.exec(text);
  if (clamp?.[1]) return tokenPx(clamp[1]);
  const rem = /^([\d.]+)rem$/.exec(text);
  if (rem) return Number(rem[1]) * 16;
  const px = /^([\d.]+)px$/.exec(text);
  return px ? Number(px[1]) : null;
}
