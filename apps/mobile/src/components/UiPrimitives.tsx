import React, { useEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useReducedMotion } from "./motion/useReducedMotion";

export type PillTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

export function SectionHeader({
  title,
  subtitle,
  right,
  style,
}: {
  readonly title: string;
  readonly subtitle?: string;
  readonly right?: React.ReactNode;
  readonly style?: ViewStyle;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.sectionHeader, style]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[TYPO.heading, { color: colors.textPrimary, fontSize: 16, lineHeight: 22 }]}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.sectionRight}>{right}</View> : null}
    </View>
  );
}

export function StatusPill({
  label,
  tone = "neutral",
}: {
  readonly label: string;
  readonly tone?: PillTone;
}) {
  const { colors } = useTheme();
  const map: Record<PillTone, { bg: string; fg: string }> = {
    neutral: { bg: colors.surfaceAlt, fg: colors.textSecondary },
    accent: { bg: colors.accentSoft, fg: colors.accent },
    success: { bg: colors.successSoft, fg: colors.success },
    warning: { bg: colors.warningSoft, fg: colors.warning },
    danger: { bg: colors.dangerSoft, fg: colors.danger },
    info: { bg: colors.infoSoft, fg: colors.info },
  };
  const { bg, fg } = map[tone];
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <Text style={[styles.pillText, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export interface StatStripItem {
  readonly label: string;
  readonly value: string;
  readonly sub?: string;
  readonly valueColor?: string;
}

export function StatStrip({
  items,
  style,
}: {
  readonly items: readonly StatStripItem[];
  readonly style?: ViewStyle;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.strip, { backgroundColor: colors.surfaceAlt }, style]}>
      {items.map((item, idx) => (
        <View
          key={`${item.label}-${idx}`}
          style={[
            styles.stripCell,
            idx > 0 ? { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border } : null,
          ]}
        >
          <Text style={[styles.stripLabel, { color: colors.textMuted }]} numberOfLines={1}>
            {item.label}
          </Text>
          <Text
            style={[styles.stripValue, { color: item.valueColor ?? colors.textPrimary }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.76}
            maxFontSizeMultiplier={1.15}
          >
            {item.value}
          </Text>
          {item.sub ? (
            <Text style={[styles.stripSub, { color: colors.textSecondary }]} numberOfLines={1}>
              {item.sub}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

export function UnderlineTabs<T extends string>({
  options,
  value,
  onChange,
}: {
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly value: T;
  readonly onChange: (next: T) => void;
}) {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const [stripWidth, setStripWidth] = useState(0);
  const activeIdx = Math.max(0, options.findIndex((o) => o.value === value));
  const indicatorW = 28;
  const tabW = stripWidth > 0 ? stripWidth / options.length : 0;
  const translateX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (tabW <= 0) return;
    const target = activeIdx * tabW + (tabW - indicatorW) / 2;
    if (reducedMotion) {
      translateX.setValue(target);
      return;
    }
    Animated.spring(translateX, {
      toValue: target,
      useNativeDriver: true,
      speed: 32,
      bounciness: 4,
    }).start();
  }, [activeIdx, tabW, translateX, reducedMotion]);

  return (
    <View
      onLayout={(e) => setStripWidth(e.nativeEvent.layout.width)}
      style={[styles.tabStrip, { borderBottomColor: colors.border }]}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            onPress={() => onChange(opt.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={({ pressed }) => [styles.tabItem, { opacity: pressed ? 0.65 : 1 }]}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.15}
              style={[
                styles.tabLabel,
                { color: active ? colors.textPrimary : colors.textMuted, fontWeight: active ? "700" : "500" },
              ]}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
      {tabW > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.tabIndicator,
            {
              width: indicatorW,
              backgroundColor: colors.accent,
              transform: [{ translateX }],
            },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tabStrip: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, position: "relative" },
  tabItem: { flex: 1, alignItems: "center", paddingTop: 6, paddingBottom: 10 },
  tabLabel: { fontSize: 14, letterSpacing: -0.1, includeFontPadding: false },
  tabIndicator: { position: "absolute", bottom: 0, left: 0, height: 2.5, borderRadius: 2 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 12,
  },
  sectionRight: { flexShrink: 0 },
  pill: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
    alignSelf: "flex-start",
  },
  pillText: {
    fontSize: 12,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  strip: {
    flexDirection: "row",
    borderRadius: 14,
    paddingVertical: 11,
    paddingHorizontal: 6,
  },
  stripCell: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    paddingHorizontal: 4,
  },
  stripLabel: { fontSize: 11, fontWeight: "600" },
  stripValue: {
    fontSize: 16,
    fontWeight: "800",
    marginTop: 3,
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  stripSub: { fontSize: 11, marginTop: 2 },
});
