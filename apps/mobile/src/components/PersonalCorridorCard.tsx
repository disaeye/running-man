import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { fetchWithCache } from "../services/api-client";
import { formatSleepHours } from "../core/format";

interface PersonalRangeFigure {
  readonly key: string;
  readonly label: string;
  readonly unit: string;
  readonly value?: number | null;
  readonly minimum?: number | null;
  readonly median?: number | null;
  readonly maximum?: number | null;
  readonly observations?: number;
  readonly percent?: number | null;
  readonly insufficient: boolean;
}

interface PersonalRangeResponse {
  readonly window_days: number;
  readonly figures: readonly PersonalRangeFigure[];
}

const UNIT_ZH: Record<string, string> = {
  ms: "毫秒",
  bpm: "次/分",
  h: "小时",
  hr: "小时",
  kg: "公斤",
  km: "公里",
  points: "",
  spm: "步/分",
};
const LABEL_ZH: Record<string, string> = {
  ctl: "体能",
  atl: "疲劳",
  tsb: "状态",
  hrv: "心率变异",
  rhr: "静息心率",
  resting_hr: "静息心率",
  sleep: "睡眠时长",
  sleep_secs: "睡眠时长",
  weight: "体重",
  cadence: "平均步频",
};

function isSleepKey(key: string): boolean {
  const k = key.toLowerCase();
  return k === "sleep_secs" || k === "sleep";
}

function localizeLabel(key: string, raw: string): string {
  return LABEL_ZH[key.toLowerCase()] ?? (raw.replace(/\s*(CTL|ATL|TSB|HRV|RHR)\s*/gi, "").trim() || raw);
}

function fmtVal(v: number | null | undefined, key?: string): string {
  if (v == null || !Number.isFinite(v)) return "--";
  if (key && isSleepKey(key)) return formatSleepHours(v);
  return `${Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10}`;
}

function fmtUnit(unit: string): string {
  return UNIT_ZH[unit.trim().toLowerCase()] ?? unit;
}

function fmtMedianDelta(diff: number, key: string, unitZh: string): string {
  if (isSleepKey(key)) {
    const mins = Math.round(diff * 60);
    if (mins === 0) return "与中位持平";
    if (Math.abs(mins) < 60) return `较中位 ${mins > 0 ? `+${mins}` : mins} 分钟`;
    const hrs = Math.round(diff * 10) / 10;
    return `较中位 ${hrs > 0 ? `+${hrs}` : hrs} 小时`;
  }
  const rounded = Math.round(diff * 10) / 10;
  if (rounded === 0) return "与中位持平";
  const sign = rounded > 0 ? `+${rounded}` : `${rounded}`;
  return unitZh ? `较中位 ${sign} ${unitZh}` : `较中位 ${sign}`;
}

export function PersonalCorridorCard({
  todayIso,
  readinessScore,
}: {
  readonly todayIso: string;
  readonly readinessScore?: number | null;
}) {
  const { colors } = useTheme();
  const { revision } = useAppData();
  const [range, setRange] = useState<PersonalRangeResponse | null>(null);

  useEffect(() => {
    void fetchWithCache<PersonalRangeResponse>(`personal_range_90_${todayIso}`, "/insights/personal-range?window_days=90", {
      onUpdate: (fresh) => setRange(fresh ?? null),
    })
      .then((r) => setRange(r.data ?? null))
      .catch(() => null);
  }, [todayIso, revision]);

  const allFigures = range?.figures ?? [];
  const physioOnly = allFigures.filter((f) => ["hrv", "resting_hr", "rhr", "sleep", "sleep_secs", "weight"].includes(f.key.toLowerCase()));
  const validFigures = physioOnly.filter((f) => !f.insufficient && f.value != null).slice(0, 4);

  if (validFigures.length === 0) {
    const partial = physioOnly.filter((f) => (f.observations ?? 0) > 0 && f.value != null).slice(0, 3);
    if (partial.length === 0) return null;
    const maxObs = Math.min(5, Math.max(...partial.map((f) => f.observations ?? 0)));
    return (
      <View style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.header}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>个人基线建立中</Text>
          <Text style={[styles.meta, { color: colors.textMuted }]}>{maxObs} / 5 天</Text>
        </View>
        <View style={[styles.progTrack, { backgroundColor: colors.surfaceAlt }]}>
          <View style={[styles.progFill, { width: `${Math.round((maxObs / 5) * 100)}%`, backgroundColor: colors.accent }]} />
        </View>
        <View style={styles.partialRow}>
          {partial.map((f) => {
            const u = fmtUnit(f.unit);
            return (
              <View key={f.key} style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.rowVal, { color: colors.textPrimary, textAlign: "left" }]} numberOfLines={1}>
                  {fmtVal(f.value, f.key)}
                  {u && !isSleepKey(f.key) ? <Text style={[styles.rowUnit, { color: colors.textMuted }]}> {u}</Text> : null}
                </Text>
                <Text style={[styles.subText, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>
                  {localizeLabel(f.key, f.label)}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.header}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>固定 90 天生理基线</Text>
        {readinessScore != null ? (
          <Text style={[styles.meta, { color: colors.textMuted }]}>今日就绪度 {readinessScore} 分</Text>
        ) : null}
      </View>

      <View>
        {validFigures.map((fig, idx) => {
          const pct = Math.max(4, Math.min(96, Math.round(fig.percent ?? 50)));
          const keyLow = fig.key.toLowerCase();
          const isWarn =
            keyLow === "hrv" || keyLow === "sleep" || keyLow === "sleep_secs"
              ? pct <= 15
              : keyLow === "resting_hr" || keyLow === "rhr"
                ? pct >= 85
                : pct <= 15 || pct >= 85;
          const dotColor = isWarn ? colors.warning : colors.success;
          const u = fmtUnit(fig.unit);
          const rangeUnit = isSleepKey(fig.key) ? " 小时" : u ? ` ${u}` : "";
          const diffFromMed =
            fig.value != null && fig.median != null ? fig.value - fig.median : null;
          return (
            <View
              key={fig.key}
              style={[
                styles.rowWrap,
                {
                  borderBottomColor: colors.border,
                  borderBottomWidth: idx === validFigures.length - 1 ? 0 : StyleSheet.hairlineWidth,
                },
              ]}
            >
              <View style={styles.rowMain}>
                <Text style={[styles.rowLabel, { color: colors.textSecondary }]} numberOfLines={1}>
                  {localizeLabel(fig.key, fig.label)}
                </Text>
                <View style={[styles.track, { backgroundColor: colors.surfaceAlt }]}>
                  <View style={[styles.band, { backgroundColor: colors.borderStrong }]} />
                  <View style={[styles.midTick, { backgroundColor: colors.textMuted }]} />
                  <View style={[styles.dot, { left: `${pct}%`, backgroundColor: dotColor, borderColor: colors.bg }]} />
                </View>
                <Text style={[styles.rowVal, { color: colors.textPrimary }]} numberOfLines={1}>
                  {fmtVal(fig.value, fig.key)}
                  {u && !isSleepKey(fig.key) ? <Text style={[styles.rowUnit, { color: colors.textMuted }]}> {u}</Text> : null}
                </Text>
              </View>
              <View style={styles.rowSub}>
                <Text style={[styles.subText, { color: colors.textMuted }]} numberOfLines={1}>
                  常规 {fmtVal(fig.minimum)}–{fmtVal(fig.maximum)}{rangeUnit} · 中位 {fmtVal(fig.median)}
                </Text>
                {diffFromMed != null ? (
                  <Text style={[styles.subText, { color: colors.textMuted }]} numberOfLines={1}>
                    {fmtMedianDelta(diffFromMed, fig.key, u)}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { borderRadius: 16, borderWidth: 1, padding: 16 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 4 },
  sectionTitle: { fontSize: 17, fontWeight: "600" },
  meta: { fontSize: 11, fontVariant: ["tabular-nums"] },
  progTrack: { height: 5, borderRadius: 3, overflow: "hidden", marginVertical: 8 },
  progFill: { height: "100%", borderRadius: 3 },
  partialRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  rowWrap: { paddingVertical: 12 },
  rowMain: { flexDirection: "row", alignItems: "center", gap: 10 },
  rowLabel: { width: 62, fontSize: 13, fontWeight: "500" },
  track: { flex: 1, height: 6, borderRadius: 3, position: "relative" },
  band: { position: "absolute", left: "20%", right: "20%", top: 0, bottom: 0, borderRadius: 3 },
  midTick: { position: "absolute", left: "50%", top: -2, bottom: -2, width: 1.5, marginLeft: -0.75 },
  dot: { position: "absolute", top: -2, width: 10, height: 10, borderRadius: 5, marginLeft: -5, borderWidth: 1.5 },
  rowVal: { width: 86, textAlign: "right", fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"], includeFontPadding: false },
  rowUnit: { fontSize: 11, fontWeight: "400" },
  rowSub: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 4, gap: 8 },
  subText: { fontSize: 11, fontVariant: ["tabular-nums"] },
});
