import React, { useEffect, useRef } from 'react';
import {
  Animated,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Pencil, Pin, Trash2 } from 'lucide-react-native';
import { ThemeColors } from '../theme/colors';

interface Props {
  itemKey?: string;
  children: React.ReactNode;
  theme: ThemeColors;
  isPinned: boolean;
  disabled?: boolean;
  onPin: () => void;
  onRename: () => void;
  onTrash: () => void;
}

const LEFT_OPEN_X = 76;
const RIGHT_OPEN_X = -142;

export function SwipeableDocRow({
  itemKey,
  children,
  theme,
  isPinned,
  disabled = false,
  onPin,
  onRename,
  onTrash,
}: Props) {
  const translateX = useRef(new Animated.Value(0)).current;
  const currentOffset = useRef(0);

  // Reset swipe offset when FlashList recycles this row for a different document
  useEffect(() => {
    currentOffset.current = 0;
    translateX.setValue(0);
  }, [itemKey, translateX]);

  const snapTo = (toValue: number) => {
    currentOffset.current = toValue;
    Animated.spring(translateX, {
      toValue,
      speed: 24,
      bounciness: 3,
      useNativeDriver: true,
    }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) =>
        !disabled &&
        Math.abs(gesture.dx) > 14 &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.6,
      onPanResponderMove: (_evt, gesture) => {
        const next = Math.max(
          RIGHT_OPEN_X - 16,
          Math.min(LEFT_OPEN_X + 16, currentOffset.current + gesture.dx)
        );
        translateX.setValue(next);
      },
      onPanResponderRelease: (_evt, gesture) => {
        const next = currentOffset.current + gesture.dx;
        if (next > 44) {
          snapTo(LEFT_OPEN_X);
        } else if (next < -64) {
          snapTo(RIGHT_OPEN_X);
        } else {
          snapTo(0);
        }
      },
      onPanResponderTerminate: () => {
        snapTo(0);
      },
    })
  ).current;

  if (disabled) {
    return <>{children}</>;
  }

  return (
    <View style={styles.container}>
      {/* Background revealed actions */}
      <View style={styles.actionsLayer} pointerEvents="box-none">
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            snapTo(0);
            onPin();
          }}
          style={[
            styles.actionBtn,
            { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
          ]}
        >
          <Pin
            size={15}
            color={theme.text}
            fill={isPinned ? theme.text : 'transparent'}
          />
          <Text style={[styles.actionLabel, { color: theme.text }]}>
            {isPinned ? 'Unpin' : 'Pin'}
          </Text>
        </TouchableOpacity>

        <View style={styles.rightGroup}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => {
              snapTo(0);
              onRename();
            }}
            style={[
              styles.actionBtn,
              { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
            ]}
          >
            <Pencil size={14} color={theme.text} />
            <Text style={[styles.actionLabel, { color: theme.text }]}>Rename</Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => {
              snapTo(0);
              onTrash();
            }}
            style={[
              styles.actionBtn,
              { backgroundColor: theme.accent, borderColor: theme.accent },
            ]}
          >
            <Trash2 size={14} color={theme.accentText} />
            <Text style={[styles.actionLabel, { color: theme.accentText }]}>
              Trash
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Foreground swipeable card */}
      <Animated.View
        {...panResponder.panHandlers}
        style={{ transform: [{ translateX }] }}
      >
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
  },
  actionsLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  rightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: '100%',
  },
  actionBtn: {
    width: 64,
    height: '100%',
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  actionLabel: {
    fontSize: 10,
    fontWeight: '700',
  },
});
