import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useColorScheme } from "react-native";
import { DARK_PALETTE, LIGHT_PALETTE, type Palette } from "./tokens";
import { getThemeMode, setThemeMode, type ThemeMode } from "../storage/preferences";

interface ThemeContextValue {
  readonly mode: ThemeMode;
  readonly isDark: boolean;
  readonly colors: Palette;
  readonly updateMode: (next: ThemeMode) => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { readonly children: React.ReactNode }) {
  const system = useColorScheme();
  const [mode, setMode] = useState<ThemeMode>("light");

  useEffect(() => {
    void getThemeMode().then(setMode).catch(() => {});
  }, []);

  const updateMode = useCallback(async (next: ThemeMode) => {
    setMode(next);
    await setThemeMode(next);
  }, []);

  const isDark = mode === "dark" || (mode === "system" && system !== "light");
  const colors = isDark ? DARK_PALETTE : LIGHT_PALETTE;

  return (
    <ThemeContext.Provider value={{ mode, isDark, colors, updateMode }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
