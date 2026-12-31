import { useEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../theme/ThemeProvider";
import { useReducedMotion } from "./useReducedMotion";

export interface SegmentOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

interface SegmentedControlProps<T extends string> {
  readonly options: readonly SegmentOption<T>[];
  readonly value: T;
  readonly onChange: (next: T) => void;
  readonly compact?: boolean;
  readonly fullWidth?: boolean;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  compact = false,
  fullWidth = true,
}: SegmentedControlProps<T>) {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const [containerWidth, setContainerWidth] = useState(0);
  const activeIdx = Math.max(0, options.findIndex((o) => o.value === value));
  const translateX = useRef(new Animated.Value(0)).current;
  const padding = compact ? 2 : 3;
  const innerW = Math.max(0, containerWidth - padding * 2);
  const itemWidth = innerW > 0 ? innerW / options.length : 0;

  useEffect(() => {
    if (itemWidth <= 0) return;
    if (reducedMotion) {
      translateX.setValue(activeIdx * itemWidth);
      return;
    }
    Animated.spring(translateX, {
      toValue: activeIdx * itemWidth,
      useNativeDriver: true,
      speed: 32,
      bounciness: 3,
    }).start();
  }, [activeIdx, itemWidth, translateX, reducedMotion]);

  return (
    <View
      onLayout={(e) => setContainerWidth(Math.floor(e.nativeEvent.layout.width))}
      style={[
        styles.track,
        {
          backgroundColor: colors.track,
          borderColor: colors.border,
          padding,
          borderRadius: compact ? 10 : 12,
          alignSelf: fullWidth ? "stretch" : "flex-start",
          minWidth: fullWidth ? undefined : options.length * 56,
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
              borderRadius: compact ? 8 : 9,
              backgroundColor: colors.raised,
              borderWidth: 1,
              borderColor: colors.borderStrong,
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
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={({ pressed }) => [
              styles.item,
              {
                minHeight: compact ? 32 : 38,
                paddingVertical: compact ? 5 : 8,
                paddingHorizontal: compact ? 10 : 12,
                opacity: pressed && !active ? 0.65 : 1,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.15}
              style={{
                color: active ? colors.textPrimary : colors.textMuted,
                fontWeight: active ? "700" : "500",
                fontSize: compact ? 12 : 13,
                includeFontPadding: false,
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
  track: { flexDirection: "row", borderWidth: StyleSheet.hairlineWidth, position: "relative", overflow: "hidden" },
  thumb: { position: "absolute" },
  item: { flex: 1, alignItems: "center", justifyContent: "center", zIndex: 1 },
});
