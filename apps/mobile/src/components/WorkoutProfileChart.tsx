import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Line, Rect, Text as SvgText } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";
import { buildWorkoutProfile, type SegmentKind, type ProfileSegment } from "../core/workout-profile";
import type { CalendarEvent } from "../core/types";

function barOpacity(kind: SegmentKind, isSelected: boolean, isFocal: boolean): number {
  if (kind === "recovery") return isSelected ? 0.7 : 0.42;
  if (isSelected) return 1;
  if (isFocal) return 0.95;
  return 0.85;
}

export function WorkoutProfileChart({ workout }: { readonly workout: CalendarEvent }) {
  const { colors } = useTheme();
  const segments = buildWorkoutProfile(workout);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [w, setW] = useState(320);

  if (segments.length === 0) return null;

  const totalMin = segments[segments.length - 1]?.endMin || 1;
  const padX = 2;
  const plotW = Math.max(40, w - padX * 2);
  const baseY = 66;
  const maxBarH = 50;
  const focalIdx = segments.findIndex((s) => s.kind === "work");
  const activeIdx = selectedIdx ?? (focalIdx >= 0 ? focalIdx : 0);
  const active: ProfileSegment | undefined = segments[activeIdx];

  const colorFor = (kind: SegmentKind, isSelected: boolean, isFocal: boolean): string => {
    if (kind === "work") return colors.accent;
    if (isSelected) return colors.textSecondary;
    if (isFocal) return colors.accent;
    if (kind === "recovery") return colors.textMuted;
    return colors.borderStrong;
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.headerRow}>
        <Text style={[styles.eyebrow, { color: colors.textMuted }]}>
          课表强度结构 · 共 {Math.round(totalMin)} 分钟
        </Text>
        <View style={styles.legend}>
          <LegendDot color={colors.accent} label="主课" textColor={colors.textMuted} />
          <LegendDot color={colors.textMuted} label="其他/恢复" textColor={colors.textMuted} />
        </View>
      </View>

      <View onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}>
        <Svg width={w} height={88}>
          <Line x1={0} x2={w} y1={baseY + 2} y2={baseY + 2} stroke={colors.borderStrong} strokeWidth={1} />
          {segments.map((s, idx) => {
            const x = padX + (s.startMin / totalMin) * plotW;
            const rawW = (s.durationMin / totalMin) * plotW;
            const segW = Math.max(2, rawW - (rawW > 5 ? 2 : 0.5));
            const h = Math.max(6, Math.round(s.intensity * maxBarH));
            const isFocal = s.kind === "work";
            const isSel = idx === activeIdx;
            return (
              <Rect
                key={s.id}
                x={x}
                y={baseY - h}
                width={segW}
                height={h}
                rx={3}
                fill={colorFor(s.kind, isSel, isFocal)}
                opacity={barOpacity(s.kind, isSel, isFocal)}
              />
            );
          })}
          {[0, 0.25, 0.5, 0.75, 1].map((t, i) => {
            let anchor: "start" | "middle" | "end" = "middle";
            if (i === 0) anchor = "start";
            if (i === 4) anchor = "end";
            const x = padX + t * plotW;
            return (
              <SvgText key={t} x={x} y={86} fill={colors.textMuted} fontSize={10} textAnchor={anchor}>
                {`${Math.round(totalMin * t)}'`}
              </SvgText>
            );
          })}
        </Svg>

        {/* Transparent touch targets across full column height so narrow bars are tappable */}
        <View style={styles.hitLayer}>
          {segments.map((s, idx) => (
            <Pressable
              key={s.id}
              onPress={() => setSelectedIdx(s === active && selectedIdx !== null ? null : idx)}
              accessibilityRole="button"
              accessibilityLabel={`${s.label} ${s.detailLabel}`}
              style={{ flex: s.durationMin, height: 88 }}
            />
          ))}
        </View>
      </View>

      {active ? (
        <View style={[styles.readout, { backgroundColor: colors.surfaceAlt }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.readoutTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {active.label}
            </Text>
            <Text style={[styles.readoutSub, { color: colors.textMuted }]} numberOfLines={1}>
              {active.startMin}–{active.endMin} 分钟 · {active.detailLabel}
            </Text>
          </View>
          {active.pace ? (
            <View style={{ alignItems: "flex-end" }}>
              <Text style={[styles.readoutPace, { color: colors.accent }]}>{active.pace}</Text>
              {active.targetHr ? (
                <Text style={[styles.readoutSub, { color: colors.textMuted }]}>
                  {active.targetHr} 次/分
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function LegendDot({ color, label, textColor }: { readonly color: string; readonly label: string; readonly textColor: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.swatch, { backgroundColor: color }]} />
      <Text style={[styles.legendTxt, { color: textColor }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  eyebrow: { fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"] },
  legend: { flexDirection: "row", alignItems: "center", gap: 10 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  swatch: { width: 7, height: 7, borderRadius: 2 },
  legendTxt: { fontSize: 10 },
  hitLayer: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row" },
  readout: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  readoutTitle: { fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
  readoutSub: { fontSize: 11, marginTop: 2, fontVariant: ["tabular-nums"] },
  readoutPace: { fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"] },
});
