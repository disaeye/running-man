export interface SkylineSegmentInput {
  readonly type?: string;
  readonly role?: string | null;
  readonly duration_min?: number;
  readonly duration_s?: number | null;
  readonly repetitions?: number | null;
  readonly recovery_min?: number | null;
  readonly recovery_duration_s?: number | null;
  readonly domain?: string | null;
  readonly target_domain?: string | null;
  readonly pace_min_s_km?: number | null;
  readonly pace_max_s_km?: number | null;
  readonly pace_s_km?: number | null;
}

export interface StructuredStepBar {
  readonly key: string;
  readonly label: string;
  readonly widthPct: number;
  readonly heightPct: number;
  readonly zoneClass: string;
}

const ZONE_BAR: Record<1 | 2 | 3 | 4 | 5, { cls: string; h: number }> = {
  1: { cls: "bg-z1", h: 30 },
  2: { cls: "bg-z2", h: 48 },
  3: { cls: "bg-z3", h: 66 },
  4: { cls: "bg-z4", h: 82 },
  5: { cls: "bg-z5", h: 100 },
};

function stepZone(seg: SkylineSegmentInput): 1 | 2 | 3 | 4 | 5 {
  const domain = seg.target_domain ?? seg.domain ?? "";
  if (domain === "above_wmax" || domain === "mt2_wmax") return 5;
  if (domain === "mt1_mt2") return 4;
  if (domain === "below_mt1") return 2;
  const kind = `${seg.role ?? ""} ${seg.type ?? ""}`.toLowerCase();
  if (kind.includes("warmup") || kind.includes("cooldown") || kind.includes("recovery")) return 1;
  if (kind.includes("interval") || kind.includes("vo2")) return 5;
  if (kind.includes("threshold") || kind.includes("tempo")) return 4;
  if (kind.includes("steady")) return 3;
  return 2;
}

/**
 * 仅当课表具备多段结构或间歇组数（>1 个块）时生成阶梯结构条；
 * 普通连续慢跑返回空数组，不在首页绘制单一实心长色块。
 */
export function buildStructuredSteps(segments: readonly SkylineSegmentInput[]): StructuredStepBar[] {
  const raw: { key: string; label: string; sec: number; zone: 1 | 2 | 3 | 4 | 5 }[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    const sec = Math.max(30, Math.round(seg.duration_s ?? (seg.duration_min ?? 10) * 60));
    const reps = Math.max(1, Math.min(20, Math.round(seg.repetitions ?? 1)));
    const recS = Math.round(
      seg.recovery_duration_s ?? (seg.recovery_min != null ? seg.recovery_min * 60 : 0),
    );
    const zone = stepZone(seg);
    for (let rep = 0; rep < reps; rep += 1) {
      raw.push({ key: `${i}-${rep}`, label: seg.role ?? seg.type ?? `Z${zone}`, sec, zone });
      if (recS > 0 && rep < reps - 1) {
        raw.push({ key: `${i}-${rep}-r`, label: "恢复", sec: recS, zone: 1 });
      }
    }
  }
  if (raw.length <= 1) return [];
  const total = Math.max(1, raw.reduce((s, r) => s + r.sec, 0));
  return raw.map((item) => ({
    key: item.key,
    label: item.label,
    widthPct: Math.max(2, (item.sec / total) * 100),
    heightPct: ZONE_BAR[item.zone].h,
    zoneClass: ZONE_BAR[item.zone].cls,
  }));
}

export function formatIntervalSummary(steps: readonly StructuredStepBar[]): string {
  return `${steps.length} 段结构`;
}
