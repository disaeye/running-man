import React from "react";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { BarChart3, Calendar, Compass, User } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeProvider";
import { TodayScreen } from "../screens/TodayScreen";
import { TrainingScreen } from "../screens/TrainingScreen";
import { AnalysisScreen } from "../screens/AnalysisScreen";
import { MeScreen } from "../screens/MeScreen";
import { ActivityDetailScreen } from "../screens/ActivityDetailScreen";
import { WorkoutDetailScreen } from "../screens/WorkoutDetailScreen";
import { PlanDetailScreen } from "../screens/PlanDetailScreen";
import { PlanAdjustmentsScreen } from "../screens/PlanAdjustmentsScreen";
import { GoalsScreen } from "../screens/GoalsScreen";
import { CoachScreen } from "../screens/CoachScreen";
import { DataManagementScreen } from "../screens/DataManagementScreen";
import { SettingsScreen } from "../screens/SettingsScreen";
import { LoginScreen } from "../screens/LoginScreen";
import type { MainTabParamList, RootStackParamList } from "./types";

const Tab = createBottomTabNavigator<MainTabParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

function MainTabs() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.textPrimary,
        headerShadowVisible: false,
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
          tabBarIcon: ({ color }) => <Calendar size={22} color={color} />,
        }}
      />
      <Tab.Screen
        name="Analysis"
        component={AnalysisScreen}
        options={{
          title: "分析",
          tabBarIcon: ({ color }) => <BarChart3 size={22} color={color} />,
        }}
      />
      <Tab.Screen
        name="Me"
        component={MeScreen}
        options={{
          title: "我的",
          tabBarIcon: ({ color }) => <User size={22} color={color} />,
        }}
      />
    </Tab.Navigator>
  );
}

export function RootNavigator() {
  const { colors } = useTheme();
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.textPrimary,
        headerShadowVisible: false,
        animation: "slide_from_right",
      }}
    >
      <Stack.Screen name="MainTabs" component={MainTabs} options={{ headerShown: false }} />
      <Stack.Screen name="ActivityDetail" component={ActivityDetailScreen} options={{ title: "活动详情" }} />
      <Stack.Screen name="WorkoutDetail" component={WorkoutDetailScreen} options={{ title: "训练处方" }} />
      <Stack.Screen name="PlanDetail" component={PlanDetailScreen} options={{ title: "训练计划" }} />
      <Stack.Screen name="PlanAdjustments" component={PlanAdjustmentsScreen} options={{ title: "训练调整建议" }} />
      <Stack.Screen name="Goals" component={GoalsScreen} options={{ title: "目标与赛事" }} />
      <Stack.Screen name="Coach" component={CoachScreen} options={{ title: "AI 教练" }} />
      <Stack.Screen name="DataManagement" component={DataManagementScreen} options={{ title: "数据管理" }} />
      <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: "系统设置" }} />
      <Stack.Screen name="Login" component={LoginScreen} options={{ title: "账号登录" }} />
    </Stack.Navigator>
  );
}
