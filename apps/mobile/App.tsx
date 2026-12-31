import React, { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import { NavigationContainer, DarkTheme, DefaultTheme } from "@react-navigation/native";
import { SafeAreaProvider, initialWindowMetrics } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { ThemeProvider, useTheme } from "./src/theme/ThemeProvider";
import { AppDataProvider } from "./src/context/AppDataContext";
import { CoachProvider } from "./src/context/CoachContext";
import { ToastProvider } from "./src/components/motion/ToastProvider";
import { CoachDrawer } from "./src/components/CoachDrawer";
import { RootNavigator } from "./src/navigation/RootNavigator";
import { registerBackgroundSync } from "./src/services/background-sync";

function AppShell() {
  const { isDark, colors } = useTheme();
  const base = isDark ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: {
      ...base.colors,
      background: colors.bg,
      card: colors.surface,
      text: colors.textPrimary,
      border: colors.border,
      primary: colors.accent,
    },
  };

  useEffect(() => {
    void registerBackgroundSync();
  }, []);

  return (
    <>
      <StatusBar style={isDark ? "light" : "dark"} translucent backgroundColor="transparent" />
      <NavigationContainer theme={navTheme}>
        <RootNavigator />
      </NavigationContainer>
      <CoachDrawer />
    </>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <ThemeProvider>
          <BottomSheetModalProvider>
            <ToastProvider>
              <AppDataProvider>
                <CoachProvider>
                  <AppShell />
                </CoachProvider>
              </AppDataProvider>
            </ToastProvider>
          </BottomSheetModalProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
