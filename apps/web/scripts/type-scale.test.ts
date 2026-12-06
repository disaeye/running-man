// @vitest-environment node

/**
 * Type-scale gate — enforces the readable floor from DESIGN.md.
 *
 * Three failures this prevents, all of which shipped:
 *
 * 1. **Arbitrary sizes.** 61 places wrote `text-[9px]`, `text-[10px]` or
 *    `text-[11px]` instead of using a token. The design system's scale existed
 *    the whole time; bypassing it meant a global change to `caption1` did not
 *    reach a third of the small text on screen.
 *
 * 2. **Chinese below the floor.** The scale bottoms out at `caption2` (11px),
 *    which is legible for Latin labels like `CTL / FITNESS` but not for Chinese.
 *    CJK glyphs carry far more strokes per em; a rendered comparison at
 *    9/10/11/12/13px puts the crossover at 12px, below which 恢复评估 becomes a
 *    grey smudge. 63 Chinese elements were below it.
 *
 * 3. **The guard drifting from the scale it guards.** `TOKEN_PX` mirrored the
 *    stylesheet by hand and fell six steps behind it, while the display-scale
 *    tokens (`--text-display-*`, `--text-metric-*`, `--text-conclusion`) were
 *    never listed at all — so nothing pushed the mobile screens to use them.
 *    The table is now checked against `app/styles/theme.css` in both
 *    directions, and SVG `fontSize` is scanned because a class-based rule
 *    cannot see text that a `viewBox` scales down.
 *
 * Why a scan-test rather than an ESLint rule: same reason as `hex-ban.test.ts`.
 * It is deterministic, runs in `npm run test`, and proves it catches what it
 * claims by asserting against synthetic sources.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import {
  CJK,
  CJK_FLOOR_PX,
  LATIN_FLOOR_PX,
  arbitrarySizes,
  cjkBelowFloor,
  stylesheetTextTokens,
  svgTextSizes,
  tokenPx,
} from "./type-scale-scanners";

const WEB_ROOT = process.cwd();
const SCAN_DIRS = ["app", "shared", "features"].map((d) => join(WEB_ROOT, d));
const STYLESHEET = join(WEB_ROOT, "app", "styles", "theme.css");

/**
 * The token scale in px, mirroring `--text-*` in `app/styles/theme.css`.
 * `clamp()` tokens record their floor — the smallest size they can render at.
 * `parity with the stylesheet` keeps this table honest.
 */
const TOKEN_PX: Record<string, number> = {
  "text-caption2": 11,
  "text-caption1": 13,
  "text-footnote": 13,
  "text-subheadline": 14,
  "text-callout": 14,
  "text-body": 15,
  "text-headline": 15,
  "text-title3": 17,
  "text-title2": 20,
  "text-title1": 22,
  "text-largeTitle": 26,
  "text-display-sm": 24,
  "text-display-md": 24,
  "text-display-lg": 30,
  "text-display-xl": 36,
  "text-conclusion": 28,
  "text-metric-lg": 26,
  "text-metric-xl": 40,
};

function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== "generated") walk(full);
      } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
        out.push(full);
      }
    }
  };
  for (const dir of SCAN_DIRS) walk(dir);
  return out;
}

const SOURCES = sourceFiles().map((file) => ({
  name: file.replace(WEB_ROOT + sep, ""),
  text: readFileSync(file, "utf8"),
}));

describe("type scale", () => {
  it("has no arbitrary px font sizes", () => {
    const offenders: string[] = [];
    for (const { name, text } of SOURCES) {
      for (const { value } of arbitrarySizes(text)) {
        offenders.push(`${name}  text-[${value}px]`);
      }
    }
    expect(
      offenders,
      "Use a design token (text-caption2, text-caption1, …) instead of an arbitrary size",
    ).toEqual([]);
  });

  it("has no arbitrary size below the Chinese floor", () => {
    // Even if the token rule above is relaxed later, nothing may render Chinese
    // under 12px. This asserts the floor itself, independent of how it is spelled.
    const offenders: string[] = [];
    for (const { name, text } of SOURCES) {
      for (const { value, index } of arbitrarySizes(text)) {
        if (value >= CJK_FLOOR_PX) continue;
        if (CJK.test(text.slice(index, index + 220))) offenders.push(`${name}  ${value}px`);
      }
    }
    expect(offenders, `Chinese must not render below ${CJK_FLOOR_PX}px`).toEqual([]);
  });

  it("does not set Chinese text at caption2", () => {
    const offenders: string[] = [];
    for (const { name, text } of SOURCES) {
      for (const content of cjkBelowFloor(text)) offenders.push(`${name}  “${content}”`);
    }
    expect(offenders, "caption2 is 11px — use caption1 for Chinese labels").toEqual([]);
  });

  it("keeps every token at or above the Chinese floor", () => {
    for (const [token, px] of Object.entries(TOKEN_PX)) {
      // caption2 is the documented exception: Latin-only micro-labels.
      if (token === "text-caption2") continue;
      expect(px, `${token} must not fall below the Chinese floor`).toBeGreaterThanOrEqual(
        CJK_FLOOR_PX,
      );
    }
  });

  it("matches the stylesheet in both directions", () => {
    const declared = stylesheetTextTokens(readFileSync(STYLESHEET, "utf8"));
    const missing = Object.keys(TOKEN_PX).filter((token) => !(token in declared));
    expect(missing, "every guarded token must exist in app/styles/theme.css").toEqual([]);

    const unlisted = Object.keys(declared).filter((token) => !(token in TOKEN_PX));
    expect(unlisted, "every --text-* size token must be guarded here").toEqual([]);

    const drifted = Object.entries(TOKEN_PX)
      .filter(([token, px]) => tokenPx(declared[token] ?? "") !== px)
      .map(([token, px]) => `${token}: table ${px}px, stylesheet ${declared[token]}`);
    expect(drifted, "TOKEN_PX drifted from the stylesheet").toEqual([]);
  });

  it("keeps SVG text at or above the reading floor", () => {
    const offenders: string[] = [];
    for (const { name, text } of SOURCES) {
      for (const size of svgTextSizes(text)) {
        const floor = CJK.test(size.content) ? CJK_FLOOR_PX : LATIN_FLOOR_PX;
        if (size.effective >= floor) continue;
        offenders.push(
          `${name}:${size.line}  “${size.content}” declared ${size.declared}px renders ${size.effective}px`,
        );
      }
    }
    expect(
      offenders,
      `SVG text must render at ≥${LATIN_FLOOR_PX}px (Latin) / ≥${CJK_FLOOR_PX}px (Chinese)`,
    ).toEqual([]);
  });
});

describe("type-scale scanner self-check", () => {
  it("catches an arbitrary size", () => {
    // Index is the offset of the `text-[9px]` match, not of the class attribute.
    expect(arbitrarySizes('<p className="text-[9px]">x</p>')).toEqual([{ value: 9, index: 14 }]);
  });

  it("catches Chinese at caption2", () => {
    expect(cjkBelowFloor('<p className="text-caption2">恢复评估</p>')).toEqual(["恢复评估"]);
  });

  it("allows Latin at caption2", () => {
    expect(cjkBelowFloor('<p className="text-caption2">CTL / FITNESS</p>')).toEqual([]);
  });

  it("allows Chinese at caption1", () => {
    expect(cjkBelowFloor('<p className="text-caption1">恢复评估</p>')).toEqual([]);
  });

  it("honours the allow marker", () => {
    // The marker sits in a comment directly above the element, which is how the
    // one legitimate use in the codebase is written.
    const allowed = [
      "line before",
      "  {/* type-scale-allow */}",
      '  <span className="text-[17px]">Running Man</span>',
    ].join("\n");
    expect(arbitrarySizes(allowed)).toEqual([]);

    const notAllowed = ["line before", '  <span className="text-[17px]">Running Man</span>'].join(
      "\n",
    );
    expect(arbitrarySizes(notAllowed)).toHaveLength(1);
  });

  it("catches SVG text a viewBox scales below the floor", () => {
    const medal = [
      '<svg viewBox="0 0 36 36" className="size-8 shrink-0">',
      '  <text x="18" y="21.5" fontSize="10">5K</text>',
      "</svg>",
    ].join("\n");
    expect(svgTextSizes(medal)).toEqual([
      { declared: 10, effective: 8.89, content: "5K", line: 2 },
    ]);
  });

  it("accepts SVG text that renders at the floor", () => {
    const kmMark = '<svg viewBox="0 0 390 280" className="h-full w-full"><text fontSize="11">1</text></svg>';
    expect(svgTextSizes(kmMark)[0]?.effective).toBe(11);
  });

  it("reads a dynamic viewBox as unscaled", () => {
    const dynamic = '<svg viewBox={`0 0 ${SVG_W} ${SVG_H}`} className="h-[280px] w-full"><text fontSize="11">N</text></svg>';
    expect(svgTextSizes(dynamic)[0]?.effective).toBe(11);
  });

  it("resolves rem, px and clamp floors", () => {
    expect(tokenPx("0.9375rem")).toBe(15);
    expect(tokenPx("12px")).toBe(12);
    expect(tokenPx("clamp(2.25rem, 4.5vw, 2.75rem)")).toBe(36);
    expect(tokenPx("1.2")).toBeNull();
  });
});
