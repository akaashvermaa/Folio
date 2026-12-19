import React, { useEffect, useRef } from 'react';
import { Animated, Dimensions, Easing, StyleSheet, View } from 'react-native';
import { useThemeTransitionStore } from '../store/useThemeTransitionStore';

/**
 * Zero-flicker 120Hz Radial Ink-Drop transition expanding directly from the
 * top-right Eclipse toggle button:
 * 1. Expands solid incoming theme color from the button (0 -> 260ms)
 * 2. Flips React theme silently while 100% covered (zero 1-frame flash)
 * 3. Dissolves cleanly to reveal the newly painted UI (280 -> 500ms)
 */
export function ThemeTransitionOverlay() {
  const active = useThemeTransitionStore((s) => s.active);
  const clear = useThemeTransitionStore((s) => s.clear);

  const { width, height } = Dimensions.get('screen');
  const radius = Math.ceil(Math.hypot(width, height));
  const diameter = radius * 2;
  // Centered right on the top-right Eclipse toggle button
  const originX = width - 35;
  const originY = 62;

  const scale = useRef(new Animated.Value(0.001)).current;
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let rafId: number | null = null;

    scale.setValue(0.001);
    opacity.setValue(1);

    // Phase 1: Gentle symmetric ease-in-out expansion (50% at 425ms — visibly glides across screen)
    Animated.timing(scale, {
      toValue: 1,
      duration: 850,
      easing: Easing.inOut(Easing.sin),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (!finished || cancelled) return;

      // Phase 2: Flip theme silently while 100% covered
      active.onFlip();

      // Wait 1 frame for React to finish painting the new theme underneath
      rafId = requestAnimationFrame(() => {
        if (cancelled) return;
        // Phase 3: Soft unhurried dissolve to reveal the new theme
        Animated.timing(opacity, {
          toValue: 0,
          duration: 450,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }).start(() => {
          if (!cancelled) clear(active.id);
        });
      });
    });

    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [active, clear, scale, opacity]);

  if (!active) return null;

  const fillColor = active.toDark ? '#000000' : '#FFFFFF';

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.container]}>
      <Animated.View
        style={{
          position: 'absolute',
          width: diameter,
          height: diameter,
          borderRadius: radius,
          left: originX - radius,
          top: originY - radius,
          backgroundColor: fillColor,
          opacity,
          transform: [{ scale }],
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    zIndex: 999,
  },
});
