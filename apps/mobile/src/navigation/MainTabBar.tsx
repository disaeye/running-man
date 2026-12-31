import { Pressable, StyleSheet, Text, View } from "react-native";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { BarChart3, Calendar, Sun, User } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeProvider";

const TAB_META = [
  { routeName: "Today", label: "今日", Icon: Sun },
  { routeName: "Training", label: "训练", Icon: Calendar },
  { routeName: "Analysis", label: "分析", Icon: BarChart3 },
  { routeName: "Me", label: "我的", Icon: User },
] as const;

type CustomTabBarProps = Pick<BottomTabBarProps, "navigation" | "state">;

export function MainTabBar({ navigation, state }: CustomTabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.tabBarBg,
          borderTopColor: colors.border,
          paddingBottom: Math.max(8, insets.bottom),
        },
      ]}
    >
      {TAB_META.map((meta) => {
        const route = state.routes.find((r) => r.name === meta.routeName);
        if (!route) return null;
        const routeIdx = state.routes.findIndex((r) => r.key === route.key);
        const focused = state.index === routeIdx || state.index === -1;
        const tint = focused ? colors.accent : colors.textMuted;
        const { Icon } = meta;
        return (
          <Pressable
            key={meta.routeName}
            accessibilityRole="tab"
            accessibilityLabel={meta.label}
            accessibilityState={{ selected: focused }}
            android_ripple={{ color: colors.surfaceAlt }}
            onPress={() => {
              const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
            }}
            style={styles.item}
          >
            <View style={styles.iconWrap}>
              {focused ? <View style={[styles.activePill, { backgroundColor: colors.accentSoft }]} /> : null}
              <Icon size={20} color={tint} strokeWidth={focused ? 2.3 : 1.8} />
            </View>
            <Text style={[styles.label, { color: tint, fontWeight: focused ? "700" : "500" }]}>{meta.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "stretch",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    minHeight: 64,
  },
  item: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingVertical: 2,
  },
  iconWrap: { width: 36, height: 26, alignItems: "center", justifyContent: "center" },
  activePill: { position: "absolute", width: 34, height: 24, borderRadius: 12 },
  label: { fontSize: 11, lineHeight: 14, includeFontPadding: false, height: 16 },
});
