import React, { useRef } from "react";
import {
  Animated,
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useTheme } from "../../theme/ThemeProvider";
import { useReducedMotion } from "./useReducedMotion";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface PressableScaleProps extends Omit<PressableProps, "style"> {
  readonly scaleTo?: number;
  readonly opacityTo?: number;
  /** "scale" for discrete buttons/cards; "fade" for list rows so text never blurs. */
  readonly pressEffect?: "scale" | "fade";
  readonly style?: StyleProp<ViewStyle>;
  readonly children: React.ReactNode;
}

export function PressableScale({
  scaleTo = 0.97,
  opacityTo = 0.78,
  pressEffect = "scale",
  style,
  children,
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}: PressableScaleProps) {
  const { colors } = useTheme();
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const reducedMotion = useReducedMotion();
  const isFade = pressEffect === "fade";

  const animateIn = () => {
    if (isFade || reducedMotion) {
      opacity.setValue(0.62);
      return;
    }
    Animated.parallel([
      Animated.spring(scale, { toValue: scaleTo, useNativeDriver: true, speed: 44, bounciness: 2 }),
      Animated.timing(opacity, { toValue: opacityTo, duration: 70, useNativeDriver: true }),
    ]).start();
  };

  const animateOut = () => {
    if (isFade || reducedMotion) {
      scale.setValue(1);
      opacity.setValue(1);
      return;
    }
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 40, bounciness: 3 }),
      Animated.timing(opacity, { toValue: 1, duration: 120, useNativeDriver: true }),
    ]).start();
  };

  return (
    <AnimatedPressable
      disabled={disabled}
      android_ripple={isFade ? { color: colors.surfaceAlt, foreground: true } : undefined}
      onPressIn={(e) => {
        if (!disabled) animateIn();
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        animateOut();
        onPressOut?.(e);
      }}
      style={[
        style,
        isFade ? undefined : { opacity: disabled ? 0.5 : opacity, transform: [{ scale }] },
      ]}
      {...rest}
    >
      {children}
    </AnimatedPressable>
  );
}
