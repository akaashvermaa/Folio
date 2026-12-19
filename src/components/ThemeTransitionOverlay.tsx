import React, { useEffect, useRef, useState } from 'react';
import { Animated, Dimensions, Easing, StyleSheet, View } from 'react-native';

interface Props {
  darkMode: boolean;
}

/**
 * Pure monochrome 120Hz diagonal curtain reveal (bottom-left -> top-right).
 * Stays 100% solid (opacity 1) in the outgoing theme color and waits one frame
 * for React's theme re-render to settle before sweeping off — eliminating both
 * mid-transition grey shades and JS-thread frame drops.
 */
export function ThemeTransitionOverlay({ darkMode }: Props) {
  const isFirstRender = useRef(true);
  const [visible, setVisible] = useState(false);
  const [outgoingColor, setOutgoingColor] = useState(darkMode ? '#FFFFFF' : '#000000');

  const { width, height } = Dimensions.get('window');
  const diag = Math.hypot(width, height);
  const sheetSize = Math.ceil(diag * 1.5);
  // Bottom edge starts right at the bottom-left corner and exits cleanly past top-right
  const startOffset = -(sheetSize / 2 - diag / 2);
  const endOffset = -(sheetSize / 2 + diag / 2 + 16);

  const sweepOffset = useRef(new Animated.Value(startOffset)).current;

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    // Cover screen in the outgoing pure color (no translucency = no grey intermediate shade)
    setOutgoingColor(darkMode ? '#FFFFFF' : '#000000');
    sweepOffset.setValue(startOffset);
    setVisible(true);

    // Wait 1 frame so React finishes re-rendering the new theme underneath before sweeping
    let cancelled = false;
    const rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      Animated.timing(sweepOffset, {
        toValue: endOffset,
        duration: 750,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished && !cancelled) {
          setVisible(false);
        }
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [darkMode, startOffset, endOffset, sweepOffset]);

  if (!visible) return null;

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.container]}>
      <Animated.View
        style={[
          styles.sheet,
          {
            width: sheetSize,
            height: sheetSize,
            left: (width - sheetSize) / 2,
            top: (height - sheetSize) / 2,
            backgroundColor: outgoingColor,
            transform: [
              { rotate: '45deg' },
              { translateY: sweepOffset },
            ],
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    zIndex: 999,
  },
  sheet: {
    position: 'absolute',
  },
});
