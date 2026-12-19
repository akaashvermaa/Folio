import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { ThemeColors } from '../theme/colors';
import { SpringPressable } from './Motion';

interface EclipseToggleProps {
  darkMode: boolean;
  theme: ThemeColors;
  onPress: () => void;
}

/**
 * Monochrome Morphing Eclipse toggle:
 * A crisp disc where a shadow crescent glides smoothly in/out to morph
 * seamlessly between Full Sun (Day) and Crescent Moon (Night).
 */
export function EclipseToggle({ darkMode, theme, onPress }: EclipseToggleProps) {
  // 0 = Day (Sun: crescent shadow tucked away), 1 = Night (Moon: crescent shadow carving moon)
  const morph = useRef(new Animated.Value(darkMode ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(morph, {
      toValue: darkMode ? 1 : 0,
      duration: 360,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    }).start();
  }, [darkMode, morph]);

  const cutoutTranslateX = morph.interpolate({
    inputRange: [0, 1],
    outputRange: [14, 4.5],
  });
  const cutoutTranslateY = morph.interpolate({
    inputRange: [0, 1],
    outputRange: [-14, -4.5],
  });
  const cutoutScale = morph.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 1],
  });
  const discScale = morph.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0.88, 1.04, 1],
  });
  const ringOpacity = morph.interpolate({
    inputRange: [0, 0.45, 1],
    outputRange: [1, 0, 0],
  });
  const ringScale = morph.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.6],
  });

  return (
    <SpringPressable
      scaleTo={0.88}
      onPress={onPress}
      accessibilityLabel={darkMode ? 'Switch to Day Mode' : 'Switch to Night Mode'}
      style={[
        styles.btn,
        { backgroundColor: theme.surface, borderColor: theme.border },
      ]}
    >
      <View style={styles.stage}>
        {/* Subtle outer sun halo in Day mode */}
        <Animated.View
          style={[
            styles.sunRing,
            {
              borderColor: theme.text,
              opacity: ringOpacity,
              transform: [{ scale: ringScale }],
            },
          ]}
        />
        {/* Core celestial disc */}
        <Animated.View
          style={[
            styles.disc,
            {
              backgroundColor: theme.text,
              transform: [{ scale: discScale }],
            },
          ]}
        />
        {/* Sliding eclipse cutout that carves the crescent moon in Night mode */}
        <Animated.View
          style={[
            styles.cutout,
            {
              backgroundColor: theme.surface,
              transform: [
                { translateX: cutoutTranslateX },
                { translateY: cutoutTranslateY },
                { scale: cutoutScale },
              ],
            },
          ]}
        />
      </View>
    </SpringPressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stage: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 11,
  },
  sunRing: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  disc: {
    width: 13,
    height: 13,
    borderRadius: 6.5,
  },
  cutout: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: 6,
  },
});
