// LERIVO design system — high-fidelity playful premium.
// Reference board: indigo/violet/coral/peach/lavender on warm ivory,
// radius-28 soft depth, Plus Jakarta Sans display + Inter body, real
// LinearGradient surfaces, bundled 3D Leri illustrations, SVG orb /
// ring / area / radar charts. No vector mascot, no strip gradients.
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Image, Modal, Platform, ScrollView,
  StyleProp, StyleSheet, Switch, Text, TextInput, TextInputProps,
  TextStyle, View, ViewStyle,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, {
  Circle, Defs, Ellipse, G, Line, Path, Polygon, RadialGradient, Rect,
  Stop, LinearGradient as SvgLinearGradient, Text as SvgText,
} from 'react-native-svg';
import { Pressable, webColumnStyle } from './pressable';
import { useTheme } from '../theme/ThemeContext';
import { typography, TypographyVariant } from '../theme/tokens';
import { useApp } from '../state/AppContext';
import { DEMO_MODE } from '../data/config';
import { errorMessage } from '../data/errorCopy';
import { formatDateTime, pageBottomPadding, scrollAffordanceVisible, scrollHintPlacement } from '../domain/format';
import { t, tPhrase } from '../i18n/strings';
import {
  grantSpeechConsent, speakText, speechErrorInfo, speechSupport, stopSpeechPlayback,
  SpeechErrorInfo, SpeechFeature,
} from '../data/speech';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Native driver is unsupported on web (console warning); JS driver there. */
export const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/* ---------- Fonts (loaded in App.tsx via expo-font) ---------- */
export const FONT = {
  display: 'PlusJakartaSans_800ExtraBold',
  displayBold: 'PlusJakartaSans_700Bold',
  displaySemi: 'PlusJakartaSans_600SemiBold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemi: 'Inter_600SemiBold',
  bodyBold: 'Inter_700Bold',
  bodyExtra: 'Inter_800ExtraBold',
} as const;

/* ---------- Bundled 3D illustrations ---------- */
export type IllustrationVariant = 'coffee' | 'cloud' | 'celebrate' | 'cafe' | 'reading' | 'travel' | 'welcome';
export const brandIcon = require('../../assets/brand/lerivo-symbol.png');
export const illustrations: Record<IllustrationVariant, number> = {
  coffee: require('../../assets/illustrations/leri-coffee.webp'),
  cloud: require('../../assets/illustrations/leri-cloud.webp'),
  celebrate: require('../../assets/illustrations/leri-celebrate.webp'),
  cafe: require('../../assets/illustrations/cafe-lesson.webp'),
  reading: require('../../assets/illustrations/leri-reading.webp'),
  travel: require('../../assets/illustrations/leri-travel.webp'),
  welcome: require('../../assets/illustrations/leri-welcome.webp'),
};
/** Transparent mascot cutouts (background flood-filled out of the 3D
 *  renders) so Leri floats on the page instead of sitting in a hard
 *  rounded photo box. `cafe` stays a real photo. */
export const mascotCutouts: Partial<Record<IllustrationVariant, number>> = {
  coffee: require('../../assets/illustrations/leri-coffee-cutout.webp'),
  cloud: require('../../assets/illustrations/leri-cloud-cutout.webp'),
  celebrate: require('../../assets/illustrations/leri-celebrate-cutout.webp'),
  reading: require('../../assets/illustrations/leri-reading-cutout.webp'),
  travel: require('../../assets/illustrations/leri-travel-cutout.webp'),
  welcome: require('../../assets/illustrations/leri-welcome-cutout.webp'),
};
const illustrationLabel: Record<IllustrationVariant, string> = {
  coffee: 'Leri the penguin holding a coffee, speech bubbles around',
  cloud: 'Leri the penguin sitting on a fluffy cloud',
  celebrate: 'Leri the penguin with headphones and a gold trophy',
  cafe: 'Café table with latte art and a croissant',
  reading: 'Leri the penguin reading a big storybook',
  travel: 'Leri the penguin with a coral suitcase and a tiny airplane',
  welcome: 'Leri the penguin waving hello, violet hood and coral scarf',
};

/**
 * Real 3D illustration (bundled asset). Mascot variants render the
 * transparent cutout with no box, border or hard crop — Leri blends
 * into the page like on the reference board. `cafe` is a photo and
 * keeps its rounded frame. `size` is the height.
 */
export function Illustration({ variant = 'cloud', size = 96, width, height, radius = 22, bubble, style }: {
  variant?: IllustrationVariant; size?: number; width?: number; height?: number;
  radius?: number; bubble?: boolean | string; style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const h = height ?? size;
  const w = width ?? Math.round(h * 1.28);
  const cutout = mascotCutouts[variant];
  if (!cutout) {
    return (
      <View accessible accessibilityLabel={tPhrase(illustrationLabel[variant])}
        style={[{ width: w, height: h, borderRadius: radius, ...theme.shadows.floating }, style]}>
        <Image source={illustrations[variant]} resizeMode="cover"
          style={{ width: '100%', height: '100%', borderRadius: radius }} />
      </View>
    );
  }
  return (
    <View accessible accessibilityLabel={tPhrase(illustrationLabel[variant])}
      style={[{ width: w, height: h }, style]}>
      {h >= 150 ? (
        <View pointerEvents="none" style={{
          position: 'absolute', bottom: 2, alignSelf: 'center', width: '62%', height: 16,
          borderRadius: 99, backgroundColor: 'rgba(76,42,158,0.16)',
        }} />
      ) : null}
      <Image source={cutout} resizeMode="contain"
        style={{ width: '100%', height: '100%' }} />
      {typeof bubble === 'string' ? (
        <View style={{
          position: 'absolute', top: w < 130 ? -14 : -4, right: w < 130 ? -8 : -2, backgroundColor: theme.colors.surface,
          borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4,
          borderWidth: 1, borderColor: theme.colors.border, ...theme.shadows.soft,
        }}>
          <Text style={{ color: theme.colors.primary, fontFamily: FONT.display, fontSize: 11 }}>{bubble}</Text>
        </View>
      ) : null}
    </View>
  );
}

/* ---------- Living motion primitives (Animated, reduced-motion aware) ---------- */
function useLoop(duration: number, delay = 0) {
  const { state } = useApp();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (state.accessibility.reducedMotion) { v.setValue(0.5); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(v, { toValue: 1, duration, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(v, { toValue: 0, duration, useNativeDriver: USE_NATIVE_DRIVER }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v, duration, delay, state.accessibility.reducedMotion]);
  return v;
}

/** Gentle up-down float with a hint of sway — mascot / hero life. */
export function Floaty({ children, amount = 7, duration = 1600, delay = 0, sway = 0, style }: React.PropsWithChildren<{
  amount?: number; duration?: number; delay?: number; sway?: number; style?: StyleProp<ViewStyle>;
}>) {
  const v = useLoop(duration, delay);
  return (
    <Animated.View style={[style, {
      transform: [
        { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -amount] }) },
        { rotate: v.interpolate({ inputRange: [0, 1], outputRange: [`${-sway}deg`, `${sway}deg`] }) },
      ],
    }]}>{children}</Animated.View>
  );
}

/** Staggered entrance: rise + fade + soft scale, springy. */
export function RiseIn({ children, delay = 0, style }: React.PropsWithChildren<{
  delay?: number; style?: StyleProp<ViewStyle>;
}>) {
  const { state } = useApp();
  const v = useRef(new Animated.Value(state.accessibility.reducedMotion ? 1 : 0)).current;
  useEffect(() => {
    if (state.accessibility.reducedMotion) { v.setValue(1); return; }
    const anim = Animated.spring(v, {
      toValue: 1, delay, friction: 7, tension: 55, useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [v, delay, state.accessibility.reducedMotion]);
  return (
    <Animated.View style={[style, {
      opacity: v.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] }),
      transform: [
        { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [26, 0] }) },
        { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
      ],
    }]}>{children}</Animated.View>
  );
}

/** Expanding pulse rings behind the "you are here" node. */
export function PulseHalo({ size, color = '255,122,89' }: { size: number; color?: string }) {
  const rings = [useLoop(1300, 0), useLoop(1300, 650)];
  return (
    <>
      {rings.map((v, i) => (
        <Animated.View key={i} pointerEvents="none" style={{
          position: 'absolute', left: -6, top: -6, width: size + 12, height: size + 12,
          borderRadius: (size + 12) / 2, borderWidth: 2.5,
          borderColor: `rgba(${color},0.55)`, backgroundColor: `rgba(${color},0.10)`,
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.85, 0] }),
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] }) }],
        }} />
      ))}
    </>
  );
}

/** Twinkling sparkle / swaying leaf wrapper. */
export function Twinkle({ children, delay = 0, style }: React.PropsWithChildren<{
  delay?: number; style?: StyleProp<ViewStyle>;
}>) {
  const v = useLoop(900, delay);
  return (
    <Animated.View pointerEvents="none" style={[style, {
      opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }),
      transform: [
        { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.15] }) },
        { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['-8deg', '10deg'] }) },
      ],
    }]}>{children}</Animated.View>
  );
}

/* ---------- Colour helpers ---------- */
const hexToRgb = (hex: string): [number, number, number] => {
  const rgb = hex.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
};
export const mixColor = (a: string, b: string, t: number): string => {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const c = (x: number, y: number) => Math.round(x + (y - x) * t);
  return `rgb(${c(r1, r2)},${c(g1, g2)},${c(b1, b2)})`;
};
export const gradientColorAt = (colors: string[], t: number): string => {
  if (colors.length === 1) return colors[0];
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (colors.length - 1);
  const i = Math.min(colors.length - 2, Math.floor(scaled));
  return mixColor(colors[i], colors[i + 1], scaled - i);
};

/** Real gradient surface (expo-linear-gradient). */
export function Gradient({ colors, direction = 'horizontal', style, children, pointerEvents, decor = false, locations, accessibilityLiveRegion }: React.PropsWithChildren<{
  colors: string[]; direction?: 'horizontal' | 'vertical' | 'diagonal';
  style?: StyleProp<ViewStyle>; pointerEvents?: 'none' | 'auto'; decor?: boolean;
  locations?: number[]; accessibilityLiveRegion?: 'none' | 'polite' | 'assertive';
}>) {
  const stops = (colors.length >= 2 ? colors : [colors[0], colors[0]]) as [string, string, ...string[]];
  const start = { x: 0, y: 0 };
  const end = direction === 'vertical' ? { x: 0, y: 1 }
    : direction === 'diagonal' ? { x: 1, y: 1 } : { x: 1, y: 0 };
  return (
    <LinearGradient colors={stops} locations={locations as never} start={start} end={end}
      pointerEvents={pointerEvents} accessibilityLiveRegion={accessibilityLiveRegion}
      style={[{ overflow: 'hidden' }, style]}>
      {decor ? (
        <>
          <View pointerEvents="none" style={{ position: 'absolute', width: 190, height: 190, borderRadius: 95, right: -70, top: -90, backgroundColor: 'rgba(255,255,255,0.16)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', width: 150, height: 150, borderRadius: 75, right: -40, bottom: -80, backgroundColor: 'rgba(255,77,61,0.28)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', width: 110, height: 110, borderRadius: 55, borderWidth: 18, borderColor: 'rgba(255,255,255,0.13)', left: -44, bottom: -52 }} />
          <Ionicons pointerEvents="none" name="sparkles" size={18} color="rgba(255,255,255,0.8)"
            style={{ position: 'absolute', top: 16, right: 20 }} />
          <Ionicons pointerEvents="none" name="sparkles" size={12} color="rgba(255,181,158,0.9)"
            style={{ position: 'absolute', bottom: 20, right: 64 }} />
        </>
      ) : null}
      {children}
    </LinearGradient>
  );
}

/** Pastel tile palette (bg + saturated icon colour + gradient), cycled by key. */
export function pastelPair(key: string): { bg: string; fg: string; grad: [string, string] } {
  const { theme } = useTheme();
  const pairs: { bg: string; fg: string; grad: [string, string] }[] = [
    { bg: theme.colors.lavenderSoft, fg: theme.colors.violet, grad: [theme.colors.lavenderSoft, theme.colors.lavender] },
    { bg: theme.colors.coralSoft, fg: theme.colors.coral, grad: [theme.colors.peachSoft, theme.colors.coralSoft] },
    { bg: theme.colors.goldSoft, fg: theme.colors.gold, grad: [theme.colors.goldSoft, theme.colors.peachSoft] },
    { bg: theme.colors.mintSoft, fg: theme.colors.mint, grad: [theme.colors.mintSoft, theme.colors.skySoft] },
    { bg: theme.colors.skySoft, fg: theme.colors.sky, grad: [theme.colors.skySoft, theme.colors.lavenderSoft] },
    { bg: theme.colors.pinkSoft, fg: theme.colors.pink, grad: [theme.colors.pinkSoft, theme.colors.coralSoft] },
    { bg: theme.colors.peachSoft, fg: theme.mode === 'dark' ? '#FFB59E' : '#B54708', grad: [theme.colors.peachSoft, theme.colors.coralSoft] },
    { bg: theme.colors.infoSoft, fg: theme.colors.indigo, grad: [theme.colors.infoSoft, theme.colors.lavenderSoft] },
  ];
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return pairs[hash % pairs.length];
}

/** Layered pastel icon tile: gradient, inner white disc, gloss highlight. */
export function IconTile({ icon, size = 48, toneKey, radius }: {
  icon: IconName; size?: number; toneKey?: string; radius?: number;
}) {
  const { theme } = useTheme();
  const pair = pastelPair(toneKey ?? icon);
  const r = radius ?? size * 0.36;
  return (
    <Gradient colors={pair.grad} direction="diagonal"
      style={{
        width: size, height: size, borderRadius: r, alignItems: 'center', justifyContent: 'center',
        borderWidth: 1, borderColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.75)', ...theme.shadows.soft,
      }}>
      <View style={{
        position: 'absolute', top: size * 0.07, left: size * 0.1, width: size * 0.42, height: size * 0.2,
        borderRadius: 99, backgroundColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.65)', transform: [{ rotate: '-18deg' }],
      }} />
      <View style={{
        width: size * 0.72, height: size * 0.72, borderRadius: size * 0.26,
        backgroundColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.13)' : 'rgba(255,255,255,0.55)', alignItems: 'center', justifyContent: 'center',
      }}>
        <Ionicons name={icon} size={size * 0.46} color={pair.fg} />
      </View>
    </Gradient>
  );
}

/* ---------- Text ---------- */
const displayVariants: TypographyVariant[] = ['display', 'h1', 'h2', 'h3', 'h4', 'metric', 'label', 'button'];
export function AppText({ children, variant = 'body', color, style, numberOfLines, accessibilityLabel, accessibilityLiveRegion, accessibilityRole }: React.PropsWithChildren<{
  variant?: TypographyVariant; color?: string; style?: StyleProp<TextStyle>; numberOfLines?: number; accessibilityLabel?: string;
  accessibilityLiveRegion?: 'none' | 'polite' | 'assertive';
  accessibilityRole?: 'header' | 'text' | 'none';
}>) {
  const { theme } = useTheme();
  const { state } = useApp();
  const t = typography[variant];
  const scale = state.accessibility.textScale;
  const flat = StyleSheet.flatten(style) as TextStyle | undefined;
  const weight = flat?.fontWeight ?? t.weight;
  const family = flat?.fontFamily ?? (displayVariants.includes(variant)
    ? (weight === '600' ? FONT.displaySemi : weight === '700' ? FONT.displayBold : FONT.display)
    : weight === '800' ? FONT.bodyExtra
    : weight === '700' ? FONT.bodyBold
    : weight === '600' ? FONT.bodySemi
    : weight === '400' ? FONT.body : FONT.bodyMedium);
  const resolved = color === 'secondary' ? theme.colors.textSecondary
    : color === 'tertiary' ? theme.colors.textTertiary
    : color === 'primary' ? theme.colors.primary
    : color === 'coral' ? theme.colors.coral
    : color === 'success' ? theme.colors.success
    : color === 'danger' ? theme.colors.danger
    : color === 'warning' ? theme.colors.warning
    : color || theme.colors.textPrimary;
  return (
    <Text
      numberOfLines={numberOfLines}
      accessibilityLabel={accessibilityLabel}
      accessibilityLiveRegion={accessibilityLiveRegion}
      accessibilityRole={accessibilityRole}
      style={[{
        color: resolved, fontFamily: family, letterSpacing: t.tracking,
      }, style, {
        // textScale applies over inline fontSize too (audit M-15):
        // an inline size is a base size, not an opt-out.
        fontSize: (typeof flat?.fontSize === 'number' ? flat.fontSize : t.size) * scale,
        lineHeight: (typeof flat?.lineHeight === 'number' ? flat.lineHeight : t.lineHeight) * scale,
      }]}
    >{children}</Text>
  );
}

export function SpeechBubble({ text, tone = 'light' }: { text: string; tone?: 'light' | 'gradient' }) {
  const { theme } = useTheme();
  if (tone === 'gradient') {
    return (
      <Gradient colors={theme.gradients.primary} direction="diagonal"
        style={{ borderRadius: 22, borderBottomLeftRadius: 6, padding: 15, alignSelf: 'flex-start', maxWidth: '92%', ...theme.shadows.button }}>
        <AppText color="#FFFFFF" variant="bodyMedium">{text}</AppText>
      </Gradient>
    );
  }
  return (
    <View style={{
      backgroundColor: theme.colors.surface, borderRadius: 22, borderBottomLeftRadius: 6,
      padding: 15, alignSelf: 'flex-start', maxWidth: '92%', flexShrink: 1,
      borderWidth: 1, borderColor: theme.colors.border, ...theme.shadows.soft,
    }}>
      <AppText variant="bodyMedium">{text}</AppText>
    </View>
  );
}

/** Official LERIVO brand identity (chosen by Juragan):
 *  ICON = mascot reference 1: Leri the penguin in a violet hood
 *  and coral scarf wearing a headset with microphone, winking and
 *  giving a thumbs up, on a violet -> magenta -> coral gradient
 *  squircle. Extracted as-is from the approved reference
 *  (assets/brand/lerivo-mascot-icon-source.webp); the extracted
 *  artwork itself is used everywhere (lerivo-symbol.png;
 *  app/adaptive/splash/favicon derived from the same extraction)
 *  so splash/onboarding/auth match the app icon exactly.
 *  WORDMARK = chunky rounded 3D letters, gradient flowing violet
 *  -> magenta -> coral, O a gradient speech bubble with white
 *  waveform; tagline violet. */
export function BrandSymbol({ size = 56 }: { size?: number }) {
  return (
    <Image
      source={brandIcon}
      accessibilityRole="image"
      accessibilityLabel={t('lERIVOLogo')}
      resizeMode="contain"
      style={{ width: size, height: size }}
    />
  );
}

/** Wordmark extracted directly from Juragan's reference board
 *  (assets/brand/lerivo-wordmark-reference.jpeg): chunky rounded 3D
 *  clay letters L-E-R-I-V on one baseline at uniform cap height, the
 *  O a speech bubble of exactly the same height sitting on the same
 *  baseline (tail just below it), tight consistent spacing, one
 *  continuous violet → magenta → pink → coral gradient across the
 *  whole word, gloss on the top edges, soft shadow beneath, sparkle
 *  at the O's top right. Background keyed out by flood fill so the
 *  white waveform and gloss survive; R counter cleared. onDark uses
 *  the reference On Dark treatment (LERI white, V + O gradient)
 *  recolored from the same extraction, so both variants share the
 *  identical aligned geometry. Aspect 1490x423. */
const wordmarkLight = require('../../assets/brand/lerivo-wordmark.png');
const wordmarkDark = require('../../assets/brand/lerivo-wordmark-dark.png');

export function Wordmark({ size = 30, onDark = false }: { size?: number; onDark?: boolean }) {
  const width = size * 4.5;
  return (
    <Image
      source={onDark ? wordmarkDark : wordmarkLight}
      accessibilityRole="image"
      accessibilityLabel="LERIVO"
      resizeMode="contain"
      style={{ width, height: width * (423 / 1490) }}
    />
  );
}

/** Violet tagline under the chunky wordmark (soft lavender-white on
 *  dark, like the reference On Dark panel). */
export function Tagline({ size = 15, onDark = false }: { size?: number; onDark?: boolean }) {
  return (
    <Text accessibilityLabel={t('yourVoiceYourGrowth')} style={{
      fontFamily: FONT.displaySemi, fontSize: size, lineHeight: size * 1.3,
      color: onDark ? '#EDE9FE' : '#8B5CF6',
    }}>{t('yourVoiceYourGrowth')}</Text>
  );
}

export function LogoMark({ size = 56, wordmark = false, onDark = false }:
  { size?: number; wordmark?: boolean; onDark?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Math.max(8, size * 0.22) }}>
      <BrandSymbol size={size} />
      {wordmark ? (
        <View style={{ gap: 1 }}>
          <Wordmark size={size * 0.52} onDark={onDark} />
          <Tagline size={Math.max(11, size * 0.26)} onDark={onDark} />
        </View>
      ) : null}
    </View>
  );
}

/** Decorative pastel blobs/dots/sparkles behind every screen (never flat). */
export function DecorBlobs({ dark = false }: { dark?: boolean }) {
  const { theme } = useTheme();
  const isDark = dark || theme.mode === 'dark';
  const a = isDark ? 'rgba(124,58,237,0.16)' : 'rgba(221,214,254,0.42)';
  const b = isDark ? 'rgba(255,77,61,0.14)' : 'rgba(255,213,196,0.45)';
  const c = isDark ? 'rgba(236,72,153,0.12)' : 'rgba(253,231,243,0.5)';
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', width: 320, height: 320, borderRadius: 160, backgroundColor: a, top: -170, right: -120 }} />
      <View style={{ position: 'absolute', width: 220, height: 220, borderRadius: 110, backgroundColor: b, top: 200, left: -140 }} />
      <View style={{ position: 'absolute', width: 280, height: 280, borderRadius: 140, backgroundColor: c, bottom: -150, right: -100 }} />
      <View style={{ position: 'absolute', width: 96, height: 96, borderRadius: 48, borderWidth: 16, borderColor: a, top: 110, left: -48 }} />
      <Ionicons name="sparkles" size={16} color={isDark ? 'rgba(255,181,158,0.8)' : 'rgba(236,72,153,0.45)'}
        style={{ position: 'absolute', top: 72, right: 30 }} />
      <Ionicons name="sparkles" size={11} color={isDark ? 'rgba(167,139,250,0.55)' : 'rgba(124,58,237,0.35)'}
        style={{ position: 'absolute', top: 118, right: 64 }} />
    </View>
  );
}

/* ---------- Layout ---------- */
export function Screen({ children, style, dark = false }: React.PropsWithChildren<{
  style?: StyleProp<ViewStyle>; dark?: boolean;
}>) {
  const { theme } = useTheme();
  if (dark) {
    return (
      <Gradient colors={['#120E33', '#1E1460', '#3B1470', '#5B21B6']} direction="diagonal" decor
        style={[{ flex: 1 }, style]}>
        <DecorBlobs dark />
        {children}
      </Gradient>
    );
  }
  return (
    <Gradient
      colors={theme.mode === 'dark' ? ['#141033', '#100D2B', '#1E1A45'] : ['#FFFBF4', '#FFF6EC', '#F6EFFF']}
      direction="diagonal" style={[{ flex: 1 }, style]}>
      <DecorBlobs />
      {children}
    </Gradient>
  );
}

export function Page({ children, footer, scroll = true, dark = false, gap = 15 }: React.PropsWithChildren<{
  footer?: React.ReactNode; scroll?: boolean; dark?: boolean; gap?: number;
}>) {
  const { theme } = useTheme();
  // DT1 (QA29+QA32): bottom padding clears sticky footer + floating
  // bottom nav so the last card can scroll fully into view, and a
  // "Scroll for more" chevron disc marks a fold-cut card as scrollable
  // content, not a broken layout. It hides at the bottom.
  const [metrics, setMetrics] = useState({ content: 0, viewport: 0, offset: 0 });
  const [footerHeight, setFooterHeight] = useState(0);
  const showScrollHint = scroll && scrollAffordanceVisible({
    contentHeight: metrics.content, viewportHeight: metrics.viewport, offsetY: metrics.offset,
  });
  const content = (
    <View style={[{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: pageBottomPadding(Boolean(footer), true), gap },
      scroll ? undefined : { flex: 1, paddingBottom: 10 }]}>{children}</View>
  );
  return (
    <Screen dark={dark}>
      {scroll ? (
        <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          scrollEventThrottle={64}
          onLayout={(e) => setMetrics((m) => ({ ...m, viewport: e.nativeEvent.layout.height }))}
          onContentSizeChange={(_w, h) => setMetrics((m) => ({ ...m, content: h }))}
          onScroll={(e) => setMetrics((m) => ({ ...m, offset: e.nativeEvent.contentOffset.y }))}>
          {content}
        </ScrollView>
      ) : <View style={{ flex: 1 }}>{content}</View>}
      {showScrollHint ? (
        // Audit 69 M5: a soft bottom fade + small chevron marks more
        // content below (peek), instead of a floating disc that sat
        // on top of CTAs/cards. It ends above the sticky footer, is
        // pointer-transparent, and is hidden from screen readers.
        <View pointerEvents="none" accessible={false}
          accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{
            position: 'absolute', zIndex: 15, left: 0, right: 0,
            bottom: scrollHintPlacement(footerHeight).bottom,
            height: scrollHintPlacement(footerHeight).height,
            alignItems: 'center', justifyContent: 'flex-end',
          }}>
          <Gradient pointerEvents="none" direction="vertical"
            colors={dark || theme.mode === 'dark'
              ? ['rgba(16,13,43,0)', 'rgba(16,13,43,0.88)']
              : ['rgba(255,248,240,0)', 'rgba(255,248,240,0.94)']}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
          <Ionicons name="chevron-down" size={18}
            color={dark || theme.mode === 'dark' ? '#C9C2E8' : theme.colors.violet}
            style={{ marginBottom: 3, opacity: 0.75 }} />
        </View>
      ) : null}
      {footer ? (
        <View onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)} style={{
          paddingHorizontal: 20, paddingTop: 10, paddingBottom: 11, gap: 8,
          backgroundColor: dark ? 'rgba(20,15,54,0.96)' : theme.colors.surface,
          borderTopLeftRadius: 28, borderTopRightRadius: 28,
          borderTopWidth: 1, borderColor: dark ? 'rgba(167,139,250,0.25)' : theme.colors.border,
          ...theme.shadows.floating,
        }}>
          {footer}
        </View>
      ) : null}
    </Screen>
  );
}

export function ScreenHeader({ title, subtitle, onBack, right, dark = false }: {
  title: string; subtitle?: string; onBack?: () => void; right?: React.ReactNode;
  /** Accepted for call-site compatibility; not rendered — headers stay label-light. */
  eyebrow?: string; dark?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 }}>
      {onBack ? (
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={t('goBack')}
          style={({ pressed }) => ({
            width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
            backgroundColor: dark ? 'rgba(255,255,255,0.14)' : theme.colors.surface,
            borderWidth: 1, borderColor: dark ? 'rgba(255,255,255,0.2)' : theme.colors.border,
            opacity: pressed ? 0.8 : 1, ...theme.shadows.soft,
          })}>
          <Ionicons name="chevron-back" size={22} color={dark ? '#FFFFFF' : theme.colors.textPrimary} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1, gap: 1 }}>
        {/* Title wraps instead of truncating: numberOfLines={1} cut
            "What would you like to achieve?" to "…ach…" on a real
            phone width. Long titles shrink a step and wrap. */}
        <AppText variant="h2" accessibilityRole="header" color={dark ? '#FFFFFF' : undefined} numberOfLines={2}
          style={title.length > 28 ? { fontSize: 20, lineHeight: 25 }
            : title.length >= 13 ? { fontSize: 21, lineHeight: 26 } : undefined}>{title}</AppText>
        {subtitle ? <AppText color={dark ? '#C9C2E8' : 'secondary'}>{subtitle}</AppText> : null}
      </View>
      {right}
    </View>
  );
}

export function SectionHeader({ title, actionLabel, onAction, dark = false }: {
  title: string; actionLabel?: string; onAction?: () => void; dark?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 }}>
        <Gradient colors={theme.gradients.coral} direction="vertical" style={{ width: 9, height: 24, borderRadius: 5 }} />
        <AppText variant="h3" accessibilityRole="header" color={dark ? '#FFFFFF' : undefined}>{title}</AppText>
      </View>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={actionLabel}
          style={({ pressed }) => ({
            minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999,
            backgroundColor: dark ? 'rgba(255,255,255,0.14)' : theme.colors.lavenderSoft,
            opacity: pressed ? 0.8 : 1,
          })}>
          <AppText variant="bodyMedium" color={dark ? '#FFFFFF' : 'primary'}>{actionLabel}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

/* ---------- Buttons ---------- */
export function Button({ title, onPress, variant = 'primary', size = 'large', disabled = false, loading = false, icon, style }: {
  title: string; onPress: () => void;
  variant?: 'primary' | 'secondary' | 'tertiary' | 'destructive' | 'destructiveGhost' | 'white';
  size?: 'large' | 'medium' | 'small';
  disabled?: boolean; loading?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const { state } = useApp();
  const height = size === 'large' ? 58 : size === 'medium' ? 50 : 44;
  // Disabled primary/destructive drops the gradient entirely and uses
  // the calm lavender surface below — white on a 45%-opacity gradient
  // was ~2.1:1 (audit 69 M6). Violet on lavenderSoft is 4.9:1 light /
  // 4.8:1 dark.
  const gradient = disabled ? null
    : variant === 'primary' ? ['#4F46E5', '#7C3AED', '#C026D3', '#D92D20']
    : variant === 'destructive' ? theme.gradients.coral : null;
  const fg = disabled ? theme.colors.primary
    : variant === 'primary' || variant === 'destructive' ? '#FFFFFF'
    : variant === 'white' ? '#6D28D9'
    : variant === 'destructiveGhost' ? theme.colors.danger : theme.colors.primary;
  const inner = (
    <View style={{
      minHeight: height, alignItems: 'center', justifyContent: 'center',
      paddingHorizontal: 22, flexDirection: 'row', gap: 8,
    }}>
      {gradient ? (
        <View pointerEvents="none" style={{
          position: 'absolute', top: 3, left: 18, right: 18, height: height * 0.42,
          borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.18)',
        }} />
      ) : null}
      {loading ? <ActivityIndicator color={fg} /> : (
        <>
          {icon ? <Ionicons name={icon} size={19} color={fg} /> : null}
          <Text style={{ color: fg, fontFamily: FONT.display, fontSize: (size === 'small' ? 13 : 15) * state.accessibility.textScale, textAlign: 'center' }}>{title}</Text>
          {variant === 'primary' && size === 'large' && !icon
            ? <Ionicons name="arrow-forward" size={17} color={fg} /> : null}
        </>
      )}
    </View>
  );
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading} onPress={onPress}
      style={({ pressed }) => [{
        borderRadius: 999, opacity: pressed && !disabled ? 0.9 : 1,
        transform: [{ scale: pressed && !disabled ? 0.985 : 1 }],
      }, style]}
    >
      {gradient ? (
        <Gradient colors={gradient} direction="diagonal"
          style={{ borderRadius: 999, ...theme.shadows.button }}>{inner}</Gradient>
      ) : (
        <View style={{
          borderRadius: 999,
          // QA29 DR5: disabled = calm lavender surface with readable
          // text and a real border, never a washed-out ghost.
          backgroundColor: disabled ? theme.colors.lavenderSoft
            : variant === 'tertiary' || variant === 'destructiveGhost' ? 'transparent'
            : variant === 'white' ? '#EDE9FE' : theme.colors.surface,
          borderWidth: !disabled && (variant === 'tertiary' || variant === 'destructiveGhost') ? 0 : 1.5,
          borderColor: disabled ? theme.colors.borderControl : theme.colors.borderStrong,
          ...(variant === 'tertiary' || variant === 'destructiveGhost' ? {} : theme.shadows.floating),
        }}>{inner}</View>
      )}
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, badge, tone = 'surface' }: {
  icon: IconName; label: string; onPress: () => void; badge?: number;
  tone?: 'surface' | 'soft' | 'danger' | 'dark';
}) {
  const { theme } = useTheme();
  const bg = tone === 'soft' ? theme.colors.lavenderSoft
    : tone === 'danger' ? theme.colors.coralSoft
    : tone === 'dark' ? 'rgba(255,255,255,0.14)' : theme.colors.surface;
  const fg = tone === 'danger' ? theme.colors.coral
    : tone === 'dark' ? '#FFFFFF' : theme.colors.textPrimary;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => ({
        width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
        backgroundColor: bg, borderWidth: 1, borderColor: theme.colors.border,
        opacity: pressed ? 0.8 : 1, ...theme.shadows.soft,
      })}>
      <Ionicons name={icon} size={21} color={fg} />
      {badge ? (
        <View style={{
          position: 'absolute', top: -3, right: -3, minWidth: 20, height: 20, borderRadius: 10,
          backgroundColor: '#D92D20', alignItems: 'center', justifyContent: 'center',
          paddingHorizontal: 4, borderWidth: 2, borderColor: theme.colors.canvas,
        }}>
          <Text style={{ color: '#fff', fontSize: 11, fontFamily: FONT.display }}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/* ---------- Cards & hero ---------- */
export function Card({ children, style, onPress, accessibilityLabel, tone = 'surface' }: React.PropsWithChildren<{
  style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string;
  tone?: 'surface' | 'soft' | 'deep' | 'peach' | 'hero';
}>) {
  const { theme } = useTheme();
  const base: ViewStyle = { borderRadius: 28, padding: 18, gap: 11, overflow: 'hidden' };
  let inner: React.ReactNode;
  if (tone === 'deep' || tone === 'hero') {
    inner = (
      <Gradient colors={tone === 'hero' ? theme.gradients.hero : theme.gradients.navy} direction="diagonal" decor
        style={[base, theme.shadows.floating, style]}>{children}</Gradient>
    );
  } else if (tone === 'soft' || tone === 'peach') {
    inner = (
      <Gradient colors={tone === 'peach'
        ? (theme.mode === 'dark' ? ['#3B2A63', '#4E2A52'] : [theme.colors.peachSoft, theme.colors.pinkSoft])
        : theme.gradients.soft}
        direction="diagonal"
        style={[base, { borderWidth: 1, borderColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.8)' }, theme.shadows.soft, style]}>
        <View pointerEvents="none" style={{ position: 'absolute', width: 130, height: 130, borderRadius: 65, right: -50, top: -60, backgroundColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.5)' }} />
        {children}
      </Gradient>
    );
  } else {
    inner = (
      <View style={[base, {
        backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border,
        ...theme.shadows.card,
      }, style]}>
        <View pointerEvents="none" style={{
          position: 'absolute', width: 104, height: 104, borderRadius: 52, right: -52, top: -58,
          backgroundColor: theme.mode === 'dark' ? 'rgba(124,58,237,0.14)' : 'rgba(237,233,254,0.55)',
        }} />
        <View pointerEvents="none" style={{
          position: 'absolute', width: 72, height: 72, borderRadius: 36, left: -40, bottom: -44,
          backgroundColor: theme.mode === 'dark' ? 'rgba(255,77,61,0.08)' : 'rgba(255,233,222,0.55)',
        }} />
        {children}
      </View>
    );
  }
  if (!onPress) return <>{inner}</>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => ({ opacity: pressed ? 0.92 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] })}>
      {inner}
    </Pressable>
  );
}

/**
 * Signature hero: bundled 3D illustration full-bleed (coffee/café photo)
 * or bleeding in from the right (cloud/celebrate on ivory), with a real
 * gradient overlay and text on the left — like the reference Home card.
 * Without an illustration it is a violet→coral gradient surface.
 */
export function HeroCard({ eyebrow, title, subtitle, illustration, bubble, gradient = 'hero', children, onPress, accessibilityLabel, style, minHeight, variant = 'hero' }: React.PropsWithChildren<{
  eyebrow?: string; title?: string; subtitle?: string;
  illustration?: IllustrationVariant | false; bubble?: boolean | string;
  gradient?: 'hero' | 'navy' | 'coral' | 'primary' | 'sunset' | 'violet';
  onPress?: () => void; accessibilityLabel?: string; style?: StyleProp<ViewStyle>;
  minHeight?: number;
  /** hero = full gradient moment; compact = shorter gradient;
   *  soft = light lavender-peach surface for utility/settings screens
   *  so not every screen shouts the same saturated template. */
  variant?: 'hero' | 'compact' | 'soft';
}>) {
  const { theme } = useTheme();
  const soft = variant === 'soft';
  const compact = variant !== 'hero';
  const colors = soft
    ? (theme.mode === 'dark' ? ['#2E2768', '#43265E', '#4E2A52'] : ['#EDE9FE', '#FDE7F3', '#FFE9DE'])
    : gradient === 'navy' ? theme.gradients.navy
    : gradient === 'coral' ? theme.gradients.coral
    : gradient === 'sunset' ? ['#7C3AED', '#C11574', '#D92D20']
    : gradient === 'violet' ? ['#312E81', '#6D28D9', '#9333EA']
    : gradient === 'primary' ? theme.gradients.primary : theme.gradients.hero;
  const fullBleed = illustration === 'cafe';
  const sideBleed = illustration !== undefined && illustration !== false && illustration !== 'cafe';
  const content = (
    <View style={{
      padding: compact ? 18 : 22, gap: 8, justifyContent: 'center',
      width: illustration ? (compact ? '66%' : '58%') : '100%',
      minHeight: minHeight ?? (illustration ? (compact ? 122 : 168) : undefined),
    }}>
      {eyebrow ? (
        <View style={{
          alignSelf: 'flex-start',
          backgroundColor: soft ? theme.colors.surface : 'rgba(255,255,255,0.22)',
          borderWidth: 1, borderColor: soft ? theme.colors.border : 'rgba(255,255,255,0.35)',
          borderRadius: 999, paddingHorizontal: 11, paddingVertical: 4,
        }}>
          <Text style={{ color: soft ? theme.colors.primary : '#FFFFFF', fontSize: 11, fontFamily: FONT.display, letterSpacing: 1.1 }}>{eyebrow}</Text>
        </View>
      ) : null}
      {title ? <AppText variant={compact ? 'h3' : 'h2'} accessibilityRole="header" color={soft ? undefined : '#FFFFFF'}
        style={compact ? { fontSize: 21, lineHeight: 26 } : undefined}>{title}</AppText> : null}
      {subtitle ? <AppText color={soft ? 'secondary' : theme.colors.onGradientSoft}>{subtitle}</AppText> : null}
      {children}
    </View>
  );
  const inner = (
    <View style={[{ borderRadius: 32, overflow: 'hidden', ...theme.shadows.floating }, style]}>
      {fullBleed ? (
        <Image source={illustrations.cafe} resizeMode="cover" accessible
          accessibilityLabel={tPhrase(illustrationLabel.cafe)}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%' }} />
      ) : null}
      <Gradient
        colors={fullBleed
          ? ['rgba(38,14,96,0.94)', 'rgba(91,33,182,0.72)', 'rgba(192,38,211,0.18)', 'rgba(255,77,61,0.05)']
          : colors}
        locations={fullBleed ? [0, 0.48, 0.78, 1] : undefined}
        direction={sideBleed ? 'diagonal' : 'horizontal'} decor={!soft && (!illustration || sideBleed)}
        style={{ borderRadius: 32 }}>
        {content}
      </Gradient>
      {sideBleed && illustration ? (
        <Floaty amount={6} duration={1700} sway={1.2}
          style={{ position: 'absolute', bottom: -4, right: -4, width: compact ? '38%' : '46%', height: '102%' }}>
          <Image source={mascotCutouts[illustration]} resizeMode="contain" accessible
            accessibilityLabel={tPhrase(illustrationLabel[illustration])}
            style={{ width: '100%', height: '100%' }} />
        </Floaty>
      ) : null}
      {typeof bubble === 'string' && sideBleed ? (
        <View style={{
          position: 'absolute', top: 12, right: 12, backgroundColor: theme.colors.surface,
          borderWidth: 1, borderColor: theme.colors.border,
          borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5, ...theme.shadows.soft,
        }}>
          <Text style={{ color: theme.colors.primary, fontFamily: FONT.display, fontSize: 11 }}>{bubble}</Text>
        </View>
      ) : null}
    </View>
  );
  if (!onPress) return inner;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? title}
      style={({ pressed }) => ({ opacity: pressed ? 0.94 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] })}>
      {inner}
    </Pressable>
  );
}

export function ListRow({ icon, title, subtitle, value, onPress, danger = false, right }: {
  icon?: IconName; title: string; subtitle?: string; value?: string;
  onPress?: () => void; danger?: boolean; right?: React.ReactNode;
}) {
  const { theme } = useTheme();
  const content = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 58, paddingVertical: 6 }}>
      {icon ? (danger
        ? (
          <Gradient colors={[theme.colors.peachSoft, theme.colors.coralSoft]} direction="diagonal"
            style={{ width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', ...theme.shadows.soft }}>
            <Ionicons name={icon} size={21} color={theme.colors.coral} />
          </Gradient>
        )
        : <IconTile icon={icon} size={46} />) : null}
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="bodyMedium" color={danger ? 'danger' : undefined}>{title}</AppText>
        {subtitle ? <AppText variant="caption" color="secondary">{subtitle}</AppText> : null}
      </View>
      {value ? <AppText variant="bodyMedium" color="primary">{value}</AppText> : null}
      {right ?? (onPress ? (
        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: theme.colors.lavenderSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-forward" size={16} color={theme.colors.violet} />
        </View>
      ) : null)}
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title}
      style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>{content}</Pressable>
  );
}

export function Divider() {
  const { theme } = useTheme();
  return <View style={{ height: 1, backgroundColor: theme.colors.border }} />;
}

export function SwitchRow({ title, subtitle, value, onValueChange, icon }: {
  title: string; subtitle?: string; value: boolean; onValueChange: (v: boolean) => void; icon?: IconName;
}) {
  const { theme } = useTheme();
  // Audit 69 m2 / 71 B10: the whole 58dp row toggles, not just the
  // small switch thumb. The Switch itself is visual-only here so SR /
  // keyboard sees one switch control (the row).
  return (
    <Pressable onPress={() => onValueChange(!value)}
      accessibilityRole="switch" accessibilityLabel={title}
      accessibilityState={{ checked: value }}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 58,
        opacity: pressed ? 0.8 : 1,
      })}>
      {icon ? <IconTile icon={icon} size={46} /> : null}
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="bodyMedium">{title}</AppText>
        {subtitle ? <AppText variant="caption" color="secondary">{subtitle}</AppText> : null}
      </View>
      <View pointerEvents="none" accessible={false}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch value={value} onValueChange={onValueChange} accessible={false}
          trackColor={{ false: theme.colors.borderControl, true: theme.colors.violet }}
          thumbColor="#FFFFFF" />
      </View>
    </Pressable>
  );
}

export function StatCard({ icon, value, label, toneKey, onPress }: {
  icon: IconName; value: string; label: string; toneKey?: string; onPress?: () => void;
}) {
  const { theme } = useTheme();
  const pair = pastelPair(toneKey ?? label);
  const inner = (
    <Gradient colors={[pair.grad[0], theme.colors.surface]} direction="diagonal"
      style={{
        flex: 1, borderRadius: 28, padding: 16, gap: 8, overflow: 'hidden',
        borderWidth: 1, borderColor: 'rgba(255,255,255,0.85)',
      }}>
      <IconTile icon={icon} size={42} toneKey={toneKey ?? label} />
      <AppText variant="h3">{value}</AppText>
      <AppText variant="caption" color="secondary">{label}</AppText>
    </Gradient>
  );
  if (!onPress) return <View style={{ flex: 1 }}>{inner}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}: ${value}`}
      style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.9 : 1 })}>{inner}</Pressable>
  );
}

/* ---------- Inputs ---------- */
export function Field({ label, error, hint, secure, dark = false, inputRef, ...props }: TextInputProps & {
  label: string; error?: string; hint?: string; secure?: boolean; dark?: boolean;
  inputRef?: React.Ref<TextInput>;
}) {
  const { theme } = useTheme();
  const { state } = useApp();
  const [show, setShow] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="bodyMedium" color={dark ? '#C9C2E8' : 'secondary'}>{label}</AppText>
      <View style={{
        flexDirection: 'row', alignItems: 'center', borderRadius: 20, borderWidth: 2,
        borderColor: error ? theme.colors.coral : focused ? theme.colors.violet : theme.colors.borderControl,
        backgroundColor: theme.colors.surface, paddingHorizontal: 16, ...theme.shadows.soft,
      }}>
        <TextInput
          ref={inputRef}
          {...props}
          secureTextEntry={secure && !show}
          placeholderTextColor={theme.colors.textTertiary}
          accessibilityLabel={props.accessibilityLabel ?? label}
          accessibilityHint={error ? t('error', { v0: error }) : hint}
          aria-invalid={Boolean(error)}
          onFocus={(e) => { setFocused(true); props.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); props.onBlur?.(e); }}
          style={[{ flex: 1, minWidth: 0, minHeight: props.multiline ? 110 : 56, color: theme.colors.textPrimary, fontSize: 15 * state.accessibility.textScale, fontFamily: FONT.bodySemi, paddingVertical: 12, textAlignVertical: props.multiline ? 'top' : 'center' }, props.style]}
        />
        {secure ? (
          <Pressable onPress={() => setShow((v) => !v)} accessibilityRole="button"
            accessibilityLabel={show ? t('hidePassword') : t('showPassword')}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={21} color={theme.colors.violet} />
          </Pressable>
        ) : null}
      </View>
      {error ? <AppText variant="caption" color="danger" accessibilityLiveRegion="polite">{error}</AppText>
        : hint ? <AppText variant="caption" color={dark ? '#9890C4' : 'tertiary'}>{hint}</AppText> : null}
    </View>
  );
}

export function SearchField({ value, onChangeText, placeholder }: { value: string; onChangeText: (v: string) => void; placeholder: string }) {
  const { theme } = useTheme();
  const { state } = useApp();
  return (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 999,
      backgroundColor: theme.colors.surface, paddingHorizontal: 18,
      borderWidth: 1.5, borderColor: theme.colors.borderControl, ...theme.shadows.soft,
    }}>
      <Ionicons name="search" size={19} color={theme.colors.coral} />
      <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder}
        placeholderTextColor={theme.colors.textTertiary} accessibilityLabel={placeholder}
        returnKeyType="search"
        style={{ flex: 1, minHeight: 56, color: theme.colors.textPrimary, fontSize: 15 * state.accessibility.textScale, fontFamily: FONT.bodySemi }} />
      {value ? (
        <Pressable onPress={() => onChangeText('')} accessibilityRole="button" accessibilityLabel={t('clearSearch')}
          hitSlop={8} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="close-circle" size={19} color={theme.colors.textTertiary} />
        </Pressable>
      ) : null}
    </View>
  );
}

/* ---------- Chips, choices, segmented ---------- */
export function Chip({ label, selected, onPress, icon }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName }) {
  const { theme } = useTheme();
  const { state } = useApp();
  const content = selected ? (
    <Gradient colors={theme.gradients.primary} direction="diagonal"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: 999, ...theme.shadows.button }}>
      <Ionicons name="checkmark" size={15} color="#FFFFFF" />
      <Text style={{ color: '#FFFFFF', fontFamily: FONT.display, fontSize: 13 * state.accessibility.textScale }}>{label}</Text>
    </Gradient>
  ) : (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: 999,
      backgroundColor: theme.colors.surface, borderWidth: 1.5, borderColor: theme.colors.borderControl, ...theme.shadows.soft,
    }}>
      {icon ? <Ionicons name={icon} size={15} color={theme.colors.coral} /> : null}
      <Text style={{ color: theme.colors.textPrimary, fontFamily: FONT.bodyBold, fontSize: 13 * state.accessibility.textScale }}>{label}</Text>
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ selected: !!selected }}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>{content}</Pressable>
  );
}

export function ChoiceRow({ title, subtitle, icon, selected, onPress, multi = false }: {
  title: string; subtitle?: string; icon?: IconName; selected: boolean; onPress: () => void; multi?: boolean;
}) {
  const { theme } = useTheme();
  const inner = (
    <>
      {icon ? <IconTile icon={icon} size={48} toneKey={title} /> : null}
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="bodyMedium">{title}</AppText>
        {subtitle ? <AppText variant="caption" color="secondary">{subtitle}</AppText> : null}
      </View>
      {selected ? (
        <Gradient colors={theme.gradients.primary} direction="diagonal" style={{
          width: 29, height: 29, borderRadius: multi ? 9 : 15, alignItems: 'center', justifyContent: 'center',
          ...theme.shadows.button,
        }}>
          <Ionicons name="checkmark" size={16} color="#FFFFFF" />
        </Gradient>
      ) : (
        <View style={{
          // QA32 DS3: dashed outline + plus reads as "tap to choose",
          // never as a hollow/broken radio button.
          width: 29, height: 29, borderRadius: multi ? 9 : 15,
          borderWidth: 2, borderStyle: 'dashed', borderColor: theme.colors.violet,
          backgroundColor: theme.colors.lavenderSoft,
          alignItems: 'center', justifyContent: 'center',
        }}>
          <Ionicons name="add" size={16} color={theme.colors.violet} />
        </View>
      )}
    </>
  );
  return (
    <Pressable onPress={onPress} accessibilityRole={multi ? 'checkbox' : 'radio'} accessibilityLabel={title}
      accessibilityState={{ checked: selected, selected }}
      style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] })}>
      {selected ? (
        <Gradient colors={[theme.colors.lavenderSoft, theme.colors.pinkSoft]} direction="diagonal"
          style={{
            flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, padding: 13,
            borderRadius: 24, borderWidth: 2, borderColor: theme.colors.violet, ...theme.shadows.soft,
          }}>{inner}</Gradient>
      ) : (
        <View style={{
          flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, padding: 13,
          borderRadius: 24, borderWidth: 1.5, borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface, ...theme.shadows.soft,
        }}>{inner}</View>
      )}
    </Pressable>
  );
}

export function SegmentedControl<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void;
}) {
  const { theme } = useTheme();
  const { state } = useApp();
  return (
    <View style={{
      flexDirection: 'row', backgroundColor: theme.colors.lavenderSoft,
      borderRadius: 999, padding: 5, gap: 5,
    }}>
      {options.map((opt) => {
        const active = opt.value === value;
        const label = (
          <Text style={{ fontFamily: FONT.display, fontSize: 13 * state.accessibility.textScale, color: active ? '#FFFFFF' : theme.colors.textSecondary }}>
            {opt.label}
          </Text>
        );
        return (
          <Pressable key={opt.value} onPress={() => onChange(opt.value)} accessibilityRole="button"
            accessibilityLabel={opt.label} accessibilityState={{ selected: active }}
            style={{ flex: 1 }}>
            {active ? (
              <Gradient colors={theme.gradients.primary} direction="diagonal"
                style={{ minHeight: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, ...theme.shadows.button }}>
                {label}
              </Gradient>
            ) : (
              <View style={{ minHeight: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}>
                {label}
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/* ---------- Progress ---------- */
export function ProgressBar({ value, label, color, onDark = false, height = 12 }: {
  value: number; label?: string; color?: string; onDark?: boolean; height?: number;
}) {
  const { theme } = useTheme();
  const pct = Math.max(0, Math.min(100, value));
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label ?? t('progress')}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}
      style={{
        height, borderRadius: 999, overflow: 'hidden',
        backgroundColor: onDark ? 'rgba(255,255,255,0.25)' : theme.colors.lavenderSoft,
      }}>
      {color ? (
        <View style={{ width: `${pct}%`, height, backgroundColor: color, borderRadius: 999 }} />
      ) : (
        <Gradient colors={['#3B3BD6', '#7C3AED', '#EC4899', '#FF4D3D']}
          style={{ width: `${pct}%`, height, borderRadius: 999 }}>
          <View style={{ height: height * 0.45, marginHorizontal: 3, marginTop: 1.5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.35)' }} />
        </Gradient>
      )}
    </View>
  );
}

/** SVG gradient XP/score ring with round cap and raised centre disc. */
export function CircularProgress({ value, size = 96, label, sublabel, onDark = false }: {
  value: number; size?: number; label: string; sublabel?: string; onDark?: boolean;
}) {
  const { theme } = useTheme();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const pct = Math.max(0, Math.min(100, value));
  const stroke = Math.max(8, size * 0.105);
  const r = (size - stroke) / 2 - 2;
  const circumference = 2 * Math.PI * r;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{
        position: 'absolute', width: size - stroke * 1.7, height: size - stroke * 1.7, borderRadius: 999,
        backgroundColor: onDark ? 'rgba(255,255,255,0.14)' : theme.colors.surface, ...theme.shadows.soft,
      }} />
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Defs>
          <SvgLinearGradient id={`ring${uid}`} x1="0" y1="1" x2="1" y2="0">
            <Stop offset="0" stopColor="#3B3BD6" />
            <Stop offset="0.45" stopColor="#7C3AED" />
            <Stop offset="0.75" stopColor="#EC4899" />
            <Stop offset="1" stopColor="#FF4D3D" />
          </SvgLinearGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={onDark ? 'rgba(255,255,255,0.25)' : theme.colors.lavender}
          strokeWidth={stroke} opacity={0.65} />
        <Circle cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={`url(#ring${uid})`} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${(pct / 100) * circumference} ${circumference}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      <AppText variant={size >= 110 ? 'h2' : 'h3'} color={onDark ? '#FFFFFF' : undefined}>{label}</AppText>
      {sublabel ? <AppText variant="caption" color={onDark ? '#E9E2FF' : 'secondary'}>{sublabel}</AppText> : null}
    </View>
  );
}
export const ProgressRing = CircularProgress;

export function SkillBar({ label, score, dark = false }: { label: string; score: number; dark?: boolean }) {
  const pair = pastelPair(label);
  return (
    <View style={{ gap: 7 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <AppText variant="bodyMedium" color={dark ? '#FFFFFF' : undefined}>{label}</AppText>
        <View style={{ backgroundColor: dark ? 'rgba(255,255,255,0.16)' : pair.bg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 }}>
          <Text style={{ color: dark ? '#FFFFFF' : pair.fg, fontFamily: FONT.display, fontSize: 12 }}>{score}/100</Text>
        </View>
      </View>
      <ProgressBar value={score} label={t('of100', { v0: label, v1: score })} onDark={dark} />
    </View>
  );
}

export function Badge({ label, tone = 'soft' }: {
  label: string;
  tone?: 'soft' | 'success' | 'warning' | 'danger' | 'info' | 'coral' | 'peach' | 'white';
}) {
  const { theme } = useTheme();
  const map = {
    soft: [theme.colors.lavenderSoft, theme.colors.violet],
    success: [theme.colors.mintSoft, theme.colors.mint],
    warning: [theme.colors.goldSoft, theme.colors.warning],
    danger: [theme.colors.coralSoft, theme.colors.danger],
    info: [theme.colors.infoSoft, theme.colors.indigo],
    coral: ['#D92D20', '#FFFFFF'],
    peach: [theme.colors.peachSoft, theme.mode === 'dark' ? '#FFB59E' : '#B54708'],
    white: ['rgba(255,255,255,0.26)', '#FFFFFF'],
  } as const;
  const [bg, fg] = map[tone];
  const { state } = useApp();
  return (
    <View style={{ alignSelf: 'flex-start', backgroundColor: bg, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5,
      borderWidth: tone === 'white' ? 1 : 0, borderColor: 'rgba(255,255,255,0.4)' }}>
      <Text style={{ color: fg, fontSize: 12 * state.accessibility.textScale, fontFamily: FONT.display }}>{label}</Text>
    </View>
  );
}

export function Avatar({ initials, size = 48 }: { initials: string; size?: number }) {
  const { theme } = useTheme();
  return (
    <Gradient colors={['#3B3BD6', '#7C3AED', '#C11574', '#D92D20']} direction="diagonal"
      style={{
        width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        borderWidth: 2.5, borderColor: '#FFFFFF', ...theme.shadows.floating,
      }}>
      <View style={{
        position: 'absolute', top: size * 0.08, left: size * 0.16, width: size * 0.36, height: size * 0.16,
        borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.5)', transform: [{ rotate: '-20deg' }],
      }} />
      <Text accessible accessibilityLabel={t('avatar', { v0: initials })}
        style={{ color: '#FFFFFF', fontFamily: FONT.display, fontSize: size * 0.34 }}>{initials}</Text>
    </Gradient>
  );
}

export function TutorAvatar({ size = 72, status }: { size?: number; status?: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: 7 }}>
      <View style={{
        width: size, height: size, borderRadius: size / 2, overflow: 'hidden',
        borderWidth: 3, borderColor: '#FFFFFF', ...theme.shadows.floating,
      }}>
        <Image source={illustrations.coffee} resizeMode="cover"
          accessible accessibilityLabel={t('leriYourAITutor')}
          style={{ width: '100%', height: '100%' }} />
      </View>
      {status ? <Badge label={status} tone="success" /> : null}
    </View>
  );
}

/** Layered pastel achievement medallion with ribbons. */
export function AchievementBadge({ icon, label, sublabel, earned = true, toneKey }: {
  icon: IconName; label: string; sublabel?: string; earned?: boolean; toneKey?: string;
}) {
  const { theme } = useTheme();
  const pair = pastelPair(toneKey ?? label);
  return (
    <View accessible accessibilityLabel={`${label}${earned ? t('earned') : t('notEarnedYet')}`}
      style={{ flex: 1, alignItems: 'center', gap: 6 }}>
      <View style={{ width: 66, height: 74, alignItems: 'center' }}>
        {earned ? (
          <>
            <View style={{ position: 'absolute', bottom: 0, left: 14, width: 13, height: 24, borderRadius: 4, backgroundColor: '#7C3AED', transform: [{ rotate: '16deg' }] }} />
            <View style={{ position: 'absolute', bottom: 0, right: 14, width: 13, height: 24, borderRadius: 4, backgroundColor: '#FF4D3D', transform: [{ rotate: '-16deg' }] }} />
            <Gradient colors={['#3B3BD6', '#7C3AED', '#EC4899', '#FF4D3D']} direction="diagonal"
              style={{ width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: '#FFFFFF', ...theme.shadows.button }}>
              <Gradient colors={pair.grad} direction="diagonal"
                style={{ width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ position: 'absolute', top: 5, left: 9, width: 18, height: 8, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.7)', transform: [{ rotate: '-18deg' }] }} />
                <Ionicons name={icon} size={24} color={pair.fg} />
              </Gradient>
            </Gradient>
          </>
        ) : (
          <View style={{
            width: 62, height: 62, borderRadius: 31, backgroundColor: theme.colors.surfaceSubtle,
            alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: theme.colors.border,
          }}>
            <Ionicons name="lock-closed" size={22} color={theme.colors.textTertiary} />
          </View>
        )}
      </View>
      <AppText variant="caption" style={{ textAlign: 'center', fontWeight: '800', fontSize: 13, lineHeight: 16 }}>{label}</AppText>
      {sublabel ? <AppText variant="caption" color="tertiary" style={{ textAlign: 'center' }}>{sublabel}</AppText> : null}
    </View>
  );
}

/** Gradient bar chart (indigo→violet→pink→coral across bars). */
export function BarChart({ data, height = 118, unit = '', showValues = true }: {
  data: { label: string; value: number }[]; height?: number; unit?: string; showValues?: boolean;
}) {
  const { theme } = useTheme();
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height }}>
        {data.map((bar, i) => {
          const t = data.length <= 1 ? 0 : i / (data.length - 1);
          const top = gradientColorAt(theme.gradients.ring, Math.min(1, t + 0.18));
          const bottom = gradientColorAt(theme.gradients.ring, t);
          return (
            <View key={`${bar.label}-${i}`} style={{ flex: 1, alignItems: 'center', gap: 6, justifyContent: 'flex-end', height: '100%' }}>
              {showValues ? (
                <AppText variant="caption" color="secondary" style={{ fontWeight: '800' }}>
                  {bar.value}{unit}
                </AppText>
              ) : null}
              <View style={{
                width: '74%', height: Math.max(14, (bar.value / max) * (height - (showValues ? 54 : 34))),
                borderRadius: 9, overflow: 'hidden', backgroundColor: theme.colors.lavenderSoft,
              }}>
                <Gradient colors={[top, bottom]} direction="vertical"
                  style={{ flex: 1, opacity: bar.value === 0 ? 0.35 : 1 }}>
                  <View style={{ width: '42%', height: '100%', backgroundColor: 'rgba(255,255,255,0.28)', borderRadius: 9 }} />
                </Gradient>
              </View>
              <View style={{ width: 26, marginHorizontal: -6, flexShrink: 0, alignItems: 'center' }}>
                <AppText variant="caption" color="secondary" numberOfLines={1}
                  style={{ fontSize: 11, lineHeight: 14, textAlign: 'center' }}>{bar.label}</AppText>
              </View>
            </View>
          );
        })}
      </View>
      <View style={{ height: 1.5, backgroundColor: theme.colors.border, marginTop: 2, borderRadius: 2 }} />
    </View>
  );
}

/** Smooth SVG area chart, pink→violet gradient fill (reference Progress). */
export function AreaChart({ data, height = 150, unit = '' }: {
  data: { label: string; value: number }[]; height?: number; unit?: string;
}) {
  const { theme } = useTheme();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [width, setWidth] = useState(320);
  if (data.length === 0) {
    // Real accounts can have no series yet (subset backend sends no
    // weekly minutes); show an honest empty state instead of crashing
    // on pts[0] / inventing points.
    return (
      <View style={{ height, alignItems: 'center', justifyContent: 'center' }}>
        <AppText variant="caption" color="tertiary">{t('noDataYetYourFirstSessionsWill')}</AppText>
      </View>
    );
  }
  const max = Math.max(...data.map((d) => d.value), 1) * 1.15;
  const padX = 10;
  const padTop = 14;
  const chartH = height - 34;
  const pts = data.map((d, i) => ({
    x: padX + (i / Math.max(1, data.length - 1)) * (width - padX * 2),
    y: padTop + (1 - d.value / max) * chartH,
    ...d,
  }));
  const line = pts.map((p, i) => {
    if (i === 0) return `M ${p.x} ${p.y}`;
    const prev = pts[i - 1];
    const cx = (prev.x + p.x) / 2;
    return `C ${cx} ${prev.y}, ${cx} ${p.y}, ${p.x} ${p.y}`;
  }).join(' ');
  const area = `${line} L ${pts[pts.length - 1].x} ${padTop + chartH} L ${pts[0].x} ${padTop + chartH} Z`;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Svg width={width} height={height - 22}>
        <Defs>
          <SvgLinearGradient id={`area${uid}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#EC4899" stopOpacity="0.45" />
            <Stop offset="0.55" stopColor="#A855F7" stopOpacity="0.28" />
            <Stop offset="1" stopColor="#7C3AED" stopOpacity="0.04" />
          </SvgLinearGradient>
          <SvgLinearGradient id={`line${uid}`} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="#3B3BD6" />
            <Stop offset="0.5" stopColor="#9333EA" />
            <Stop offset="1" stopColor="#FF4D3D" />
          </SvgLinearGradient>
        </Defs>
        {[0.25, 0.55, 0.85].map((f) => (
          <Line key={f} x1={padX} x2={width - padX} y1={padTop + chartH * f} y2={padTop + chartH * f}
            stroke={theme.colors.border} strokeWidth="1" strokeDasharray="3 5" />
        ))}
        <Path d={area} fill={`url(#area${uid})`} />
        <Path d={line} fill="none" stroke={`url(#line${uid})`} strokeWidth="3.5" strokeLinecap="round" />
        {pts.map((p, i) => (
          <G key={i}>
            <Circle cx={p.x} cy={p.y} r="6" fill="#FFFFFF" opacity="0.85" />
            <Circle cx={p.x} cy={p.y} r="3.6"
              fill={gradientColorAt(theme.gradients.ring, data.length <= 1 ? 0 : i / (data.length - 1))} />
          </G>
        ))}
      </Svg>
      <View style={{ flexDirection: 'row' }}>
        {data.map((d, i) => (
          <AppText key={`${d.label}-${i}`} variant="caption" color="secondary"
            style={{ flex: 1, textAlign: 'center' }}>{d.label}{unit}</AppText>
        ))}
      </View>
    </View>
  );
}

/** Skill radar (pentagon grid, gradient-filled polygon, labelled axes). */
export function RadarChart({ data, size = 190 }: {
  data: { label: string; value: number }[]; size?: number;
}) {
  const { theme } = useTheme();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const cx = size / 2;
  const cy = size / 2;
  const R = size * 0.31;
  const point = (i: number, f: number) => {
    const angle = (i / data.length) * Math.PI * 2 - Math.PI / 2;
    return { x: cx + Math.cos(angle) * R * f, y: cy + Math.sin(angle) * R * f, angle };
  };
  const polygon = (f: (i: number) => number) =>
    data.map((_, i) => { const p = point(i, f(i)); return `${p.x},${p.y}`; }).join(' ');
  return (
    <Svg width={size} height={size} accessible accessibilityLabel={t('skillRadar0505', { v0: data.map((d) => `${d.label} ${d.value}`).join(', ') })}>
      <Defs>
        <SvgLinearGradient id={`radar${uid}`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#7C3AED" stopOpacity="0.5" />
          <Stop offset="1" stopColor="#EC4899" stopOpacity="0.4" />
        </SvgLinearGradient>
      </Defs>
      {[1, 0.75, 0.5, 0.25].map((f) => (
        <Polygon key={f} points={polygon(() => f)} fill="none"
          stroke={theme.colors.lavender} strokeWidth="1.2" opacity={0.8} />
      ))}
      {data.map((d, i) => {
        const p = point(i, 1);
        return <Line key={d.label} x1={cx} y1={cy} x2={p.x} y2={p.y} stroke={theme.colors.border} strokeWidth="1" />;
      })}
      <Polygon points={polygon((i) => Math.max(0.08, Math.min(1, data[i].value / 100)))}
        fill={`url(#radar${uid})`} stroke="#9333EA" strokeWidth="2.5" strokeLinejoin="round" />
      {data.map((d, i) => {
        const p = point(i, Math.max(0.08, Math.min(1, d.value / 100)));
        const lp = point(i, 1.34);
        return (
          <G key={d.label}>
            <Circle cx={p.x} cy={p.y} r="4" fill="#EC4899" stroke="#FFFFFF" strokeWidth="1.6" />
            <SvgText x={Math.max(48, Math.min(size - 48, lp.x))} y={lp.y + 4} fontSize="12.5" fontFamily={FONT.bodyExtra}
              fill={theme.colors.textPrimary} textAnchor="middle">{d.label}</SvgText>
          </G>
        );
      })}
    </Svg>
  );
}

/* ---------- Learning path ---------- */
/** Winding-path node like the reference board: small layered gradient
 *  sphere with gloss + ground shadow, and a compact text label stuck
 *  beside it — never a big empty white card. Locked nodes sit in a
 *  compact lavender pill. */
export function PathNode({ state, title, subtitle, level, icon, align = 'left', onPress }: {
  state: 'completed' | 'in-progress' | 'available' | 'locked' | 'review';
  title: string; subtitle: string; level?: string; icon: IconName;
  align?: 'left' | 'right'; onPress?: () => void;
}) {
  const { theme } = useTheme();
  const { state: appState } = useApp();
  const pair = pastelPair(title);
  const bounce = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (state !== 'in-progress' || appState.accessibility.reducedMotion) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bounce, { toValue: -5, duration: 620, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(bounce, { toValue: 0, duration: 620, useNativeDriver: USE_NATIVE_DRIVER }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [state, bounce, appState.accessibility.reducedMotion]);
  const size = state === 'in-progress' ? 62 : 54;
  const sphere = (colors: string[], iconName: IconName, fg: string) => (
    <Gradient colors={colors} direction="diagonal"
      style={{
        width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        borderWidth: 3.5, borderColor: '#FFFFFF',
        ...(state === 'in-progress' ? theme.shadows.glow : theme.shadows.button),
      }}>
      <View style={{
        position: 'absolute', top: size * 0.09, left: size * 0.16, width: size * 0.38, height: size * 0.17,
        borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.55)', transform: [{ rotate: '-20deg' }],
      }} />
      <Ionicons name={iconName} size={size * 0.44} color={fg} />
    </Gradient>
  );
  const node = (
    <View style={{ alignItems: 'center', width: size }}>
      {state === 'in-progress' ? <PulseHalo size={size} /> : null}
      <Animated.View style={{ transform: [{ translateY: bounce }] }}>
        {state === 'in-progress' ? sphere(['#E93D30', '#D92D20', '#B42318'], icon, '#FFFFFF')
          : state === 'completed' ? sphere(['#3B3BD6', '#7C3AED', '#9333EA'], 'checkmark', '#FFFFFF')
          : state === 'locked' ? (
            <View style={{
              width: size, height: size, borderRadius: size / 2, backgroundColor: theme.colors.surface,
              alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#FFFFFF',
              ...theme.shadows.soft,
            }}>
              <Ionicons name="lock-closed" size={22} color={theme.colors.violet} />
            </View>
          ) : sphere(pair.grad, icon, pair.fg)}
      </Animated.View>
      <View style={{
        width: size * 0.58, height: 7, borderRadius: 99, marginTop: 2,
        backgroundColor: 'rgba(76,42,158,0.16)',
      }} />
    </View>
  );
  const label = (
    <View style={{
      flex: 1, gap: 1, justifyContent: 'center',
      alignItems: align === 'right' ? 'flex-end' : 'flex-start',
    }}>
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
        <AppText variant="bodyMedium" style={{ fontSize: 15, fontWeight: '800', textAlign: align === 'right' ? 'right' : 'left' }}>{title}</AppText>
        {level ? <Badge label={level} /> : null}
      </View>
      <AppText variant="caption" color="secondary" style={{ textAlign: align === 'right' ? 'right' : 'left' }}>{subtitle}</AppText>
    </View>
  );
  const row = state === 'locked' ? (
    <Gradient colors={[theme.colors.lavenderSoft, theme.colors.pinkSoft]} direction="diagonal"
      style={{
        flexDirection: align === 'right' ? 'row-reverse' : 'row', alignItems: 'center', gap: 10,
        borderRadius: 24, paddingVertical: 8, paddingHorizontal: 12,
        marginLeft: align === 'right' ? 72 : 0, marginRight: align === 'right' ? 0 : 72,
        borderWidth: 1, borderColor: 'rgba(255,255,255,0.85)', ...theme.shadows.soft,
      }}>
      {node}
      {label}
    </Gradient>
  ) : (
    <View style={{
      flexDirection: align === 'right' ? 'row-reverse' : 'row', alignItems: 'center', gap: 12,
      paddingLeft: align === 'right' ? 64 : 0, paddingRight: align === 'right' ? 0 : 64,
    }}>
      {node}
      {label}
    </View>
  );
  if (!onPress) return row;
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      accessibilityLabel={`${title}, ${tPhrase(state === 'in-progress' ? 'In progress' : state === 'completed' ? 'Completed' : state === 'locked' ? 'Locked' : state === 'review' ? 'Review' : 'Available')}`}
      style={({ pressed }) => ({ opacity: pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] })}>{row}</Pressable>
  );
}

/** Dotted winding connector that actually joins the node centres
 *  above and below (left node centre x=35, right x=315 in a 350-wide
 *  canvas). `flip` = the path travels right→left. One directed leaf
 *  and sparkle accent, no random confetti dots. */
export function PathConnector({ flip = false }: { flip?: boolean }) {
  const { theme } = useTheme();
  const x1 = flip ? 315 : 35;
  const x2 = flip ? 35 : 315;
  return (
    <View pointerEvents="none" style={{ height: 38 }}>
      <Svg width="100%" height="38" viewBox="0 0 350 38" preserveAspectRatio="none">
        <Path d={`M ${x1} -2 C ${x1} 16, ${x2} 22, ${x2} 40`}
          fill="none" stroke={theme.mode === 'dark' ? 'rgba(167,139,250,0.65)' : 'rgba(139,124,246,0.55)'}
          strokeWidth={4} strokeLinecap="round" strokeDasharray="0.1 10" />
      </Svg>
      <Ionicons name="sparkles" size={12} color="rgba(245,166,35,0.95)"
        style={{ position: 'absolute', bottom: 2, left: flip ? '60%' : '36%' }} />
    </View>
  );
}

/* ---------- Feedback states ---------- */
export function Banner({ title, body, tone = 'info', icon = 'information-circle-outline', actionLabel, onAction, onDismiss }: {
  title: string; body?: string; tone?: 'info' | 'success' | 'warning' | 'danger';
  icon?: IconName; actionLabel?: string; onAction?: () => void;
  /** QA29 S5: transient notices can be dismissed. */
  onDismiss?: () => void;
}) {
  const { theme } = useTheme();
  const map = {
    info: [theme.colors.infoSoft, theme.colors.indigo],
    success: [theme.colors.mintSoft, theme.colors.mint],
    warning: [theme.colors.goldSoft, theme.colors.warning],
    danger: [theme.colors.coralSoft, theme.colors.danger],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <Gradient colors={[bg, theme.colors.surface]} direction="diagonal"
      accessibilityLiveRegion="polite"
      style={{
        borderRadius: 24, padding: 14, flexDirection: 'row', gap: 12,
        borderWidth: 1, borderColor: 'rgba(255,255,255,0.8)', ...theme.shadows.soft,
      }}>
      <View style={{
        width: 40, height: 40, borderRadius: 14, backgroundColor: theme.colors.surface,
        alignItems: 'center', justifyContent: 'center', ...theme.shadows.soft,
      }}>
        <Ionicons name={icon} size={22} color={fg} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="bodyMedium">{title}</AppText>
        {body ? <AppText variant="caption" color="secondary">{body}</AppText> : null}
        {actionLabel && onAction ? (
          <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={actionLabel} hitSlop={6} style={{ minHeight: 44, justifyContent: 'center' }}>
            <AppText variant="bodyMedium" color="primary">{actionLabel}</AppText>
          </Pressable>
        ) : null}
      </View>
      {onDismiss ? (
        <Pressable onPress={onDismiss} accessibilityRole="button" accessibilityLabel={t('dismiss', { v0: title })}
          hitSlop={8} style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="close" size={18} color={theme.colors.textSecondary} />
        </Pressable>
      ) : null}
    </Gradient>
  );
}

export function EmptyState({ icon, title, body, actionLabel, onAction, illustration = 'cloud', compact = false }: {
  icon: IconName; title: string; body: string; actionLabel?: string; onAction?: () => void;
  illustration?: IllustrationVariant;
  /** QA32 R2: small empty state that stays above the fold. */
  compact?: boolean;
}) {
  return (
    <Card tone="soft" style={{ alignItems: 'center', paddingVertical: compact ? 12 : 16, gap: 7 }}>
      {compact ? (
        <IconTile icon={icon} size={46} toneKey={title} />
      ) : (
        <Illustration variant={illustration} width={168} height={128} radius={24} />
      )}
      <AppText variant="h4" style={{ textAlign: 'center' }}>{title}</AppText>
      <AppText color="secondary" style={{ textAlign: 'center' }}>{body}</AppText>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Ionicons name="sparkles" size={14} color="#8B5CF6" />
        <AppText variant="caption" color="secondary">{t('leriIsCheeringYouOn')}</AppText>
      </View>
      {actionLabel && onAction ? <Button title={actionLabel} onPress={onAction} size="medium" /> : null}
    </Card>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <EmptyState icon="cloud-offline-outline" title={t('somethingWentWrong')} body={message}
      actionLabel={t('tryAgain')} onAction={onRetry} />
  );
}

export function Skeleton({ height = 92 }: { height?: number }) {
  const { theme } = useTheme();
  const { state } = useApp();
  const opacity = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    if (state.accessibility.reducedMotion) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.95, duration: 650, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(opacity, { toValue: 0.45, duration: 650, useNativeDriver: USE_NATIVE_DRIVER }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [opacity, state.accessibility.reducedMotion]);
  return (
    <Animated.View accessible accessibilityLabel={t('loading')} style={{ opacity }}>
      <Gradient colors={[theme.colors.lavenderSoft, theme.colors.peachSoft]} direction="diagonal"
        style={{ height, borderRadius: 28 }} />
    </Animated.View>
  );
}

export function LoadingList({ count = 3 }: { count?: number }) {
  return <View style={{ gap: 14 }}>{Array.from({ length: count }).map((_, i) => <Skeleton key={i} />)}</View>;
}

/** Falling confetti for completion / result moments. */
export function Confetti({ pieces = 26 }: { pieces?: number }) {
  const { state } = useApp();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (state.accessibility.reducedMotion) { progress.setValue(0.45); return; }
    const loop = Animated.loop(
      Animated.timing(progress, { toValue: 1, duration: 3400, useNativeDriver: USE_NATIVE_DRIVER }),
    );
    loop.start();
    return () => loop.stop();
  }, [progress, state.accessibility.reducedMotion]);
  // Reduced motion: no frozen confetti strips either (audit 71 B4).
  // After the hooks, so toggling the setting never changes hook order.
  if (state.accessibility.reducedMotion) return null;
  const colors = ['#7C3AED', '#EC4899', '#FF4D3D', '#FFB59E', '#F5A623', '#3B3BD6', '#3ED6A4'];
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 56, overflow: 'hidden', zIndex: 1, opacity: 0.65 }}>
      {Array.from({ length: pieces }).map((_, i) => {
        const seed = (i * 37) % 100;
        const left = `${(seed * 1.7 + i * 13) % 100}%` as never;
        const delay = (i % 10) / 14;
        const fall = progress.interpolate({
          inputRange: [0, 1],
          outputRange: [-24 - delay * 30, 62 - delay * 30],
        });
        const sway = progress.interpolate({
          inputRange: [0, 0.5, 1],
          outputRange: [0, (i % 2 ? 1 : -1) * (14 + (seed % 22)), 0],
        });
        const rotate = progress.interpolate({
          inputRange: [0, 1],
          outputRange: [`${seed * 3}deg`, `${seed * 3 + 540}deg`],
        });
        const round = i % 3 === 0;
        return (
          <Animated.View key={i} style={{
            position: 'absolute', top: 0, left,
            width: round ? 8 : 7, height: round ? 8 : 13,
            borderRadius: round ? 4 : 2.5,
            backgroundColor: colors[i % colors.length], opacity: 0.8,
            transform: [{ translateY: fall }, { translateX: sway }, { rotate }],
          }} />
        );
      })}
    </View>
  );
}

/* ---------- Dialog & sheet ---------- */
/** Web: Escape closes modal/sheet (RN Modal only wires Android back
 *  via onRequestClose). Native is untouched. */
function useEscapeToClose(visible: boolean, onClose: () => void) {
  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, onClose]);
}

export function Dialog({ visible, title, body, confirmLabel, cancelLabel, destructive = false, onConfirm, onCancel, children }: React.PropsWithChildren<{
  visible: boolean; title: string; body?: string; confirmLabel: string; cancelLabel?: string;
  destructive?: boolean; onConfirm: () => void; onCancel: () => void;
}>) {
  const { theme } = useTheme();
  const { state } = useApp();
  useEscapeToClose(visible, onCancel);
  return (
    <Modal visible={visible} transparent
      animationType={state.accessibility.reducedMotion ? 'none' : 'fade'} onRequestClose={onCancel}>
      {/* Backdrop stays full-bleed; the dialog card sits in the same
          centred 560 column as the app content on web desktop. */}
      <View style={{ flex: 1, backgroundColor: 'rgba(23,18,59,0.55)', justifyContent: 'center' }}>
      <View style={[{ padding: 24 }, webColumnStyle()]}>
        <View accessible accessibilityLabel={title}
          style={{ backgroundColor: theme.colors.elevated, borderRadius: 32, padding: 24, gap: 13, ...theme.shadows.floating }}>
          <View style={{ alignItems: 'center' }}>
            <Illustration variant="cloud" width={168} height={112} radius={22} />
          </View>
          <AppText variant="h3" style={{ textAlign: 'center' }}>{title}</AppText>
          {body ? <AppText color="secondary" style={{ textAlign: 'center' }}>{body}</AppText> : null}
          {children}
          <Button title={confirmLabel} onPress={onConfirm} variant={destructive ? 'destructive' : 'primary'} />
          <Button title={cancelLabel ?? t('cancel')} onPress={onCancel} variant="tertiary" />
        </View>
      </View>
      </View>
    </Modal>
  );
}

export function BottomSheet({ visible, title, onClose, children }: React.PropsWithChildren<{
  visible: boolean; title: string; onClose: () => void;
}>) {
  const { theme } = useTheme();
  const { state } = useApp();
  useEscapeToClose(visible, onClose);
  return (
    <Modal visible={visible} transparent
      animationType={state.accessibility.reducedMotion ? 'none' : 'slide'} onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(23,18,59,0.45)', justifyContent: 'flex-end', alignItems: 'center' }} onPress={onClose}
        accessibilityLabel={t('closeSheet')}>
        <Pressable onPress={() => undefined} accessible={false}
          style={[{ width: '100%', backgroundColor: theme.colors.elevated, borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 24, gap: 13, ...theme.shadows.floating }, webColumnStyle()]}>
          <View style={{ width: 48, height: 5, borderRadius: 3, backgroundColor: theme.colors.lavender, alignSelf: 'center' }} />
          <AppText variant="h3">{title}</AppText>
          {children}
          <Button title={t('close')} onPress={onClose} variant="secondary" />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/* ---------- Audio / voice visuals ---------- */
export function Waveform({ active, bars = 28, dark = false, height = 58 }: {
  active: boolean; bars?: number; dark?: boolean; height?: number;
}) {
  const { theme } = useTheme();
  const { state } = useApp();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active || state.accessibility.reducedMotion) return;
    const id = setInterval(() => setTick((t) => t + 1), 180);
    return () => clearInterval(id);
  }, [active, state.accessibility.reducedMotion]);
  return (
    <View accessible accessibilityLabel={active ? t('voiceActivityIndicatorActive') : t('voiceActivityIndicatorIdle')}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3.5, height }}>
      {Array.from({ length: bars }).map((_, i) => {
        const envelope = 0.35 + Math.sin((i / Math.max(1, bars - 1)) * Math.PI) * 0.65;
        const wave = active
          ? 10 + Math.abs(Math.sin((i + tick) * 0.65)) * (height - 14) * envelope
          : 8 + Math.abs(Math.sin(i * 0.9)) * (height * 0.32) * envelope;
        const t = bars <= 1 ? 0 : i / (bars - 1);
        const colors = active || dark
          ? [gradientColorAt(['#6366F1', '#A855F7', '#EC4899', '#FF4D3D'], Math.min(1, t + 0.22)),
             gradientColorAt(['#6366F1', '#A855F7', '#EC4899', '#FF4D3D'], t)]
          : [theme.colors.lavender, theme.colors.lavender];
        return (
          <Gradient key={i} colors={colors} direction="vertical"
            style={{ width: 4.5, height: wave, borderRadius: 3, opacity: active ? 1 : 0.8 }} />
        );
      })}
    </View>
  );
}

/**
 * 3D voice orb: SVG radial-gradient sphere (pink core → violet → indigo),
 * gloss highlight, tilted glowing orbit rings, halo, breathing pulse.
 */
/** DT3 (QA29): Leri herself is the voice moment — 3D mascot inside
 *  the halo rings, not an abstract hollow orb. */
export function LeriVoiceHero({ size = 190, active = true, variant = 'coffee' }: {
  size?: number; active?: boolean; variant?: IllustrationVariant;
}) {
  const { theme } = useTheme();
  return (
    <View accessible accessibilityLabel={active ? t('leriListening') : t('leriReady')}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{
        position: 'absolute', width: size, height: size, borderRadius: size / 2,
        borderWidth: 1.6, borderColor: 'rgba(167,139,250,0.45)',
      }} />
      <View style={{
        position: 'absolute', width: size * 0.84, height: size * 0.84, borderRadius: size * 0.42,
        borderWidth: 2.2, borderColor: 'rgba(244,114,182,0.5)',
      }} />
      <Gradient colors={['#3B3BD6', '#7C3AED', '#EC4899']} direction="diagonal"
        style={{
          width: size * 0.72, height: size * 0.72, borderRadius: size * 0.36,
          alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
          borderWidth: 3, borderColor: 'rgba(255,255,255,0.85)', ...theme.shadows.glow,
        }}>
        <Illustration variant={variant} width={size * 0.66} height={size * 0.66} />
      </Gradient>
      <View style={{
        position: 'absolute', right: size * 0.04, bottom: size * 0.08,
        width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
        backgroundColor: active ? theme.colors.coral : theme.colors.violet,
        borderWidth: 3, borderColor: '#FFFFFF', ...theme.shadows.button,
      }}>
        <Ionicons name={active ? 'mic' : 'mic-outline'} size={20} color="#FFFFFF" />
      </View>
    </View>
  );
}

export function VoiceOrb({ size = 190, active = true, icon = null }: {
  size?: number; active?: boolean; icon?: IconName | null;
}) {
  const { state } = useApp();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const pulse = useRef(new Animated.Value(1)).current;
  const orbit = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active || state.accessibility.reducedMotion) return;
    const pulseLoop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1.055, duration: 1150, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(pulse, { toValue: 1, duration: 1150, useNativeDriver: USE_NATIVE_DRIVER }),
    ]));
    const orbitLoop = Animated.loop(
      Animated.timing(orbit, { toValue: 1, duration: 16000, useNativeDriver: USE_NATIVE_DRIVER }),
    );
    pulseLoop.start();
    orbitLoop.start();
    return () => { pulseLoop.stop(); orbitLoop.stop(); };
  }, [active, pulse, orbit, state.accessibility.reducedMotion]);
  const c = size / 2;
  const sphereR = size * 0.29;
  const rotate = orbit.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return (
    <View accessible accessibilityLabel={active ? t('voiceOrbListening') : t('voiceOrbIdle')}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Defs>
          <RadialGradient id={`halo${uid}`} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#EC4899" stopOpacity="0.4" />
            <Stop offset="0.55" stopColor="#7C3AED" stopOpacity="0.22" />
            <Stop offset="1" stopColor="#3B3BD6" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Circle cx={c} cy={c} r={c} fill={`url(#halo${uid})`} />
        <Circle cx={c} cy={c} r={size * 0.42} fill="none" stroke="rgba(167,139,250,0.4)" strokeWidth="1.6" />
        <Circle cx={c} cy={c} r={size * 0.365} fill="none" stroke="rgba(244,114,182,0.45)" strokeWidth="2.2" />
      </Svg>
      <Animated.View style={{
        position: 'absolute', width: size, height: size,
        transform: [{ rotate }],
      }}>
        <Svg width={size} height={size}>
          <Defs>
            <SvgLinearGradient id={`orbit${uid}`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#6366F1" stopOpacity="0.15" />
              <Stop offset="0.5" stopColor="#EC4899" />
              <Stop offset="1" stopColor="#FF7A59" stopOpacity="0.2" />
            </SvgLinearGradient>
          </Defs>
          <Ellipse cx={c} cy={c} rx={size * 0.46} ry={size * 0.165} fill="none"
            stroke={`url(#orbit${uid})`} strokeWidth="3" strokeLinecap="round"
            transform={`rotate(-18 ${c} ${c})`} />
          <Circle cx={c + size * 0.435} cy={c - size * 0.145} r="5" fill="#FFB59E" />
        </Svg>
      </Animated.View>
      <Animated.View style={{ transform: [{ scale: pulse }] }}>
        <Svg width={size * 0.62} height={size * 0.62}>
          <Defs>
            <RadialGradient id={`sphere${uid}`} cx="36%" cy="30%" r="78%">
              <Stop offset="0" stopColor="#FFE3F1" />
              <Stop offset="0.22" stopColor="#F9A8D4" />
              <Stop offset="0.48" stopColor="#EC4899" />
              <Stop offset="0.74" stopColor="#7C3AED" />
              <Stop offset="1" stopColor="#2E1A7A" />
            </RadialGradient>
          </Defs>
          <Circle cx={size * 0.31} cy={size * 0.31} r={sphereR} fill={`url(#sphere${uid})`} />
          <Circle cx={size * 0.31} cy={size * 0.31} r={sphereR - 1.5} fill="none"
            stroke="rgba(255,255,255,0.4)" strokeWidth="2" />
          <Ellipse cx={size * 0.21} cy={size * 0.17} rx={size * 0.1} ry={size * 0.05}
            fill="#FFFFFF" opacity="0.8" transform={`rotate(-24 ${size * 0.21} ${size * 0.17})`} />
          <Ellipse cx={size * 0.42} cy={size * 0.47} rx={size * 0.07} ry={size * 0.032}
            fill="#FFB59E" opacity="0.55" transform={`rotate(-24 ${size * 0.42} ${size * 0.47})`} />
        </Svg>
        {icon ? (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={icon} size={size * 0.17} color="#FFFFFF" />
          </View>
        ) : null}
      </Animated.View>
      <Image source={mascotCutouts.coffee} resizeMode="contain" accessible={false}
        style={{
          position: 'absolute', bottom: -size * 0.02, right: -size * 0.04,
          width: size * 0.38, height: size * 0.38,
        }} />
      <Ionicons name="sparkles" size={15} color="rgba(255,181,158,0.95)"
        style={{ position: 'absolute', top: size * 0.1, right: size * 0.08 }} />
      <View style={{ position: 'absolute', width: 7, height: 7, borderRadius: 4, backgroundColor: '#F9A8D4', top: size * 0.72, right: size * 0.05 }} />
      <View style={{ position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: '#DDD6FE', top: size * 0.2, left: size * 0.05 }} />
    </View>
  );
}

/**
 * Consent gate for speech actions. The server answers 403
 * CONSENT_REQUIRED with {kind, policyVersion, policyText}
 * (ai_processing first, then recording for assessment); this shows
 * that exact policy, grants via POST /v1/me/consents on agreement,
 * and retries the same action — the learner never re-records or
 * re-taps because consent was missing. Non-consent errors go to
 * onError with honest copy from speechErrorInfo.
 */
export function useSpeechConsentGate(
  feature: SpeechFeature,
  onError: (message: string) => void,
  onCancel?: () => void,
) {
  const [pending, setPending] = useState<{
    info: SpeechErrorInfo;
    retry: () => Promise<void>;
  } | null>(null);
  const [granting, setGranting] = useState(false);
  const attemptsRef = useRef(0);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const run = useCallback(async (fn: () => Promise<void>): Promise<void> => {
    try {
      await fn();
      attemptsRef.current = 0;
    } catch (e) {
      const info = speechErrorInfo(e, feature);
      if (info.kind === 'consent' && info.consent && attemptsRef.current < 3) {
        attemptsRef.current += 1;
        setPending({ info, retry: () => run(fn) });
        return;
      }
      attemptsRef.current = 0;
      onErrorRef.current(info.message);
    }
  }, [feature]);

  const confirm = async () => {
    if (!pending?.info.consent || granting) return;
    setGranting(true);
    try {
      await grantSpeechConsent(pending.info.consent.kind, pending.info.consent.policyVersion);
      const retry = pending.retry;
      setPending(null);
      await retry();
    } catch (e) {
      setPending(null);
      attemptsRef.current = 0;
      onErrorRef.current(speechErrorInfo(e, feature).message);
    } finally {
      setGranting(false);
    }
  };

  const dialog = pending ? (
    <Dialog
      visible
      title={pending.info.consent?.kind === 'recording'
        ? t('speechConsentTitleRecording') : t('speechConsentTitleAi')}
      body={pending.info.message}
      confirmLabel={granting ? t('speechLoadingAudio') : t('speechConsentAgree')}
      cancelLabel={t('cancel')}
      onConfirm={() => void confirm()}
      onCancel={() => { setPending(null); attemptsRef.current = 0; onCancel?.(); }}
    >
      {pending.info.consent?.policyText ? (
        <AppText color="secondary">{tPhrase(pending.info.consent.policyText)}</AppText>
      ) : null}
      {pending.info.consent?.policyVersion ? (
        <AppText variant="caption" color="tertiary">{pending.info.consent.policyVersion}</AppText>
      ) : null}
    </Dialog>
  ) : null;

  return { run, dialog };
}

/**
 * Listen button for English material text (word, example, phrase,
 * lesson transcript): real TTS via the server, cached on this device
 * so replays are free. Playback never asks for microphone
 * permission. Unsupported platforms/demo say so instead of faking
 * audio. Errors (consent, quota, provider not configured) surface
 * inline with honest copy.
 */
export function ListenButton({ text, label, variant = 'secondary', size = 'medium' }: {
  text: string;
  label?: string;
  variant?: 'primary' | 'secondary' | 'tertiary';
  size?: 'large' | 'medium' | 'small';
}) {
  const [phase, setPhase] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; stopSpeechPlayback(); };
  }, []);
  // A new text (next word/phrase) resets state and stops old audio.
  useEffect(() => {
    setPhase('idle');
    setError(null);
    stopSpeechPlayback();
  }, [text]);
  const gate = useSpeechConsentGate('tts', (message) => {
    if (mountedRef.current) { setPhase('idle'); setError(message); }
  }, () => { if (mountedRef.current) setPhase('idle'); });
  const support = speechSupport();
  if (!support.playback) {
    return (
      <View style={{ gap: 4 }}>
        <Button title={label ?? t('speechListen')} icon="volume-mute-outline"
          variant={variant} size={size} disabled onPress={() => undefined} />
        <AppText variant="caption" color="tertiary">{support.reason}</AppText>
      </View>
    );
  }
  const onPress = () => {
    if (phase === 'playing') {
      stopSpeechPlayback();
      setPhase('idle');
      return;
    }
    if (phase === 'loading') return;
    setError(null);
    void gate.run(async () => {
      await speakText(text, (next) => {
        if (!mountedRef.current) return;
        if (next === 'loading') setPhase('loading');
        else if (next === 'playing') setPhase('playing');
      });
      if (mountedRef.current) setPhase('idle');
    });
  };
  return (
    <View style={{ gap: 4 }}>
      <Button
        title={phase === 'loading' ? t('speechLoadingAudio')
          : phase === 'playing' ? t('speechPlaying')
          : (label ?? t('speechListen'))}
        icon={phase === 'playing' ? 'stop-circle-outline' : 'volume-high-outline'}
        variant={variant} size={size} loading={phase === 'loading'}
        onPress={onPress}
      />
      {error ? (
        <AppText variant="caption" color="danger" accessibilityLiveRegion="polite">{error}</AppText>
      ) : null}
      {gate.dialog}
    </View>
  );
}

/**
 * Listening material player. With `ttsText` the transcript is read
 * aloud by real TTS (cached on device); without it this is an honest
 * transcript reader and nothing pretends to play sound (assessment
 * listening and session replay stay transcript-only).
 */
export function SamplePlayer({ title, transcript, showTranscript, ttsText }: {
  title: string; durationSeconds?: number; transcript?: string; showTranscript: boolean;
  ttsText?: string;
}) {
  const { theme } = useTheme();
  const [revealed, setRevealed] = useState(showTranscript);
  useEffect(() => { setRevealed(showTranscript); }, [showTranscript, transcript]);
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>
        <Gradient colors={theme.gradients.primary} direction="diagonal"
          style={{ width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: '#FFFFFF', ...theme.shadows.button }}>
          <View style={{ position: 'absolute', top: 6, left: 11, width: 20, height: 9, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.5)', transform: [{ rotate: '-18deg' }] }} />
          <Ionicons name={ttsText ? 'volume-high' : 'document-text'} size={25} color="#FFFFFF" />
        </Gradient>
        <View style={{ flex: 1, gap: 5 }}>
          <AppText variant="bodyMedium">{title}</AppText>
          <AppText variant="caption" color="secondary">
            {ttsText ? t('speechSampleListenNote') : t('readAlongLessonAudioIsNotAvailable')}
          </AppText>
        </View>
      </View>
      {ttsText ? (
        <ListenButton text={ttsText} label={t('speechListenTranscript')} />
      ) : null}
      {transcript ? (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Chip label={revealed ? t('hideTranscript') : t('showTranscript')} selected={revealed}
            onPress={() => setRevealed((v) => !v)} />
        </View>
      ) : null}
      {transcript && revealed ? (
        <Gradient colors={[theme.colors.lavenderSoft, theme.colors.pinkSoft]} direction="diagonal"
          style={{ borderRadius: 20, padding: 15 }}>
          <AppText>{transcript}</AppText>
        </Gradient>
      ) : null}
    </Card>
  );
}

export function StepDots({ total, current }: { total: number; current: number }) {
  const { theme } = useTheme();
  return (
    <View accessible accessibilityLabel={t('stepOf93E1', { v0: current + 1, v1: total })}
      style={{ flexDirection: 'row', gap: 7, justifyContent: 'center', alignItems: 'center' }}>
      {Array.from({ length: total }).map((_, i) => (i === current ? (
        <Gradient key={i} colors={theme.gradients.primary} style={{ width: 32, height: 9, borderRadius: 5 }} />
      ) : (
        <View key={i} style={{
          width: 9, height: 9, borderRadius: 5,
          backgroundColor: i < current ? theme.colors.violet : theme.colors.lavender,
        }} />
      )))}
    </View>
  );
}

export function ToastHost() {
  const { theme } = useTheme();
  const { state, actions } = useApp();
  if (!state.toast) return null;
  // White toast text must clear 4.5:1 at both stops: success was
  // #0E9F6E->#3ED6A4 (3.39->1.85:1, audit 71 K1); error uses deep
  // coral in both themes instead of dark-mode bright coral.
  const colors = state.toast.kind === 'error' ? ['#B42318', '#D92D20']
    : state.toast.kind === 'info' ? ['#3B3BD6', '#7C3AED'] : ['#065F46', '#067647'];
  return (
    <Pressable onPress={actions.dismissToast} accessibilityRole="button" accessibilityLiveRegion="polite" accessibilityLabel={t('notification', { v0: state.toast.message })}
      style={{ position: 'absolute', left: 28, right: 28, top: 64, zIndex: 20 }}>
      <Gradient colors={colors} direction="diagonal"
        style={{
          borderRadius: 24, paddingVertical: 13, paddingHorizontal: 16,
          flexDirection: 'row', gap: 10, alignItems: 'center', ...theme.shadows.floating,
        }}>
        <Ionicons name={state.toast.kind === 'error' ? 'alert-circle' : state.toast.kind === 'info' ? 'information-circle' : 'checkmark-circle'} size={20} color="#FFFFFF" />
        <Text style={{ color: '#FFFFFF', fontFamily: FONT.display, flex: 1, fontSize: 14 * state.accessibility.textScale }}>{state.toast.message}</Text>
      </Gradient>
    </Pressable>
  );
}

export function OfflineBanner() {
  const { state, actions } = useApp();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  if (!state.offline) return null;
  const retry = () => {
    if (retrying) return;
    if (DEMO_MODE) { actions.setOffline(false); return; }
    setRetrying(true);
    setRetryError(null);
    // Signed out (cold-start offline): re-run session restore, not an
    // authenticated bootstrap that would just 401.
    const attempt = state.session.signedIn ? actions.refreshBootstrap() : actions.retryBootstrap();
    attempt
      .then(() => { setRetryError(null); })
      .catch((e: unknown) => {
        // Stay honest: still offline, say why the retry failed
        // (timeout / server waking / unreachable copy differs).
        setRetryError(errorMessage(e, t('retryFailedTheServerStillCouldNot')));
      })
      .finally(() => setRetrying(false));
  };
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>
      <Banner tone="warning" icon="cloud-offline-outline"
        title={DEMO_MODE ? t('youAreOffline')
          : retrying ? t('tryingToReconnect')
          : retryError ? t('stillCannotReachTheServerE0DE')
          : t('connectionProblem')}
        body={DEMO_MODE
          ? t('networkFeaturesWillShowRetryStatesDrafts')
          : !state.session.signedIn
            ? t('theLERIVOServerCouldNotBeReached')
            : state.snapshotSavedAt
              ? t('youAreStillSignedInShowingYour', { v0: formatDateTime(new Date(state.snapshotSavedAt).toISOString()) })
              : retrying
                ? t('contactingTheLERIVOServerIfItWas')
                : retryError
                  ? t('dataShownIsTheLastLoadedDrafts', { v0: retryError })
                  : t('theLERIVOServerCouldNotBeReached11E0')}
        actionLabel={DEMO_MODE ? t('reconnect') : retrying ? t('trying') : retryError ? t('tryAgain') : t('retry')}
        onAction={retry} />
    </View>
  );
}
