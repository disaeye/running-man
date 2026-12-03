import { formatPaceFromSeconds } from "@shared/lib/format";

export interface DeltaBadgeItem {
  readonly key?: "distance" | "duration" | "pace";
  readonly label: string;
  readonly tone: "success" | "warn" | "neutral";
}

function formatPaceDelta(seconds: number): string {
  const abs = Math.round(Math.abs(seconds));
  const min = Math.floor(abs / 60);
  const sec = abs % 60;
  return `${min}:${String(sec).padStart(2, "0")}`;
}

export function buildPlanActualDeltas(params: {
  readonly plannedDistanceM: number | null;
  readonly actualDistanceM: number | null;
  readonly plannedDurationMin: number | null;
  readonly actualDurationS: number | null;
  readonly paceMinS: number | null;
  readonly paceMaxS: number | null;
}): DeltaBadgeItem[] {
  const badges: DeltaBadgeItem[] = [];
  const {
    plannedDistanceM,
    actualDistanceM,
    plannedDurationMin,
    actualDurationS,
    paceMinS,
    paceMaxS,
  } = params;

  if (plannedDistanceM != null && plannedDistanceM > 0 && actualDistanceM != null) {
    const diffKm = (actualDistanceM - plannedDistanceM) / 1000;
    if (Math.abs(diffKm) < 0.15) {
      badges.push({ key: "distance", label: "距离达标 ✓", tone: "success" });
    } else {
      const sign = diffKm > 0 ? "+" : "";
      badges.push({
        key: "distance",
        label: `距离 ${sign}${diffKm.toFixed(1)} km`,
        tone: diffKm >= -0.3 ? "neutral" : "warn",
      });
    }
  }

  if (plannedDurationMin != null && plannedDurationMin > 0 && actualDurationS != null) {
    const diffMin = Math.round(actualDurationS / 60 - plannedDurationMin);
    if (Math.abs(diffMin) <= 2) {
      badges.push({ key: "duration", label: "时长达标 ✓", tone: "success" });
    } else {
      const sign = diffMin > 0 ? "+" : "";
      badges.push({
        key: "duration",
        label: `时长 ${sign}${diffMin} min`,
        tone: diffMin >= -5 ? "neutral" : "warn",
      });
    }
  }

  if (
    paceMinS != null &&
    paceMaxS != null &&
    actualDistanceM != null &&
    actualDistanceM > 0 &&
    actualDurationS != null &&
    actualDurationS > 0
  ) {
    const actualPace = actualDurationS / (actualDistanceM / 1000);
    const low = Math.min(paceMinS, paceMaxS);
    const high = Math.max(paceMinS, paceMaxS);
    if (actualPace < low - 3) {
      badges.push({
        key: "pace",
        label: `配速快于目标 ${formatPaceDelta(low - actualPace)}/km (${formatPaceFromSeconds(Math.round(actualPace))})`,
        tone: "warn",
      });
    } else if (actualPace > high + 3) {
      badges.push({
        key: "pace",
        label: `配速慢于目标 ${formatPaceDelta(actualPace - high)}/km`,
        tone: "warn",
      });
    } else {
      badges.push({ key: "pace", label: "配速在目标区间 ✓", tone: "success" });
    }
  }

  return badges;
}
