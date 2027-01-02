import React from "react";
import { Platform, StatusBar, StyleSheet, Text, View } from "react-native";
import { MessageSquare } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeProvider";
import { PressableScale } from "./motion/PressableScale";

export function ScreenHeader({
  title,
  eyebrow,
  right,
  coachAction,
}: {
  readonly title: string;
  readonly eyebrow?: string;
  readonly right?: React.ReactNode;
  readonly coachAction?: { readonly onPress: () => void; readonly label?: string };
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const topInset =
    insets.top > 0 ? insets.top : Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) : 0;

  return (
    <View
      style={[
        styles.wrap,
        {
          paddingTop: topInset + 10,
          backgroundColor: colors.bg,
          borderBottomColor: "transparent",
        },
      ]}
    >
      <View style={styles.row}>
        <View style={{ flex: 1, minWidth: 0 }}>
          {eyebrow ? (
            <Text style={[styles.eyebrow, { color: colors.textMuted }]} numberOfLines={1}>
              {eyebrow}
            </Text>
          ) : null}
          <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
            {title}
          </Text>
        </View>
        <View style={styles.actions}>
          {right}
          {coachAction ? (
            <PressableScale
              onPress={coachAction.onPress}
              pressEffect="fade"
              accessibilityRole="button"
              accessibilityLabel="打开训练教练"
              style={[styles.coachBtn, { backgroundColor: colors.surfaceAlt }]}
            >
              <MessageSquare size={15} color={colors.textSecondary} strokeWidth={2} />
              <Text style={[styles.coachTxt, { color: colors.textPrimary }]}>{coachAction.label ?? "教练"}</Text>
            </PressableScale>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 18, paddingBottom: 14 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 40 },
  eyebrow: { fontSize: 12, fontWeight: "500", marginBottom: 3, fontVariant: ["tabular-nums"] },
  title: { fontSize: 26, lineHeight: 32, fontWeight: "700", letterSpacing: -0.6, includeFontPadding: false },
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
  coachBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 18,
  },
  coachTxt: { fontSize: 13, fontWeight: "600", includeFontPadding: false },
});
