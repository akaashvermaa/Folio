import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useDialogStore } from '../store/useDialogStore';
import { useDocumentStore } from '../store/useDocumentStore';
import { getTheme } from '../theme/colors';
import { SpringPressable } from './Motion';

/**
 * Unified, pure-monochrome custom dialog with native UI-thread spring entrance.
 */
export function AppDialog() {
  const current = useDialogStore((s) => s.current);
  const hide = useDialogStore((s) => s.hide);
  const darkMode = useDocumentStore((s) => s.darkMode);
  const theme = getTheme(darkMode);

  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.93)).current;

  useEffect(() => {
    if (current) {
      opacity.setValue(0);
      scale.setValue(0.93);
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
    }
  }, [current, opacity, scale]);

  if (!current) return null;

  const buttons = current.buttons ?? [{ text: 'OK' }];

  return (
    <Modal visible transparent animationType="none" onRequestClose={hide}>
      <Animated.View style={[styles.backdrop, { opacity }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={hide} />
        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: theme.surface,
              borderColor: theme.border,
              transform: [{ scale }],
            },
          ]}
        >
          <Text style={[styles.title, { color: theme.text }]}>{current.title}</Text>
          {Boolean(current.message) && (
            <Text style={[styles.message, { color: theme.textMuted }]}>
              {current.message}
            </Text>
          )}

          <View style={styles.btnRow}>
            {buttons.map((btn, idx) => {
              const isPrimary =
                btn.style === 'destructive' ||
                (btn.style !== 'cancel' && idx === buttons.length - 1);
              return (
                <SpringPressable
                  key={`${btn.text}-${idx}`}
                  scaleTo={0.95}
                  onPress={() => {
                    hide();
                    Promise.resolve(btn.onPress?.()).catch((err) => {
                      console.error('[Folio Dialog Action]', err);
                    });
                  }}
                  style={[
                    styles.btn,
                    {
                      backgroundColor: isPrimary ? theme.accent : theme.surfaceAlt,
                      borderColor: isPrimary ? theme.accent : theme.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: isPrimary ? theme.accentText : theme.text,
                      fontSize: 14,
                      fontWeight: '700',
                    }}
                  >
                    {btn.text}
                  </Text>
                </SpringPressable>
              );
            })}
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.68)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 26,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    gap: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  message: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  btn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
});
