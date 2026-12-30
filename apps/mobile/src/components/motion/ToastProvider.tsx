import React, { createContext, useCallback, useContext, useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Toast, { type ToastConfig, type ToastConfigParams } from "react-native-toast-message";
import { CheckCircle2, Info, AlertCircle } from "lucide-react-native";
import { useTheme } from "../../theme/ThemeProvider";

type ToastTone = "success" | "info" | "error";

interface ToastContextValue {
  readonly showToast: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue>({ showToast: () => undefined });

export function ToastProvider({ children }: { readonly children: React.ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const showToast = useCallback((message: string, tone: ToastTone = "success") => {
    Toast.show({
      type: tone,
      text1: message,
      position: "top",
      visibilityTime: 2200,
      topOffset: Math.max(insets.top + 8, 16),
    });
  }, [insets.top]);

  const toastConfig: ToastConfig = useMemo(() => {
    const renderPill = (tone: ToastTone) => (params: ToastConfigParams<unknown>) => {
      const toneColor =
        tone === "error" ? colors.danger : tone === "info" ? colors.accent : colors.success;
      return (
        <View style={[styles.pill, { backgroundColor: colors.surface, borderColor: toneColor }]}>
          {tone === "error" ? (
            <AlertCircle size={15} color={toneColor} />
          ) : tone === "info" ? (
            <Info size={15} color={toneColor} />
          ) : (
            <CheckCircle2 size={15} color={toneColor} />
          )}
          <Text style={[styles.text, { color: colors.textPrimary }]} numberOfLines={2}>
            {params.text1}
          </Text>
        </View>
      );
    };
    return {
      success: renderPill("success"),
      info: renderPill("info"),
      error: renderPill("error"),
    };
  }, [colors]);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <Toast config={toastConfig} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: "90%",
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  text: { fontSize: 13, fontWeight: "600" },
});
