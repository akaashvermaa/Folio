import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RotateCcw, X } from 'lucide-react-native';
import { useToastStore } from '../store/useToastStore';
import { useDocumentStore } from '../store/useDocumentStore';
import { getTheme } from '../theme/colors';

export function UndoToast() {
  const current = useToastStore((s) => s.current);
  const dismiss = useToastStore((s) => s.dismiss);
  const darkMode = useDocumentStore((s) => s.darkMode);
  const theme = getTheme(darkMode);
  const insets = useSafeAreaInsets();

  const translateY = useRef(new Animated.Value(80)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!current) return;

    translateY.setValue(60);
    opacity.setValue(0);

    Animated.parallel([
      Animated.spring(translateY, {
        toValue: 0,
        speed: 22,
        bounciness: 5,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();

    const timer = setTimeout(() => {
      Animated.parallel([
        Animated.timing(translateY, {
          toValue: 50,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start(() => dismiss(current.id));
    }, current.durationMs ?? 4800);

    return () => clearTimeout(timer);
  }, [current, dismiss, opacity, translateY]);

  if (!current) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrapper, { bottom: Math.max(insets.bottom, 12) + 74 }]}
    >
      <Animated.View
        style={[
          styles.toast,
          {
            backgroundColor: theme.accent,
            borderColor: theme.border,
            opacity,
            transform: [{ translateY }],
          },
        ]}
      >
        <Text
          numberOfLines={2}
          style={[styles.message, { color: theme.accentText }]}
        >
          {current.message}
        </Text>
        {current.actionLabel && current.onAction && (
          <TouchableOpacity
            onPress={() => {
              const fn = current.onAction;
              dismiss(current.id);
              Promise.resolve(fn?.()).catch((err) => {
                console.error('[Folio Toast Action]', err);
              });
            }}
            style={[
              styles.actionBtn,
              {
                backgroundColor: theme.bg,
                borderColor: theme.border,
              },
            ]}
          >
            <RotateCcw size={12} color={theme.text} />
            <Text style={[styles.actionText, { color: theme.text }]}>
              {current.actionLabel}
            </Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          hitSlop={8}
          onPress={() => dismiss(current.id)}
          style={styles.closeBtn}
        >
          <X size={15} color={theme.accentText} />
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 90,
    alignItems: 'center',
  },
  toast: {
    width: '100%',
    maxWidth: 460,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  message: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  actionText: {
    fontSize: 12,
    fontWeight: '800',
  },
  closeBtn: {
    padding: 2,
    opacity: 0.8,
  },
});
