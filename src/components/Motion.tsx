import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  PressableProps,
  StyleProp,
  ViewStyle,
} from 'react-native';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface SpringPressableProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
  children: React.ReactNode;
}

/**
 * Native UI-thread (useNativeDriver: true) 120Hz tactile spring pressable.
 * Zero Reanimated worklet overhead, 100% crash-safe on Android Fabric.
 */
export function SpringPressable({
  style,
  scaleTo = 0.965,
  onPressIn,
  onPressOut,
  children,
  ...rest
}: SpringPressableProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;

  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => {
        Animated.parallel([
          Animated.spring(scale, {
            toValue: scaleTo,
            speed: 42,
            bounciness: 4,
            useNativeDriver: true,
          }),
          Animated.timing(opacity, {
            toValue: 0.9,
            duration: 85,
            useNativeDriver: true,
          }),
        ]).start();
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        Animated.parallel([
          Animated.spring(scale, {
            toValue: 1,
            speed: 36,
            bounciness: 6,
            useNativeDriver: true,
          }),
          Animated.timing(opacity, {
            toValue: 1,
            duration: 130,
            useNativeDriver: true,
          }),
        ]).start();
        onPressOut?.(e);
      }}
      style={[
        style,
        {
          opacity,
          transform: [{ scale }],
        },
      ]}
    >
      {children}
    </AnimatedPressable>
  );
}

interface FadeSlideInProps {
  index?: number;
  offsetY?: number;
  offsetX?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * Crash-safe 120Hz staggered entrance using native UI-thread opacity + translate.
 */
export function FadeSlideIn({
  index = 0,
  offsetY = 10,
  offsetX = 0,
  style,
  children,
}: FadeSlideInProps) {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const delay = Math.min(index, 6) * 30;
    Animated.timing(progress, {
      toValue: 1,
      duration: 240,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [index, progress]);

  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [offsetX, 0],
  });
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [offsetY, 0],
  });

  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [{ translateX }, { translateY }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

interface SpringSheetProps {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * Crash-safe 120Hz spring bottom sheet entrance.
 */
export function SpringSheet({ style, children }: SpringSheetProps) {
  const translateY = useRef(new Animated.Value(160)).current;

  useEffect(() => {
    Animated.spring(translateY, {
      toValue: 0,
      speed: 22,
      bounciness: 4,
      useNativeDriver: true,
    }).start();
  }, [translateY]);

  return (
    <Animated.View style={[style, { transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

/**
 * Crash-safe 120Hz spring modal pop.
 */
export function SpringPop({ style, children }: SpringSheetProps) {
  const scale = useRef(new Animated.Value(0.93)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 150,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(scale, {
        toValue: 1,
        speed: 32,
        bounciness: 5,
        useNativeDriver: true,
      }),
    ]).start();
  }, [opacity, scale]);

  return (
    <Animated.View style={[style, { opacity, transform: [{ scale }] }]}>
      {children}
    </Animated.View>
  );
}

interface AnimatedPopIconProps {
  active: boolean;
  children: React.ReactNode;
}

/**
 * Micro-pop spring animation when a boolean toggle (like Pin/Favorite) changes.
 */
export function AnimatedPopIcon({ active, children }: AnimatedPopIconProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const rotate = useRef(new Animated.Value(0)).current;
  const mounted = useRef(false);

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (active) {
      Animated.parallel([
        Animated.sequence([
          Animated.spring(scale, {
            toValue: 1.3,
            speed: 45,
            bounciness: 10,
            useNativeDriver: true,
          }),
          Animated.spring(scale, {
            toValue: 1,
            speed: 36,
            bounciness: 6,
            useNativeDriver: true,
          }),
        ]),
        Animated.sequence([
          Animated.timing(rotate, {
            toValue: -14,
            duration: 75,
            useNativeDriver: true,
          }),
          Animated.spring(rotate, {
            toValue: 0,
            speed: 36,
            bounciness: 6,
            useNativeDriver: true,
          }),
        ]),
      ]).start();
    } else {
      Animated.sequence([
        Animated.timing(scale, {
          toValue: 0.84,
          duration: 70,
          useNativeDriver: true,
        }),
        Animated.spring(scale, {
          toValue: 1,
          speed: 36,
          bounciness: 6,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [active, scale, rotate]);

  const spin = rotate.interpolate({
    inputRange: [-14, 0],
    outputRange: ['-14deg', '0deg'],
  });

  return (
    <Animated.View style={{ transform: [{ scale }, { rotate: spin }] }}>
      {children}
    </Animated.View>
  );
}
