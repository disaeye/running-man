import { describe, expect, it } from "vitest";
import {
  GAP_EPSILON_S,
  buildGapDomain,
  buildPaceDomain,
  equivalenceTakeaway,
  formatGapLabel,
  formatGapSentence,
  gapPercent,
  pacePercent,
} from "./pace-ruler";

describe("pace ruler domain", () => {
  it("snaps the shared pace axis outwards to whole half-minutes", () => {
    const domain = buildPaceDomain([222, 366])!;
    expect(domain.min).toBe(180);
    expect(domain.max).toBe(390);
    expect(domain.ticks[0]).toBe(180);
    expect(domain.ticks.at(-1)).toBe(390);
    expect(domain.ticks.every((tick) => tick % 30 === 0)).toBe(true);
    expect(pacePercent(domain, 180)).toBe(0);
    expect(pacePercent(domain, 390)).toBe(100);
    expect(pacePercent(domain, 222)).toBeCloseTo(20, 5);
  });

  it("keeps a single pace on the axis and rejects empty input", () => {
    expect(buildPaceDomain([])).toBeNull();
    expect(buildPaceDomain([Number.NaN, 0, -5])).toBeNull();
    const single = buildPaceDomain([266])!;
    expect(single.min).toBeLessThan(266);
    expect(single.max).toBeGreaterThan(266);
    const position = pacePercent(single, 266);
    expect(position).toBeGreaterThan(0);
    expect(position).toBeLessThan(100);
  });

  it("clamps paces outside the axis instead of overflowing the track", () => {
    const domain = buildPaceDomain([240, 300])!;
    expect(pacePercent(domain, 100)).toBe(0);
    expect(pacePercent(domain, 900)).toBe(100);
  });
});

describe("gap bar domain", () => {
  it("rounds the one-sided range up to a whole step and never collapses to zero", () => {
    expect(buildGapDomain([])).toBe(30);
    expect(buildGapDomain([12])).toBe(30);
    expect(buildGapDomain([-52, -57, -31])).toBe(60);
    expect(buildGapDomain([90, -31])).toBe(90);
  });

  it("maps a gap to a share of the one-sided range", () => {
    expect(gapPercent(30, 60)).toBe(50);
    expect(gapPercent(-57, 60)).toBe(95);
    expect(gapPercent(0, 60)).toBe(0);
    expect(gapPercent(120, 60)).toBe(100);
    expect(gapPercent(Number.NaN, 60)).toBe(0);
  });

  it("formats bar and sentence labels without inventing precision", () => {
    expect(formatGapLabel(52)).toBe("52s");
    expect(formatGapLabel(91)).toBe("1'31\"");
    expect(formatGapSentence(52)).toBe("52 秒");
    expect(formatGapSentence(91)).toBe("1 分 31 秒");
    expect(formatGapSentence(120)).toBe("2 分");
  });
});

describe("equivalence takeaway", () => {
  const row = (equivalentTimeS: number | null, deltaS: number | null) => ({ equivalentTimeS, deltaS });

  it("explains the empty state instead of showing an empty figure", () => {
    expect(equivalenceTakeaway([row(null, null)])).toContain("折算");
    expect(equivalenceTakeaway([row(1250, null)])).toContain("还没有可对比的 PB");
  });

  it("states the direction and the largest gap for a single PB", () => {
    // deltaS = pbTimeS - equivalentTimeS：负数表示 PB 快于折算。
    expect(equivalenceTakeaway([row(1250, -52), row(2591, null)])).toBe(
      "等效成绩是按当前跑力折算出的各距离成绩；有 PB 的 1 个距离快于折算 52 秒。",
    );
    expect(equivalenceTakeaway([row(1250, 52)])).toContain("慢于折算 52 秒");
  });

  it("uses 最多 when several distances share one direction", () => {
    expect(equivalenceTakeaway([row(1250, 52), row(2591, 57), row(5771, 31), row(11943, null)])).toBe(
      "等效成绩是按当前跑力折算出的各距离成绩；有 PB 的 3 个距离都慢于折算，最多慢 57 秒。",
    );
    expect(equivalenceTakeaway([row(1250, -52), row(2591, -57)])).toContain("都快于折算，最多快 57 秒");
  });

  it("counts both directions when PBs straddle the equivalent", () => {
    expect(equivalenceTakeaway([row(1250, -52), row(2591, 40)])).toBe(
      "等效成绩是按当前跑力折算出的各距离成绩；有 PB 的 2 个距离中，1 个快于、1 个慢于折算。",
    );
  });

  it("treats sub-half-second gaps as level", () => {
    expect(equivalenceTakeaway([row(1250, GAP_EPSILON_S / 2)])).toContain("都与折算持平");
    expect(equivalenceTakeaway([row(1250, 0)])).toContain("都与折算持平");
  });
});
