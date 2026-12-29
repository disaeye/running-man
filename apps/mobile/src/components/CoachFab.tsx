import React from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { Sparkles } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";

interface CoachFabProps {
  readonly onPress: () => void;
  readonly label?: string;
}

export function CoachFab({ onPress, label = "问教练" }: CoachFabProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.fab,
        {
          backgroundColor: colors.accent,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <Sparkles size={18} color={colors.onAccent} />
      <Text style={[styles.text, { color: colors.onAccent }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: "absolute",
    right: 16,
    bottom: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 999,
    elevation: 6,
    shadowColor: "#000",
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  text: {
    fontSize: 14,
    fontWeight: "700",
  },
});
