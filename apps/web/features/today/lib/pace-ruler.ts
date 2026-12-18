/**
 * 配速标尺与等效差距条的纯计算。
 *
 * - **标尺**（五区配速）：把秒/公里映射到一条共用的「快 → 慢」轴上，轴的两端向外取整到 30 秒刻度，
 *   刻度因此落在整半分钟上，位置可以读数。
 * - **差距条**（等效 vs PB）：以等效成绩为中线，PB 更快向左、更慢向右。单侧量程向上取整到 30 秒，
 *   避免只有一个很小的差距时被放大成满格。
 * - **结论句**：用一句话说清「等效成绩」是什么、与 PB 差多少；只陈述数据，不发明任何基准。
 */

export const PACE_STEP_S = 30;

/** 小于半秒的差距按持平处理，与差距条按整秒取整的口径一致。 */
export const GAP_EPSILON_S = 0.5;

export interface PaceDomain {
  readonly min: number;
  readonly max: number;
  /** 落在 [min, max] 内的整步刻度（秒/公里）。 */
  readonly ticks: readonly number[];
}

export function buildPaceDomain(
  paces: readonly number[],
  step: number = PACE_STEP_S,
): PaceDomain | null {
  const valid = paces.filter((pace) => Number.isFinite(pace) && pace > 0);
  if (valid.length === 0) return null;
  const min = Math.floor((Math.min(...valid) - step / 2) / step) * step;
  const max = Math.ceil((Math.max(...valid) + step / 2) / step) * step;
  const ticks: number[] = [];
  for (let tick = min; tick <= max; tick += step) ticks.push(tick);
  return { min, max, ticks };
}

/** 一个配速在标尺上的位置（0–100%），越慢越靠右。 */
export function pacePercent(domain: PaceDomain, pace: number): number {
  const span = domain.max - domain.min;
  if (span <= 0) return 50;
  return Math.max(0, Math.min(100, ((pace - domain.min) / span) * 100));
}

/** 差距条的单侧量程（秒）。 */
export function buildGapDomain(
  deltas: readonly number[],
  step: number = PACE_STEP_S,
): number {
  const largest = deltas.reduce(
    (max, delta) => (Number.isFinite(delta) ? Math.max(max, Math.abs(delta)) : max),
    0,
  );
  return Math.max(step, Math.ceil(largest / step) * step);
}

/** 一个差距占单侧量程的百分比（0–100）。 */
export function gapPercent(delta: number, domain: number): number {
  if (domain <= 0 || !Number.isFinite(delta)) return 0;
  return Math.max(0, Math.min(100, (Math.abs(delta) / domain) * 100));
}

/** 差距条上的紧凑标签：`52s`、`1'31"`。 */
export function formatGapLabel(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total}s`;
  return `${Math.floor(total / 60)}'${String(total % 60).padStart(2, "0")}"`;
}

/** 结论句里的时长：`52 秒`、`1 分 31 秒`。 */
export function formatGapSentence(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} 秒`;
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${minutes} 分` : `${minutes} 分 ${rest} 秒`;
}

export interface EquivalenceGap {
  readonly equivalentTimeS: number | null;
  /** pbTimeS - equivalentTimeS：负数表示 PB 快于等效。 */
  readonly deltaS: number | null;
}

export function equivalenceTakeaway(rows: readonly EquivalenceGap[]): string {
  if (!rows.some((row) => row.equivalentTimeS != null)) {
    return "记录一次比赛成绩或阈值配速后，这里会折算出四个距离的等效成绩。";
  }
  const base = "等效成绩是按当前跑力折算出的各距离成绩";
  const gaps = rows
    .map((row) => row.deltaS)
    .filter((delta): delta is number => delta != null && Number.isFinite(delta));
  if (gaps.length === 0) return `${base}；还没有可对比的 PB。`;
  const subject = `有 PB 的 ${gaps.length} 个距离`;
  const faster = gaps.filter((delta) => delta < -GAP_EPSILON_S);
  const slower = gaps.filter((delta) => delta > GAP_EPSILON_S);
  if (faster.length === 0 && slower.length === 0) return `${base}；${subject}都与折算持平。`;

  const verdict = (verb: "快" | "慢", seconds: number): string =>
    gaps.length > 1
      ? `${verb}于折算，最多${verb} ${formatGapSentence(seconds)}`
      : `${verb}于折算 ${formatGapSentence(seconds)}`;
  if (slower.length === 0) {
    return `${base}；${subject}${gaps.length > 1 ? "都" : ""}${verdict("快", Math.max(...faster.map(Math.abs)))}。`;
  }
  if (faster.length === 0) {
    return `${base}；${subject}${gaps.length > 1 ? "都" : ""}${verdict("慢", Math.max(...slower))}。`;
  }
  return `${base}；${subject}中，${faster.length} 个快于、${slower.length} 个慢于折算。`;
}
