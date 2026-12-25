// LERIVO bottom navigation — floating pill bar, raised glowing Speak
// orb in the centre, sliding lavender indicator, bouncing active icon.
// Animated (built-in) only; honours the in-app reduced-motion setting.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, View } from 'react-native';
import { Pressable } from './pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '../theme/ThemeContext';
import { useApp, useStrings } from '../state/AppContext';
import type { TabId } from '../navigation/routes';
import { AppText, Gradient, USE_NATIVE_DRIVER } from './ui';
import { t } from '../i18n/strings';

type TabDef = {
  id: TabId; icon: string; activeIcon: string;
  labelKey: 'tabHome' | 'tabLearn' | 'tabTutor' | 'tabProgress' | 'tabProfile';
};

/** Speak sits in the middle as the raised orb — it is the product. */
const TABS: TabDef[] = [
  { id: 'home', icon: 'home-outline', activeIcon: 'home', labelKey: 'tabHome' },
  { id: 'learn', icon: 'book-outline', activeIcon: 'book', labelKey: 'tabLearn' },
  { id: 'tutor', icon: 'mic-outline', activeIcon: 'mic', labelKey: 'tabTutor' },
  { id: 'progress', icon: 'stats-chart-outline', activeIcon: 'stats-chart', labelKey: 'tabProgress' },
  { id: 'profile', icon: 'person-outline', activeIcon: 'person', labelKey: 'tabProfile' },
];

const CENTER = 2;
const BAR_HEIGHT = 68;
const ORB = 62;

function usePulse(delay: number, reduced: boolean) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) { v.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(v, { toValue: 1, duration: 1500, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: USE_NATIVE_DRIVER }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v, delay, reduced]);
  return v;
}

function TabItem({ tab, active, badge, badgeLabel, onPress }: {
  tab: TabDef; active: boolean; badge?: React.ReactNode; badgeLabel?: string; onPress: () => void;
}) {
  const { theme } = useTheme();
  const { state } = useApp();
  const t = useStrings();
  const reduced = state.accessibility.reducedMotion;
  const bounce = useRef(new Animated.Value(0)).current;
  const wasActive = useRef(active);

  useEffect(() => {
    if (active && !wasActive.current && !reduced) {
      bounce.setValue(0);
      Animated.sequence([
        Animated.spring(bounce, { toValue: 1, friction: 4, tension: 220, useNativeDriver: USE_NATIVE_DRIVER }),
        Animated.spring(bounce, { toValue: 0, friction: 6, tension: 160, useNativeDriver: USE_NATIVE_DRIVER }),
      ]).start();
    }
    wasActive.current = active;
  }, [active, bounce, reduced]);

  const label = t(tab.labelKey);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityLabel={badgeLabel ? `${label}, ${badgeLabel}` : label}
      accessibilityState={{ selected: active }}
      style={({ pressed }) => ({
        flex: 1, alignItems: 'center', justifyContent: 'center',
        minHeight: BAR_HEIGHT, opacity: pressed ? 0.75 : 1,
      })}
    >
      <Animated.View style={{
        alignItems: 'center', justifyContent: 'center', gap: 3,
        transform: [
          { translateY: bounce.interpolate({ inputRange: [0, 1], outputRange: [0, -6] }) },
          { scale: bounce.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] }) },
        ],
      }}>
        <View>
          <Ionicons
            name={(active ? tab.activeIcon : tab.icon) as never}
            size={24}
            color={active ? theme.colors.violet : theme.colors.textTertiary}
          />
          {badge}
        </View>
        <AppText
          variant="caption"
          color={active ? 'primary' : 'tertiary'}
          style={{
            fontWeight: active ? '800' : '600', fontSize: 11.5, lineHeight: 14,
            opacity: active ? 1 : 0.85,
            transform: [{ scale: active ? 1.06 : 1 }],
          }}
        >
          {label}
        </AppText>
        <View style={{
          width: 5, height: 5, borderRadius: 3, marginTop: -1,
          backgroundColor: active ? theme.colors.coral : 'transparent',
        }} />
      </Animated.View>
    </Pressable>
  );
}

function SpeakOrb({ active, label, onPress }: {
  active: boolean; label: string; onPress: () => void;
}) {
  const { theme } = useTheme();
  const { state } = useApp();
  const reduced = state.accessibility.reducedMotion;
  const ring1 = usePulse(0, reduced);
  const ring2 = usePulse(750, reduced);
  const breathe = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(active ? 1 : 0)).current;

  useEffect(() => {
    if (reduced) { breathe.setValue(0.5); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(breathe, { toValue: 1, duration: 1600, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(breathe, { toValue: 0, duration: 1600, useNativeDriver: USE_NATIVE_DRIVER }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [breathe, reduced]);

  useEffect(() => {
    if (reduced) { pop.setValue(active ? 1 : 0); return; }
    Animated.spring(pop, {
      toValue: active ? 1 : 0, friction: 5, tension: 180, useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [active, pop, reduced]);

  const ring = (v: Animated.Value) => ({
    position: 'absolute' as const, width: ORB, height: ORB, borderRadius: ORB / 2,
    borderWidth: 2, borderColor: 'rgba(255,106,89,0.55)',
    backgroundColor: 'rgba(255,106,89,0.10)',
    opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }),
    transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.55] }) }],
  });

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      style={({ pressed }) => ({
        flex: 1, alignItems: 'center', justifyContent: 'center',
        minHeight: BAR_HEIGHT, opacity: pressed ? 0.85 : 1,
      })}
    >
      {/* No text label under the orb — the orb itself is the marker.
          It sits a little lower than before so the bar stays balanced
          without the label filling the space beneath it. */}
      <View style={{
        position: 'absolute', top: -18, alignItems: 'center', justifyContent: 'center',
        width: ORB, height: ORB,
      }}>
        <Animated.View pointerEvents="none" style={ring(ring1)} />
        <Animated.View pointerEvents="none" style={ring(ring2)} />
        <Animated.View style={{
          transform: [
            { scale: Animated.multiply(
              breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.045] }),
              pop.interpolate({ inputRange: [0, 1], outputRange: [1, 1.09] }),
            ) },
            { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) },
          ],
        }}>
          <Gradient
            colors={theme.gradients.hero}
            direction="diagonal"
            style={{
              width: ORB, height: ORB, borderRadius: ORB / 2,
              alignItems: 'center', justifyContent: 'center',
              borderWidth: 4, borderColor: theme.colors.surface,
              ...theme.shadows.glow,
            }}
          >
            {/* Clean white mic only — the old gloss ellipse behind it
                read as a grey smudge/scratch, and the waveform bars
                under it added clutter at this size. */}
            <Ionicons name="mic" size={30} color="#FFFFFF" />
          </Gradient>
        </Animated.View>
      </View>
    </Pressable>
  );
}

export function BottomNav({ activeTab, onSwitch }: {
  activeTab: TabId; onSwitch: (tab: TabId) => void;
}) {
  const { theme } = useTheme();
  const { state } = useApp();
  const t = useStrings();
  const insets = useSafeAreaInsets();
  const reduced = state.accessibility.reducedMotion;
  const [barWidth, setBarWidth] = useState(0);
  const activeIndex = Math.max(0, TABS.findIndex((tab) => tab.id === activeTab));
  const slide = useRef(new Animated.Value(activeIndex)).current;
  const indicatorOpacity = useRef(new Animated.Value(activeIndex === CENTER ? 0 : 1)).current;

  useEffect(() => {
    if (reduced) {
      slide.setValue(activeIndex);
      indicatorOpacity.setValue(activeIndex === CENTER ? 0 : 1);
      return;
    }
    Animated.parallel([
      Animated.spring(slide, {
        toValue: activeIndex, friction: 9, tension: 90, useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(indicatorOpacity, {
        toValue: activeIndex === CENTER ? 0 : 1, duration: 220, useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start();
  }, [activeIndex, slide, indicatorOpacity, reduced]);

  const tabWidth = barWidth / TABS.length;
  const unread = state.notifications.filter((n) => !n.read).length;
  const streak = state.progress.streakDays;

  const badgeFor = (id: TabId): React.ReactNode => {
    if (id === 'progress' && streak > 0) {
      return (
        <View style={{
          position: 'absolute', top: -7, right: -19, flexDirection: 'row',
          alignItems: 'center', gap: 1, paddingHorizontal: 5, paddingVertical: 1.5,
          borderRadius: 999, backgroundColor: theme.colors.coral,
          borderWidth: 1.5, borderColor: theme.colors.surface,
        }}>
          <Ionicons name="flame" size={9} color="#FFFFFF" />
          <AppText variant="caption" color="#FFFFFF"
            style={{ fontWeight: '800', fontSize: 10, lineHeight: 12 }}>
            {streak}d
          </AppText>
        </View>
      );
    }
    if (id === 'profile' && unread > 0) {
      return (
        <View style={{
          // QA32 R4: bell + count, so it cannot be mistaken for a
          // streak or a generic number on the Profile tab.
          position: 'absolute', top: -7, right: -20, flexDirection: 'row',
          alignItems: 'center', gap: 1, paddingHorizontal: 5, paddingVertical: 1.5,
          borderRadius: 999, backgroundColor: theme.colors.coral,
          borderWidth: 1.5, borderColor: theme.colors.surface,
        }}>
          <Ionicons name="notifications" size={9} color="#FFFFFF" />
          <AppText variant="caption" color="#FFFFFF"
            style={{ fontWeight: '800', fontSize: 10, lineHeight: 12 }}>
            {unread}
          </AppText>
        </View>
      );
    }
    return null;
  };

  return (
    <View style={{
      paddingHorizontal: 16, paddingTop: 19,
      paddingBottom: Math.max(insets.bottom, 10),
      backgroundColor: 'transparent',
    }}>
      <View
        onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
        style={{
          height: BAR_HEIGHT, borderRadius: 34,
          borderWidth: 1,
          borderColor: theme.mode === 'dark' ? 'rgba(167,139,250,0.35)' : 'rgba(221,214,254,0.9)',
          ...theme.shadows.floating,
        }}
      >
        <Gradient
          colors={theme.mode === 'dark'
            ? ['rgba(42,37,96,0.97)', 'rgba(30,26,69,0.97)']
            : ['rgba(255,255,255,0.96)', 'rgba(241,235,255,0.96)']}
          direction="vertical"
          style={{ flex: 1, borderRadius: 34, overflow: 'visible' }}
        >
          {/* top inner highlight — glass edge */}
          <View pointerEvents="none" style={{
            position: 'absolute', top: 1, left: 26, right: 26, height: 1.5,
            borderRadius: 999,
            backgroundColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.95)',
          }} />
          {barWidth > 0 ? (
            <Animated.View pointerEvents="none" style={{
              position: 'absolute', top: 8, bottom: 8, left: 0,
              width: tabWidth - 12, borderRadius: 999,
              backgroundColor: theme.colors.lavenderSoft,
              borderWidth: 1,
              borderColor: theme.mode === 'dark' ? 'rgba(167,139,250,0.30)' : 'rgba(221,214,254,0.75)',
              opacity: indicatorOpacity,
              transform: [{
                translateX: slide.interpolate({
                  inputRange: [0, TABS.length - 1],
                  outputRange: [6, 6 + tabWidth * (TABS.length - 1)],
                }),
              }],
            }} />
          ) : null}
          <View style={{ flex: 1, flexDirection: 'row' }}>
            {TABS.map((tab, i) => (i === CENTER ? (
              <SpeakOrb
                key={tab.id}
                active={activeTab === tab.id}
                label={t(tab.labelKey)}
                onPress={() => onSwitch(tab.id)}
              />
            ) : (
              <TabItem
                key={tab.id}
                tab={tab}
                active={activeTab === tab.id}
                badge={badgeFor(tab.id)}
                badgeLabel={tab.id === 'progress' && streak > 0 ? t('dayStreak040B', { v0: streak })
                  : tab.id === 'profile' && unread > 0 ? t('unreadNotifications', { v0: unread }) : undefined}
                onPress={() => onSwitch(tab.id)}
              />
            )))}
          </View>
        </Gradient>
      </View>
    </View>
  );
}
