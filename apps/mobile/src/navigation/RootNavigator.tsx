import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useTheme } from "../theme/ThemeProvider";
import { MainTabBar } from "./MainTabBar";
import { useAppData } from "../context/AppDataContext";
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

function MainTabs() {
  return (
    <Tab.Navigator
      tabBar={(props) => <MainTabBar navigation={props.navigation} state={props.state} />}
      screenOptions={{
        lazy: true,
        freezeOnBlur: true,
        headerShown: false,
      }}
    >
      <Tab.Screen name="Today" component={TodayScreen} options={{ title: "今日" }} />
      <Tab.Screen name="Training" component={TrainingScreen} options={{ title: "训练" }} />
      <Tab.Screen name="Analysis" component={AnalysisScreen} options={{ title: "分析" }} />
      <Tab.Screen name="Me" component={MeScreen} options={{ title: "我的" }} />
    </Tab.Navigator>
  );
}

export function RootNavigator() {
  const { colors } = useTheme();
  const { loading, refreshing, authRequired, summary, error, refresh, setAuthRequired } = useAppData();
  const [slowBoot, setSlowBoot] = useState(false);

  useEffect(() => {
    if (!loading || summary) {
      setSlowBoot(false);
      return;
    }
    const t = setTimeout(() => setSlowBoot(true), 4000);
    return () => clearTimeout(t);
  }, [loading, summary]);

  if (loading && !summary && !authRequired) {
    return (
      <View style={[styles.center, { backgroundColor: colors.bg }]}>
        <ActivityIndicator size="large" color={colors.accent} />
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 12 }}>
          {slowBoot ? "连接云端较慢，正在继续加载..." : "正在加载训练数据..."}
        </Text>
        {slowBoot ? (
          <View style={styles.actions}>
            <Pressable
              onPress={() => void refresh({ silent: false, force: true })}
              style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
            >
              <Text style={{ color: colors.onAccent, fontSize: 13, fontWeight: "700" }}>重新连接</Text>
            </Pressable>
            <Pressable
              onPress={() => setAuthRequired(true)}
              style={[styles.secondaryBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
            >
              <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: "600" }}>
                登录 / 检查服务地址
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  }

  const mustLogin = authRequired && !summary;

  if (!mustLogin && !summary && error) {
    return (
      <View style={[styles.center, { backgroundColor: colors.bg }]}>
        <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: "700" }}>
          暂时无法加载训练数据
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 8, textAlign: "center" }}>
          {error}
        </Text>
        <View style={styles.actions}>
          <Pressable
            disabled={refreshing}
            onPress={() => void refresh({ silent: false, force: true })}
            style={[styles.primaryBtn, { backgroundColor: colors.accent, opacity: refreshing ? 0.6 : 1 }]}
          >
            <Text style={{ color: colors.onAccent, fontSize: 13, fontWeight: "700" }}>
              {refreshing ? "重试中..." : "重新加载"}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setAuthRequired(true)}
            style={[styles.secondaryBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
          >
            <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: "600" }}>
              切换账号 / 服务地址
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <Stack.Navigator
      screenOptions={{
        freezeOnBlur: true,
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.textPrimary,
        headerTitleStyle: { fontSize: 17, fontWeight: "700" },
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
          <Stack.Screen name="StrengthLog" component={StrengthLogScreen} options={{ title: "力量训练" }} />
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
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 20,
  },
  primaryBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 12,
  },
  secondaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
});
