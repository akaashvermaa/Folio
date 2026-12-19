import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LayoutGrid, Settings, Wrench } from 'lucide-react-native';
import { useDocumentStore } from '../../src/store/useDocumentStore';
import { getTheme } from '../../src/theme/colors';

const VISIBLE_TABS = [
  { name: 'index', href: '/(tabs)' as const, label: 'Folio', Icon: LayoutGrid },
  { name: 'tools', href: '/(tabs)/tools' as const, label: 'Tools', Icon: Wrench },
  { name: 'settings', href: '/(tabs)/settings' as const, label: 'Settings', Icon: Settings },
] as const;

function AnimatedTabBar({ state, navigation }: any) {
  const router = useRouter();
  const darkMode = useDocumentStore((s) => s.darkMode);
  const theme = getTheme(darkMode);
  const insets = useSafeAreaInsets();
  const [barWidth, setBarWidth] = useState(0);

  const activeRouteName = state?.routes?.[state?.index ?? 0]?.name ?? 'index';
  const activeIdx = Math.max(
    0,
    VISIBLE_TABS.findIndex((t) => t.name === activeRouteName)
  );

  const tabWidth = barWidth > 0 ? barWidth / VISIBLE_TABS.length : 0;
  const indicatorX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (tabWidth > 0) {
      Animated.spring(indicatorX, {
        toValue: activeIdx * tabWidth,
        speed: 28,
        bounciness: 5,
        useNativeDriver: true,
      }).start();
    }
  }, [activeIdx, tabWidth, indicatorX]);

  const onBarLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w !== barWidth) {
      setBarWidth(w);
      indicatorX.setValue(activeIdx * (w / VISIBLE_TABS.length));
    }
  };

  return (
    <View
      style={[
        styles.barOuter,
        {
          backgroundColor: theme.surface,
          borderTopColor: theme.border,
          paddingBottom: Math.max(insets.bottom, 8),
        },
      ]}
    >
      <View style={styles.barInner} onLayout={onBarLayout}>
        {tabWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.indicatorTrack,
              {
                width: tabWidth,
                transform: [{ translateX: indicatorX }],
              },
            ]}
          >
            <View
              style={[
                styles.indicatorPill,
                { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
              ]}
            />
          </Animated.View>
        )}

        {VISIBLE_TABS.map((tab, idx) => {
          const isFocused = idx === activeIdx;
          const color = isFocused ? theme.accent : theme.textMuted;
          const IconComponent = tab.Icon;

          return (
            <TabButton
              key={tab.name}
              label={tab.label}
              color={color}
              isFocused={isFocused}
              onPress={() => {
                if (isFocused) return;
                if (navigation?.navigate) {
                  const route = state?.routes?.find((r: any) => r.name === tab.name);
                  const event =
                    route && typeof navigation.emit === 'function'
                      ? navigation.emit({
                          type: 'tabPress',
                          target: route.key,
                          canPreventDefault: true,
                        })
                      : { defaultPrevented: false };
                  if (!event?.defaultPrevented) {
                    navigation.navigate(tab.name);
                  }
                } else {
                  router.navigate(tab.href);
                }
              }}
            >
              <IconComponent size={20} color={color} strokeWidth={isFocused ? 2.2 : 1.8} />
            </TabButton>
          );
        })}
      </View>
    </View>
  );
}

function TabButton({
  label,
  color,
  isFocused,
  onPress,
  children,
}: {
  label: string;
  color: string;
  isFocused: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  const scale = useRef(new Animated.Value(isFocused ? 1.06 : 1)).current;

  useEffect(() => {
    Animated.spring(scale, {
      toValue: isFocused ? 1.06 : 1,
      speed: 32,
      bounciness: 6,
      useNativeDriver: true,
    }).start();
  }, [isFocused, scale]);

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => {
        Animated.spring(scale, {
          toValue: 0.9,
          speed: 42,
          bounciness: 4,
          useNativeDriver: true,
        }).start();
      }}
      onPressOut={() => {
        Animated.spring(scale, {
          toValue: isFocused ? 1.06 : 1,
          speed: 32,
          bounciness: 6,
          useNativeDriver: true,
        }).start();
      }}
      style={styles.tabBtn}
    >
      <Animated.View style={[styles.tabContent, { transform: [{ scale }] }]}>
        {children}
        <Text
          style={[
            styles.tabLabel,
            { color, fontWeight: isFocused ? '700' : '500' },
          ]}
        >
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

const renderTabBar = (props: any) => <AnimatedTabBar {...props} />;

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={renderTabBar}
      screenOptions={{
        headerShown: false,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Folio' }} />
      <Tabs.Screen name="tools" options={{ title: 'Tools' }} />
      <Tabs.Screen name="collections" options={{ href: null }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  barOuter: {
    borderTopWidth: 1,
    paddingTop: 0,
  },
  barInner: {
    flexDirection: 'row',
    height: 60,
    position: 'relative',
  },
  indicatorTrack: {
    position: 'absolute',
    top: 7,
    bottom: 7,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  indicatorPill: {
    width: 78,
    height: '100%',
    borderRadius: 14,
    borderWidth: 1,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabContent: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabLabel: {
    fontSize: 11,
    letterSpacing: 0.1,
  },
});
