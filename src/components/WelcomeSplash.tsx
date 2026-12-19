import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ThemeColors } from '../theme/colors';

interface Props {
  theme: ThemeColors;
  onFinish: () => void;
}

/**
 * Minimalist, pure-monochrome animated welcome intro for Folio.
 * Runs entirely on the native UI thread and unmounts completely once finished.
 */
export function WelcomeSplash({ theme, onFinish }: Props) {
  const dismissedRef = useRef(false);

  // Layered geometric folio sheets
  const sheetBackOpacity = useRef(new Animated.Value(0)).current;
  const sheetBackY = useRef(new Animated.Value(18)).current;
  const sheetBackRotate = useRef(new Animated.Value(0)).current;

  const sheetMidOpacity = useRef(new Animated.Value(0)).current;
  const sheetMidY = useRef(new Animated.Value(14)).current;
  const sheetMidRotate = useRef(new Animated.Value(0)).current;

  const sheetFrontOpacity = useRef(new Animated.Value(0)).current;
  const sheetFrontScale = useRef(new Animated.Value(0.86)).current;

  // Wordmark, hairline rule, and subtitle
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const titleY = useRef(new Animated.Value(12)).current;
  const ruleScaleX = useRef(new Animated.Value(0)).current;
  const subtitleOpacity = useRef(new Animated.Value(0)).current;

  // Exit transition
  const containerOpacity = useRef(new Animated.Value(1)).current;
  const containerScale = useRef(new Animated.Value(1)).current;

  const dismiss = () => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    Animated.parallel([
      Animated.timing(containerOpacity, {
        toValue: 0,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(containerScale, {
        toValue: 1.04,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start(() => {
      onFinish();
    });
  };

  useEffect(() => {
    const intro = Animated.sequence([
      // 1. Front folio card pops in crisply
      Animated.parallel([
        Animated.timing(sheetFrontOpacity, {
          toValue: 1,
          duration: 260,
          useNativeDriver: true,
        }),
        Animated.spring(sheetFrontScale, {
          toValue: 1,
          friction: 7,
          tension: 90,
          useNativeDriver: true,
        }),
      ]),

      // 2. Back & mid folio sheets fan out smoothly behind it
      Animated.parallel([
        Animated.timing(sheetMidOpacity, {
          toValue: 1,
          duration: 240,
          useNativeDriver: true,
        }),
        Animated.spring(sheetMidY, {
          toValue: 0,
          friction: 7,
          tension: 80,
          useNativeDriver: true,
        }),
        Animated.spring(sheetMidRotate, {
          toValue: 1,
          friction: 7,
          tension: 80,
          useNativeDriver: true,
        }),
        Animated.timing(sheetBackOpacity, {
          toValue: 1,
          duration: 280,
          useNativeDriver: true,
        }),
        Animated.spring(sheetBackY, {
          toValue: 0,
          friction: 7,
          tension: 70,
          useNativeDriver: true,
        }),
        Animated.spring(sheetBackRotate, {
          toValue: 1,
          friction: 7,
          tension: 70,
          useNativeDriver: true,
        }),
      ]),

      // 3. Wordmark + hairline rule + quiet tagline
      Animated.parallel([
        Animated.timing(titleOpacity, {
          toValue: 1,
          duration: 260,
          useNativeDriver: true,
        }),
        Animated.timing(titleY, {
          toValue: 0,
          duration: 260,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(ruleScaleX, {
          toValue: 1,
          duration: 320,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),

      Animated.timing(subtitleOpacity, {
        toValue: 1,
        duration: 240,
        useNativeDriver: true,
      }),

      Animated.delay(380),
    ]);

    intro.start(({ finished }) => {
      if (finished) dismiss();
    });

    return () => intro.stop();
  }, []);

  const midDeg = sheetMidRotate.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '-7deg'],
  });
  const backDeg = sheetBackRotate.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '7deg'],
  });

  return (
    <Animated.View
      style={[
        styles.overlay,
        {
          backgroundColor: theme.bg,
          opacity: containerOpacity,
          transform: [{ scale: containerScale }],
        },
      ]}
    >
      <Pressable style={styles.pressArea} onPress={dismiss}>
        {/* Minimalist stacked Folio mark */}
        <View style={styles.markWrap}>
          <Animated.View
            style={[
              styles.sheet,
              {
                borderColor: theme.border,
                backgroundColor: theme.surface,
                opacity: sheetBackOpacity,
                transform: [
                  { translateY: sheetBackY },
                  { translateX: 7 },
                  { rotate: backDeg },
                ],
              },
            ]}
          />
          <Animated.View
            style={[
              styles.sheet,
              {
                borderColor: theme.border,
                backgroundColor: theme.surfaceAlt,
                opacity: sheetMidOpacity,
                transform: [
                  { translateY: sheetMidY },
                  { translateX: -7 },
                  { rotate: midDeg },
                ],
              },
            ]}
          />
          <Animated.View
            style={[
              styles.sheet,
              styles.sheetFront,
              {
                borderColor: theme.text,
                backgroundColor: theme.bg,
                opacity: sheetFrontOpacity,
                transform: [{ scale: sheetFrontScale }],
              },
            ]}
          >
            <View style={[styles.lineLong, { backgroundColor: theme.text }]} />
            <View style={[styles.lineMed, { backgroundColor: theme.textMuted }]} />
            <View style={[styles.lineShort, { backgroundColor: theme.textMuted }]} />
          </Animated.View>
        </View>

        {/* Wordmark */}
        <Animated.Text
          style={[
            styles.wordmark,
            {
              color: theme.text,
              opacity: titleOpacity,
              transform: [{ translateY: titleY }],
            },
          ]}
        >
          Folio
        </Animated.Text>

        {/* Expanding hairline divider */}
        <Animated.View
          style={[
            styles.hairline,
            {
              backgroundColor: theme.border,
              transform: [{ scaleX: ruleScaleX }],
            },
          ]}
        />

        {/* Quiet subtitle */}
        <Animated.Text
          style={[
            styles.subtitle,
            { color: theme.textMuted, opacity: subtitleOpacity },
          ]}
        >
          Your files. Quietly organized.
        </Animated.Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
  },
  pressArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  markWrap: {
    width: 74,
    height: 86,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  sheet: {
    position: 'absolute',
    width: 54,
    height: 68,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  sheetFront: {
    paddingHorizontal: 10,
    paddingVertical: 14,
    justifyContent: 'center',
    gap: 7,
  },
  lineLong: {
    height: 2.5,
    width: '100%',
    borderRadius: 2,
  },
  lineMed: {
    height: 2,
    width: '74%',
    borderRadius: 2,
  },
  lineShort: {
    height: 2,
    width: '48%',
    borderRadius: 2,
  },
  wordmark: {
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  hairline: {
    width: 48,
    height: 1.5,
    marginVertical: 14,
  },
  subtitle: {
    fontSize: 13,
    fontWeight: '500',
    letterSpacing: 0.4,
  },
});
