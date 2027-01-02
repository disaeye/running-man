import React from "react";
import { ActivityIndicator, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { RADIUS, TYPO } from "../theme/tokens";
import { PressableScale } from "./motion/PressableScale";

export type PillTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

/** Unified group container: title + optional right slot + body on a surface. */
export function Panel({
  title,
  subtitle,
  right,
  children,
  footer,
  style,
}: {
  readonly title?: string;
  readonly subtitle?: string;
  readonly right?: React.ReactNode;
  readonly children: React.ReactNode;
  readonly footer?: React.ReactNode;
  readonly style?: ViewStyle;
}) {
  const { colors, isDark } = useTheme();
  return (
    <View
      style={[
        styles.panel,
        {
          backgroundColor: colors.surface,
          borderColor: isDark ? colors.border : "transparent",
          borderWidth: isDark ? StyleSheet.hairlineWidth : 0,
        },
        style,
      ]}
    >
      {title ? (
        <View style={styles.panelHead}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>{title}</Text>
            {subtitle ? (
              <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 2 }]}>{subtitle}</Text>
            ) : null}
          </View>
          {right ? <View style={styles.sectionRight}>{right}</View> : null}
        </View>
      ) : null}
      <View style={title ? { marginTop: 14 } : undefined}>{children}</View>
      {footer ? (
        <View style={[styles.panelFooter, { borderTopColor: colors.border }]}>{footer}</View>
      ) : null}
    </View>
  );
}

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
        <Text style={[TYPO.heading, { color: colors.textPrimary }]}>{title}</Text>
        {subtitle ? (
          <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.sectionRight}>{right}</View> : null}
    </View>
  );
}

export type ButtonVariant = "primary" | "secondary" | "tonal" | "ghost";
export type ButtonSize = "md" | "sm";

export function ActionButton({
  label,
  onPress,
  variant = "secondary",
  size = "md",
  icon,
  trailing,
  disabled = false,
  busy = false,
  style,
  accessibilityLabel,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly icon?: React.ReactNode;
  readonly trailing?: React.ReactNode;
  readonly disabled?: boolean;
  readonly busy?: boolean;
  readonly style?: ViewStyle;
  readonly accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const palette: Record<ButtonVariant, { bg: string; border: string; fg: string }> = {
    primary: { bg: colors.accent, border: colors.accent, fg: colors.onAccent },
    secondary: { bg: colors.surfaceAlt, border: colors.border, fg: colors.textPrimary },
    tonal: { bg: colors.accentSoft, border: "transparent", fg: colors.accent },
    ghost: { bg: "transparent", border: "transparent", fg: colors.accent },
  };
  const p = palette[variant];
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      style={[
        styles.btn,
        {
          backgroundColor: p.bg,
          borderColor: p.border,
          borderWidth: variant === "ghost" || variant === "primary" ? 0 : StyleSheet.hairlineWidth,
          minHeight: size === "sm" ? 38 : 46,
          paddingHorizontal: size === "sm" ? 12 : 16,
          paddingVertical: size === "sm" ? 7 : 10,
        },
        style,
      ]}
    >
      <View style={styles.btnInner}>
        {busy ? <ActivityIndicator size="small" color={p.fg} /> : icon}
        <Text style={[styles.btnLabel, size === "sm" && { fontSize: 13 }, { color: p.fg }]} numberOfLines={1}>
          {label}
        </Text>
        {trailing}
      </View>
    </PressableScale>
  );
}

/** Standard list row with unmistakable tappable affordance and >=48dp target. */
export function ListRow({
  title,
  subtitle,
  right,
  onPress,
  icon,
  last = false,
  style,
}: {
  readonly title: string;
  readonly subtitle?: string;
  readonly right?: React.ReactNode;
  readonly onPress?: () => void;
  readonly icon?: React.ReactNode;
  readonly last?: boolean;
  readonly style?: ViewStyle;
}) {
  const { colors } = useTheme();
  const inner = (
    <View
      style={[
        styles.listRow,
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
        style,
      ]}
    >
      {icon ? <View style={styles.rowIcon}>{icon}</View> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: onPress ? "600" : "400" }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 3 }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.rowRight}>{right}</View> : null}
      {onPress ? <ChevronRight size={16} color={colors.textMuted} /> : null}
    </View>
  );
  if (!onPress) return inner;
  return (
    <PressableScale onPress={onPress} pressEffect="fade">
      {inner}
    </PressableScale>
  );
}

export function StatusPill({ label, tone = "neutral" }: { readonly label: string; readonly tone?: PillTone }) {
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

export function StatStrip({ items, style }: { readonly items: readonly StatStripItem[]; readonly style?: ViewStyle }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.strip, { backgroundColor: colors.surfaceAlt }, style]}>
      {items.map((item, idx) => (
        <View
          key={`${item.label}-${idx}`}
          style={[styles.stripCell, idx > 0 ? { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border } : null]}
        >
          <Text style={[styles.stripLabel, { color: colors.textMuted }]} numberOfLines={1}>
            {item.label}
          </Text>
          <Text
            style={[styles.stripValue, { color: item.valueColor ?? colors.textPrimary }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
            maxFontSizeMultiplier={1.15}
          >
            {item.value}
          </Text>
          {item.sub && item.sub !== item.label ? (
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
  return (
    <View style={[styles.tabStrip, { borderBottomColor: colors.border }]}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <PressableScale
            key={opt.value}
            onPress={() => onChange(opt.value)}
            pressEffect="fade"
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={[styles.tabItem, active && { borderBottomColor: colors.accent, borderBottomWidth: 2 }]}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.15}
              style={[TYPO.body, { color: active ? colors.textPrimary : colors.textMuted, fontWeight: active ? "700" : "500" }]}
            >
              {opt.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: RADIUS.card, borderWidth: StyleSheet.hairlineWidth, padding: 18 },
  panelHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  panelFooter: { marginTop: 14, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  btn: { borderRadius: RADIUS.control, alignItems: "center", justifyContent: "center" },
  btnInner: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  btnLabel: { fontSize: 14, fontWeight: "700", includeFontPadding: false },
  listRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingVertical: 12 },
  rowIcon: { width: 22, alignItems: "center" },
  rowRight: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 },
  sectionRight: { flexShrink: 0 },
  pill: { borderRadius: RADIUS.pill, paddingHorizontal: 10, paddingVertical: 4, alignSelf: "flex-start" },
  pillText: { fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"], includeFontPadding: false },
  strip: { flexDirection: "row", borderRadius: RADIUS.inner, paddingVertical: 12, paddingHorizontal: 6 },
  stripCell: { flex: 1, minWidth: 0, alignItems: "center", paddingHorizontal: 4 },
  stripLabel: { fontSize: 11, fontWeight: "600" },
  stripValue: { fontSize: 17, fontWeight: "700", marginTop: 3, fontVariant: ["tabular-nums"], includeFontPadding: false },
  stripSub: { fontSize: 11, marginTop: 2 },
  tabStrip: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth },
  tabItem: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: 46, borderBottomWidth: 2, borderBottomColor: "transparent" },
});

