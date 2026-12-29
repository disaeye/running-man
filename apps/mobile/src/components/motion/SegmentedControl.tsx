import React, { useEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../theme/ThemeProvider";

export interface SegmentOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

interface SegmentedControlProps<T extends string> {
  readonly options: readonly SegmentOption<T>[];
  readonly value: T;
  readonly onChange: (next: T) => void;
  readonly compact?: boolean;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  compact = false,
}: SegmentedControlProps<T>) {
  const { colors, isDark } = useTheme();
  const [containerWidth, setContainerWidth] = useState(0);
  const activeIdx = Math.max(0, options.findIndex((o) => o.value === value));
  const translateX = useRef(new Animated.Value(0)).current;
  const padding = 3;
  const itemWidth = containerWidth > 0 ? (containerWidth - padding * 2) / options.length : 0;

  useEffect(() => {
    if (itemWidth <= 0) return;
    Animated.spring(translateX, {
      toValue: activeIdx * itemWidth,
      useNativeDriver: true,
      speed: 28,
      bounciness: 5,
    }).start();
  }, [activeIdx, itemWidth, translateX]);

  return (
    <View
      onLayout={(e) => setContainerWidth(e.nativeEvent.layout.width)}
      style={[
        styles.track,
        {
          backgroundColor: isDark ? "#131519" : "#E5E4DF",
          padding,
        },
      ]}
    >
      {itemWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              width: itemWidth,
              top: padding,
              bottom: padding,
              left: padding,
              backgroundColor: isDark ? "#282C35" : "#FFFFFF",
              transform: [{ translateX }],
            },
          ]}
        />
      ) : null}
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            onPress={() => onChange(opt.value)}
            style={[styles.item, { paddingVertical: compact ? 6 : 8 }]}
          >
            <Text
              style={{
                color: active ? colors.textPrimary : colors.textMuted,
                fontWeight: active ? "700" : "500",
                fontSize: compact ? 12 : 14,
              }}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    borderRadius: 11,
    borderWidth: 0,
    position: "relative",
    overflow: "hidden",
  },
  thumb: {
    position: "absolute",
    borderRadius: 8,
  },
  item: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1,
  },
});
