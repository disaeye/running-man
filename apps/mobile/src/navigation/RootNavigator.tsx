import { ActivityIndicator, Text, View } from "react-native";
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
  const { loading, authRequired, summary } = useAppData();

  if (loading && !summary) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg }}>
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
