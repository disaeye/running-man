import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { BarChart3, Calendar, Compass, MessageSquare, Settings, User } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { useCoach } from "../context/CoachContext";
import { PressableScale } from "../components/motion/PressableScale";
import { TodayScreen } from "../screens/TodayScreen";
import { TrainingScreen } from "../screens/TrainingScreen";
import { AnalysisScreen } from "../screens/AnalysisScreen";
import { MeScreen } from "../screens/MeScreen";
import { ActivityDetailScreen } from "../screens/ActivityDetailScreen";
import { WorkoutDetailScreen } from "../screens/WorkoutDetailScreen";
import { PlanDetailScreen } from "../screens/PlanDetailScreen";
import { PlanAdjustmentsScreen } from "../screens/PlanAdjustmentsScreen";
import { GoalsScreen } from "../screens/GoalsScreen";
import { PassportScreen } from "../screens/PassportScreen";
import { StrengthLogScreen } from "../screens/StrengthLogScreen";
import { CoachScreen } from "../screens/CoachScreen";
import { DataManagementScreen } from "../screens/DataManagementScreen";
import { SettingsScreen } from "../screens/SettingsScreen";
import { LoginScreen } from "../screens/LoginScreen";
import type { MainTabParamList, RootStackParamList } from "./types";

const Tab = createBottomTabNavigator<MainTabParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

function HeaderCoachButton({
  contextLabel,
  prompts,
  noRightMargin,
}: {
  readonly contextLabel: string;
  readonly prompts: string[];
  readonly noRightMargin?: boolean;
}) {
  const { colors } = useTheme();
  const { openCoach } = useCoach();
  return (
    <PressableScale
      onPress={() => openCoach({ contextLabel, initialPrompts: prompts })}
      style={[
        styles.headerCoachBtn,
        noRightMargin ? { marginRight: 0 } : null,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <MessageSquare size={14} color={colors.textSecondary} />
      <Text style={[styles.headerCoachText, { color: colors.textPrimary }]}>教练</Text>
    </PressableScale>
  );
}

function HeaderMeActions() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const { updateInfo } = useAppData();
  return (
    <View style={styles.headerActions}>
      <HeaderCoachButton
        noRightMargin
        contextLabel="个人档案与装备"
        prompts={["结合我当前能力，帮我制定下一个比赛目标", "我的跑鞋轮换安排合理吗？"]}
      />
      <PressableScale
        scaleTo={0.92}
        hitSlop={8}
        onPress={() => navigation.navigate("Settings")}
        style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        accessibilityLabel="系统设置"
      >
        <Settings size={17} color={colors.textPrimary} />
        {updateInfo?.hasUpdate ? (
          <View style={[styles.redDot, { backgroundColor: colors.danger }]} />
        ) : null}
      </PressableScale>
    </View>
  );
}

function MainTabs() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      screenOptions={{
        lazy: true,
        freezeOnBlur: true,
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.textPrimary,
        headerShadowVisible: false,
        headerTitleStyle: { fontSize: 19, fontWeight: "700" },
        tabBarStyle: {
          backgroundColor: colors.tabBarBg,
          borderTopColor: colors.border,
          height: 68 + insets.bottom,
          paddingBottom: Math.max(6, insets.bottom),
          paddingTop: 4,
        },
        tabBarItemStyle: {
          paddingVertical: 2,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          lineHeight: 14,
          fontWeight: "600",
          marginBottom: 2,
        },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textMuted,
      }}
    >
      <Tab.Screen
        name="Today"
        component={TodayScreen}
        options={{
          title: "今日",
          headerShown: false,
          tabBarIcon: ({ color }) => <Compass size={22} color={color} />,
        }}
      />
      <Tab.Screen
        name="Training"
        component={TrainingScreen}
        options={{
          title: "训练",
          headerRight: () => (
            <HeaderCoachButton
              contextLabel="训练日历与计划"
              prompts={["本周课表强度安排是否合理？", "如果这周少跑一次，怎么重排课表？"]}
            />
          ),
          tabBarIcon: ({ color }) => <Calendar size={22} color={color} />,
        }}
      />
      <Tab.Screen
        name="Analysis"
        component={AnalysisScreen}
        options={{
          title: "分析",
          headerRight: () => (
            <HeaderCoachButton
              contextLabel="训练负荷与能力分析"
              prompts={[
                "为什么最近感觉越来越累？",
                "我现在的体能和恢复趋势有什么变化？",
                "按当前能力预测，距离目标比赛成绩还有多少差距？",
              ]}
            />
          ),
          tabBarIcon: ({ color }) => <BarChart3 size={22} color={color} />,
        }}
      />
      <Tab.Screen
        name="Me"
        component={MeScreen}
        options={{
          title: "我的",
          headerRight: () => <HeaderMeActions />,
          tabBarIcon: ({ color }) => <User size={22} color={color} />,
        }}
      />
    </Tab.Navigator>
  );
}

export function RootNavigator() {
  const { colors } = useTheme();
  const { loading, authRequired, summary } = useAppData();

  if (loading && !summary) {
    return (
      <View style={[styles.boot, { backgroundColor: colors.bg }]}>
        <ActivityIndicator size="large" color={colors.accent} />
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 12 }}>
          正在加载训练数据...
        </Text>
      </View>
    );
  }

  const mustLogin = authRequired && !summary;

  return (
    <Stack.Navigator
      screenOptions={{
        freezeOnBlur: true,
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.textPrimary,
        headerShadowVisible: false,
        animation: "slide_from_right",
      }}
    >
      {mustLogin ? (
        <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
      ) : (
        <>
          <Stack.Screen name="MainTabs" component={MainTabs} options={{ headerShown: false }} />
          <Stack.Screen name="ActivityDetail" component={ActivityDetailScreen} options={{ title: "活动详情" }} />
          <Stack.Screen name="WorkoutDetail" component={WorkoutDetailScreen} options={{ title: "训练处方" }} />
          <Stack.Screen name="PlanDetail" component={PlanDetailScreen} options={{ title: "训练计划" }} />
          <Stack.Screen name="PlanAdjustments" component={PlanAdjustmentsScreen} options={{ title: "训练调整建议" }} />
          <Stack.Screen name="Goals" component={GoalsScreen} options={{ title: "目标与赛事" }} />
          <Stack.Screen name="Passport" component={PassportScreen} options={{ title: "马拉松赛事护照" }} />
          <Stack.Screen name="StrengthLog" component={StrengthLogScreen} options={{ title: "力量训练与动力链" }} />
          <Stack.Screen name="Coach" component={CoachScreen} options={{ title: "训练教练" }} />
          <Stack.Screen name="DataManagement" component={DataManagementScreen} options={{ title: "数据与诊断" }} />
          <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: "系统设置" }} />
          <Stack.Screen name="Login" component={LoginScreen} options={{ title: "切换账号" }} />
        </>
      )}
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  boot: { flex: 1, alignItems: "center", justifyContent: "center" },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8, marginRight: 12 },
  headerCoachBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    marginRight: 12,
  },
  headerCoachText: { fontSize: 12, fontWeight: "700" },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  redDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    position: "absolute",
    top: 5,
    right: 5,
  },
});
