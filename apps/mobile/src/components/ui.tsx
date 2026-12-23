// LERIVO design system — playful premium (violet × coral on warm ivory).
// Gradients, mascot and illustration are built in code from Views/icons:
// no native gradient/SVG dependency and no hotlinked imagery, so the same
// components render on web and Android. All components consume semantic
// theme tokens, support light/dark, disabled/loading states, and labels.
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Modal, Pressable, ScrollView, StyleProp,
  Switch, Text, TextInput, TextInputProps, TextStyle, View, ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { typography, TypographyVariant } from '../theme/tokens';
import { useApp } from '../state/AppContext';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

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
/** Colour at position t (0–1) across a multi-stop gradient. */
export const gradientColorAt = (colors: string[], t: number): string => {
  if (colors.length === 1) return colors[0];
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (colors.length - 1);
  const i = Math.min(colors.length - 2, Math.floor(scaled));
  return mixColor(colors[i], colors[i + 1], scaled - i);
};

/**
 * In-code gradient: interpolated colour strips clipped by the wrapper.
 * `diagonal` blends the strip colours with a translucent coral/indigo wash
 * in opposite corners so hero surfaces read violet→coral diagonally.
 */
export function Gradient({ colors, direction = 'horizontal', style, children, pointerEvents }: React.PropsWithChildren<{
  colors: string[]; direction?: 'horizontal' | 'vertical' | 'diagonal';
  style?: StyleProp<ViewStyle>; pointerEvents?: 'none' | 'auto';
}>) {
  const strips = 44;
  const vertical = direction === 'vertical';
  return (
    <View pointerEvents={pointerEvents} style={[{ overflow: 'hidden' }, style]}>
      <View style={{
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        flexDirection: vertical ? 'column' : 'row',
      }}>
        {Array.from({ length: strips }).map((_, i) => (
          <View key={i} style={{ flex: 1, backgroundColor: gradientColorAt(colors, i / (strips - 1)) }} />
        ))}
      </View>
      {direction === 'diagonal' ? (
        <>
          <View style={{ position: 'absolute', width: '75%', height: '130%', right: '-32%', bottom: '-55%', borderRadius: 999, backgroundColor: 'rgba(255,77,61,0.26)' }} />
          <View style={{ position: 'absolute', width: '60%', height: '110%', left: '-25%', top: '-55%', borderRadius: 999, backgroundColor: 'rgba(59,59,214,0.24)' }} />
          <View style={{ position: 'absolute', width: 130, height: 130, right: -34, top: -52, borderRadius: 65, borderWidth: 22, borderColor: 'rgba(255,255,255,0.14)' }} />
          <View style={{ position: 'absolute', width: 74, height: 74, left: -22, bottom: -30, borderRadius: 37, backgroundColor: 'rgba(255,181,158,0.30)' }} />
        </>
      ) : null}
      {children}
    </View>
  );
}

/** Pastel tile palette (bg + saturated icon colour), cycled by a key. */
export function pastelPair(key: string): { bg: string; fg: string } {
  const { theme } = useTheme();
  const pairs = [
    { bg: theme.colors.lavenderSoft, fg: theme.colors.violet },
    { bg: theme.colors.coralSoft, fg: theme.colors.coral },
    { bg: theme.colors.goldSoft, fg: theme.colors.gold },
    { bg: theme.colors.mintSoft, fg: theme.colors.mint },
    { bg: theme.colors.skySoft, fg: theme.colors.sky },
    { bg: theme.colors.pinkSoft, fg: theme.colors.pink },
    { bg: theme.colors.peachSoft, fg: '#E86A4A' },
    { bg: theme.colors.infoSoft, fg: theme.colors.indigo },
  ];
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return pairs[hash % pairs.length];
}

export function IconTile({ icon, size = 48, toneKey, radius }: {
  icon: IconName; size?: number; toneKey?: string; radius?: number;
}) {
  const pair = pastelPair(toneKey ?? icon);
  return (
    <View style={{
      width: size, height: size, borderRadius: radius ?? size * 0.36,
      backgroundColor: pair.bg, alignItems: 'center', justifyContent: 'center',
    }}>
      <Ionicons name={icon} size={size * 0.5} color={pair.fg} />
    </View>
  );
}

/* ---------- Text ---------- */
export function AppText({ children, variant = 'body', color, style, numberOfLines, accessibilityLabel }: React.PropsWithChildren<{
  variant?: TypographyVariant; color?: string; style?: StyleProp<TextStyle>; numberOfLines?: number; accessibilityLabel?: string;
}>) {
  const { theme } = useTheme();
  const { state } = useApp();
  const t = typography[variant];
  const scale = state.accessibility.textScale;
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
      style={[{
        color: resolved, fontSize: t.size * scale, lineHeight: t.lineHeight * scale,
        fontWeight: t.weight, letterSpacing: t.tracking,
      }, style]}
    >{children}</Text>
  );
}

/* ---------- Mascot & illustration (vector shapes in code) ---------- */
/**
 * Leri the penguin: violet hood, white face/belly, coral beak + scarf,
 * peach cheeks/feet. Pure Views so it renders identically web/Android.
 */
export function Mascot({ size = 96, bubble = false, style }: {
  size?: number; bubble?: boolean | string; style?: StyleProp<ViewStyle>;
}) {
  const s = size;
  return (
    <View accessible accessibilityLabel="Leri, the LERIVO mascot"
      style={[{ width: s * 1.18, height: s * 1.12, alignItems: 'center', justifyContent: 'flex-end' }, style]}>
      {bubble ? (
        <View style={{
          position: 'absolute', top: 0, right: 0, zIndex: 3, backgroundColor: '#FFFFFF',
          borderRadius: s * 0.16, paddingHorizontal: s * 0.11, paddingVertical: s * 0.07,
          shadowColor: '#2E1A7A', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 4,
        }}>
          {typeof bubble === 'string'
            ? <Text style={{ color: '#3B3BD6', fontWeight: '800', fontSize: Math.max(10, s * 0.13) }}>{bubble}</Text>
            : (
              <View style={{ flexDirection: 'row', gap: s * 0.045, alignItems: 'center', minHeight: s * 0.16 }}>
                {[0, 1, 2].map((i) => (
                  <View key={i} style={{ width: s * 0.055, height: s * 0.055, borderRadius: 99, backgroundColor: ['#7C3AED', '#EC4899', '#FF4D3D'][i] }} />
                ))}
              </View>
            )}
          <View style={{
            position: 'absolute', left: s * 0.1, bottom: -s * 0.045, width: s * 0.1, height: s * 0.1,
            backgroundColor: '#FFFFFF', transform: [{ rotate: '45deg' }], borderBottomRightRadius: 3,
          }} />
        </View>
      ) : null}
      {/* feet */}
      <View style={{ position: 'absolute', bottom: 0, flexDirection: 'row', gap: s * 0.3 }}>
        {[0, 1].map((i) => (
          <View key={i} style={{ width: s * 0.24, height: s * 0.09, borderRadius: 99, backgroundColor: '#FFB59E' }} />
        ))}
      </View>
      {/* wings */}
      <View style={{ position: 'absolute', left: s * 0.02, bottom: s * 0.3, width: s * 0.2, height: s * 0.42, borderRadius: 99, backgroundColor: '#5B21B6', transform: [{ rotate: '24deg' }] }} />
      <View style={{ position: 'absolute', right: s * 0.1, bottom: s * 0.34, width: s * 0.2, height: s * 0.42, borderRadius: 99, backgroundColor: '#5B21B6', transform: [{ rotate: '-38deg' }] }} />
      {/* body */}
      <Gradient colors={['#3B3BD6', '#7C3AED', '#9333EA']} direction="diagonal"
        style={{ width: s * 0.8, height: s * 0.98, borderRadius: s * 0.42, alignItems: 'center' }}>
        {/* belly */}
        <View style={{
          position: 'absolute', bottom: s * 0.06, width: s * 0.56, height: s * 0.52,
          borderRadius: s * 0.3, backgroundColor: '#FFF7ED',
        }} />
        {/* face */}
        <View style={{
          marginTop: s * 0.1, width: s * 0.6, height: s * 0.52, borderRadius: s * 0.3,
          backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
        }}>
          <View style={{ flexDirection: 'row', gap: s * 0.17, marginTop: s * 0.02 }}>
            {[0, 1].map((i) => (
              <View key={i} style={{ width: s * 0.085, height: s * 0.115, borderRadius: 99, backgroundColor: '#211D4D', alignItems: 'center' }}>
                <View style={{ width: s * 0.032, height: s * 0.032, borderRadius: 99, backgroundColor: '#FFFFFF', marginTop: s * 0.018 }} />
              </View>
            ))}
          </View>
          {/* beak */}
          <View style={{
            marginTop: s * 0.045, width: 0, height: 0, borderLeftWidth: s * 0.075, borderRightWidth: s * 0.075,
            borderTopWidth: s * 0.09, borderLeftColor: 'transparent', borderRightColor: 'transparent',
            borderTopColor: '#FF4D3D',
          }} />
          {/* cheeks */}
          <View style={{ position: 'absolute', left: s * 0.05, top: s * 0.3, width: s * 0.13, height: s * 0.075, borderRadius: 99, backgroundColor: 'rgba(255,150,130,0.65)' }} />
          <View style={{ position: 'absolute', right: s * 0.05, top: s * 0.3, width: s * 0.13, height: s * 0.075, borderRadius: 99, backgroundColor: 'rgba(255,150,130,0.65)' }} />
        </View>
        {/* scarf */}
        <View style={{
          position: 'absolute', top: s * 0.56, width: s * 0.66, height: s * 0.13,
          borderRadius: 99, backgroundColor: '#FF4D3D',
        }} />
        <View style={{
          position: 'absolute', top: s * 0.63, right: s * 0.16, width: s * 0.15, height: s * 0.26,
          borderRadius: s * 0.07, backgroundColor: '#FF6B5A', transform: [{ rotate: '10deg' }],
        }} />
      </Gradient>
      {/* tuft */}
      <View style={{ position: 'absolute', top: s * 0.02, flexDirection: 'row', gap: 2 }}>
        <View style={{ width: s * 0.09, height: s * 0.16, borderRadius: 99, backgroundColor: '#7C3AED', transform: [{ rotate: '-18deg' }] }} />
        <View style={{ width: s * 0.09, height: s * 0.18, borderRadius: 99, backgroundColor: '#FF4D3D', transform: [{ rotate: '14deg' }] }} />
      </View>
    </View>
  );
}

export function SpeechBubble({ text, tone = 'light' }: { text: string; tone?: 'light' | 'gradient' }) {
  const { theme } = useTheme();
  if (tone === 'gradient') {
    return (
      <Gradient colors={theme.gradients.primary} direction="diagonal"
        style={{ borderRadius: 20, borderBottomLeftRadius: 6, padding: 14, alignSelf: 'flex-start', maxWidth: '92%' }}>
        <AppText color="#FFFFFF" variant="bodyMedium">{text}</AppText>
      </Gradient>
    );
  }
  return (
    <View style={{
      backgroundColor: theme.colors.surface, borderRadius: 20, borderBottomLeftRadius: 6,
      padding: 14, alignSelf: 'flex-start', maxWidth: '92%', flexShrink: 1, ...theme.shadows.soft,
    }}>
      <AppText variant="bodyMedium">{text}</AppText>
    </View>
  );
}

export function LogoMark({ size = 56, wordmark = false }: { size?: number; wordmark?: boolean }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Gradient colors={theme.gradients.primary} direction="diagonal"
        style={{
          width: size, height: size, borderRadius: size * 0.34, alignItems: 'center', justifyContent: 'center',
          ...theme.shadows.button,
        }}>
        <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: size * 0.52, lineHeight: size * 0.6 }}>L</Text>
        <View style={{ position: 'absolute', right: size * 0.14, top: size * 0.14, width: size * 0.14, height: size * 0.14, borderRadius: 99, backgroundColor: '#FFB59E' }} />
      </Gradient>
      {wordmark ? (
        <View>
          <AppText variant="h2">LERIVO</AppText>
          <AppText variant="caption" color="secondary">Your voice. Your growth.</AppText>
        </View>
      ) : null}
    </View>
  );
}

/** Decorative pastel blobs/dots behind every screen (never flat). */
export function DecorBlobs({ dark = false }: { dark?: boolean }) {
  const { theme } = useTheme();
  const a = dark || theme.mode === 'dark' ? 'rgba(124,58,237,0.30)' : 'rgba(221,214,254,0.75)';
  const b = dark || theme.mode === 'dark' ? 'rgba(255,77,61,0.20)' : 'rgba(255,213,196,0.85)';
  const c = dark || theme.mode === 'dark' ? 'rgba(236,72,153,0.16)' : 'rgba(253,231,243,0.9)';
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', width: 300, height: 300, borderRadius: 150, backgroundColor: a, top: -150, right: -110 }} />
      <View style={{ position: 'absolute', width: 210, height: 210, borderRadius: 105, backgroundColor: b, top: 190, left: -130 }} />
      <View style={{ position: 'absolute', width: 260, height: 260, borderRadius: 130, backgroundColor: c, bottom: -140, right: -90 }} />
      <View style={{ position: 'absolute', width: 92, height: 92, borderRadius: 46, borderWidth: 16, borderColor: a, top: 96, left: -44 }} />
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={{
          position: 'absolute', width: 7, height: 7, borderRadius: 4,
          backgroundColor: ['#FFB59E', '#DDD6FE', '#FBCFE8', '#FDE68A'][i],
          top: 64 + i * 26, right: 26 + (i % 2) * 18, opacity: 0.9,
        }} />
      ))}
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
      <Gradient colors={theme.gradients.navy} direction="diagonal" style={[{ flex: 1 }, style]}>
        <DecorBlobs dark />
        {children}
      </Gradient>
    );
  }
  return (
    <View style={[{ flex: 1, backgroundColor: theme.colors.canvas }, style]}>
      <DecorBlobs />
      {children}
    </View>
  );
}

export function Page({ children, footer, scroll = true, dark = false }: React.PropsWithChildren<{
  footer?: React.ReactNode; scroll?: boolean; dark?: boolean;
}>) {
  const { theme } = useTheme();
  const content = (
    <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 34, gap: 18 }}>{children}</View>
  );
  return (
    <Screen dark={dark}>
      {scroll
        ? <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">{content}</ScrollView>
        : <View style={{ flex: 1 }}>{content}</View>}
      {footer ? (
        <View style={{
          paddingHorizontal: 20, paddingTop: 16, paddingBottom: 20, gap: 10,
          backgroundColor: dark ? 'rgba(23,18,59,0.92)' : theme.colors.surface,
          borderTopLeftRadius: 28, borderTopRightRadius: 28, ...theme.shadows.floating,
        }}>
          {footer}
        </View>
      ) : null}
    </Screen>
  );
}

export function ScreenHeader({ title, subtitle, onBack, right, eyebrow, dark = false }: {
  title: string; subtitle?: string; onBack?: () => void; right?: React.ReactNode;
  eyebrow?: string; dark?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 }}>
      {onBack ? (
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Go back"
          style={({ pressed }) => ({
            width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
            backgroundColor: dark ? 'rgba(255,255,255,0.14)' : theme.colors.surface,
            opacity: pressed ? 0.8 : 1, ...theme.shadows.soft,
          })}>
          <Ionicons name="chevron-back" size={22} color={dark ? '#FFFFFF' : theme.colors.textPrimary} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1, gap: 1 }}>
        {eyebrow ? <AppText variant="label" color={dark ? '#FFB59E' : 'coral'}>{eyebrow}</AppText> : null}
        <AppText variant="h2" color={dark ? '#FFFFFF' : undefined}>{title}</AppText>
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
        <Gradient colors={theme.gradients.coral} style={{ width: 9, height: 22, borderRadius: 5 }} />
        <AppText variant="h3" color={dark ? '#FFFFFF' : undefined}>{title}</AppText>
      </View>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={actionLabel}
          style={({ pressed }) => ({
            minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999,
            backgroundColor: theme.colors.lavenderSoft, opacity: pressed ? 0.8 : 1,
          })}>
          <AppText variant="bodyMedium" color="primary">{actionLabel}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

/* ---------- Buttons ---------- */
export function Button({ title, onPress, variant = 'primary', size = 'large', disabled = false, loading = false, icon, style }: {
  title: string; onPress: () => void;
  variant?: 'primary' | 'secondary' | 'tertiary' | 'destructive' | 'white';
  size?: 'large' | 'medium' | 'small';
  disabled?: boolean; loading?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const height = size === 'large' ? 56 : size === 'medium' ? 50 : 42;
  const gradient = variant === 'primary' ? theme.gradients.primary
    : variant === 'destructive' ? theme.gradients.coral : null;
  const fg = variant === 'primary' || variant === 'destructive' ? '#FFFFFF'
    : variant === 'white' ? theme.colors.violet : theme.colors.primary;
  const inner = (
    <View style={{
      minHeight: height, alignItems: 'center', justifyContent: 'center',
      paddingHorizontal: 20, flexDirection: 'row', gap: 8,
    }}>
      {loading ? <ActivityIndicator color={fg} /> : (
        <>
          {icon ? <Ionicons name={icon} size={19} color={fg} /> : null}
          <Text style={{ color: fg, fontWeight: '800', fontSize: size === 'small' ? 13 : 15, textAlign: 'center' }}>{title}</Text>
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
        borderRadius: 999, opacity: disabled ? 0.45 : pressed ? 0.88 : 1,
        transform: [{ scale: pressed && !disabled ? 0.985 : 1 }],
      }, style]}
    >
      {gradient ? (
        <Gradient colors={gradient} direction="diagonal"
          style={{ borderRadius: 999, ...theme.shadows.button }}>{inner}</Gradient>
      ) : (
        <View style={{
          borderRadius: 999,
          backgroundColor: variant === 'tertiary' ? 'transparent' : theme.colors.surface,
          borderWidth: variant === 'tertiary' ? 0 : 1.5,
          borderColor: theme.colors.lavender,
          ...(variant === 'tertiary' ? {} : theme.shadows.soft),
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
        backgroundColor: bg, opacity: pressed ? 0.8 : 1, ...theme.shadows.soft,
      })}>
      <Ionicons name={icon} size={21} color={fg} />
      {badge ? (
        <View style={{
          position: 'absolute', top: -3, right: -3, minWidth: 19, height: 19, borderRadius: 10,
          backgroundColor: theme.colors.coral, alignItems: 'center', justifyContent: 'center',
          paddingHorizontal: 4, borderWidth: 2, borderColor: theme.colors.canvas,
        }}>
          <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800' }}>{badge}</Text>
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
  const base: ViewStyle = { borderRadius: theme.radius.xl, padding: 20, gap: 12 };
  let inner: React.ReactNode;
  if (tone === 'deep' || tone === 'hero') {
    inner = (
      <Gradient colors={tone === 'hero' ? theme.gradients.hero : theme.gradients.navy} direction="diagonal"
        style={[base, theme.shadows.floating, style]}>{children}</Gradient>
    );
  } else if (tone === 'soft' || tone === 'peach') {
    inner = (
      <Gradient colors={tone === 'peach' ? [theme.colors.peachSoft, theme.colors.pinkSoft] : theme.gradients.soft}
        style={[base, theme.shadows.soft, style]}>{children}</Gradient>
    );
  } else {
    inner = (
      <View style={[base, {
        backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border,
        ...theme.shadows.card,
      }, style]}>{children}</View>
    );
  }
  if (!onPress) return <>{inner}</>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] })}>
      {inner}
    </Pressable>
  );
}

/**
 * Signature hero surface: violet→coral gradient, decorative rings/blobs,
 * sparkles, optional mascot and eyebrow/title/subtitle. Children render
 * below the heading (actions, stats, progress…).
 */
export function HeroCard({ eyebrow, title, subtitle, mascot = false, bubble, gradient = 'hero', children, onPress, accessibilityLabel, style }: React.PropsWithChildren<{
  eyebrow?: string; title?: string; subtitle?: string;
  mascot?: boolean; bubble?: boolean | string;
  gradient?: 'hero' | 'navy' | 'coral' | 'primary';
  onPress?: () => void; accessibilityLabel?: string; style?: StyleProp<ViewStyle>;
}>) {
  const { theme } = useTheme();
  const colors = gradient === 'navy' ? theme.gradients.navy
    : gradient === 'coral' ? theme.gradients.coral
    : gradient === 'primary' ? theme.gradients.primary : theme.gradients.hero;
  const inner = (
    <Gradient colors={colors} direction="diagonal"
      style={[{ borderRadius: theme.radius.xxl, padding: 22, gap: 12, ...theme.shadows.floating }, style]}>
      <Ionicons name="sparkles" size={20} color="rgba(255,255,255,0.75)"
        style={{ position: 'absolute', top: 16, right: mascot ? 118 : 18 }} />
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <View style={{ flex: 1, gap: 6 }}>
          {eyebrow ? (
            <View style={{
              alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.22)',
              borderRadius: 999, paddingHorizontal: 11, paddingVertical: 4,
            }}>
              <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800', letterSpacing: 1.1 }}>{eyebrow}</Text>
            </View>
          ) : null}
          {title ? <AppText variant="h2" color="#FFFFFF">{title}</AppText> : null}
          {subtitle ? <AppText color={theme.colors.onGradientSoft}>{subtitle}</AppText> : null}
        </View>
        {mascot ? <Mascot size={104} bubble={bubble} /> : null}
      </View>
      {children}
    </Gradient>
  );
  if (!onPress) return inner;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? title}
      style={({ pressed }) => ({ opacity: pressed ? 0.92 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] })}>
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
          <View style={{ width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.coralSoft }}>
            <Ionicons name={icon} size={21} color={theme.colors.coral} />
          </View>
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
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 58 }}>
      {icon ? <IconTile icon={icon} size={46} /> : null}
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="bodyMedium">{title}</AppText>
        {subtitle ? <AppText variant="caption" color="secondary">{subtitle}</AppText> : null}
      </View>
      <Switch value={value} onValueChange={onValueChange} accessibilityLabel={title}
        trackColor={{ false: theme.colors.lavender, true: theme.colors.violet }}
        thumbColor="#FFFFFF" />
    </View>
  );
}

export function StatCard({ icon, value, label, toneKey, onPress }: {
  icon: IconName; value: string; label: string; toneKey?: string; onPress?: () => void;
}) {
  const inner = (
    <Card style={{ flex: 1, padding: 16, gap: 8 }} onPress={onPress} accessibilityLabel={`${label}: ${value}`}>
      <IconTile icon={icon} size={42} toneKey={toneKey ?? label} />
      <AppText variant="h3">{value}</AppText>
      <AppText variant="caption" color="secondary">{label}</AppText>
    </Card>
  );
  return <View style={{ flex: 1 }}>{inner}</View>;
}

/* ---------- Inputs ---------- */
export function Field({ label, error, hint, secure, dark = false, ...props }: TextInputProps & {
  label: string; error?: string; hint?: string; secure?: boolean; dark?: boolean;
}) {
  const { theme } = useTheme();
  const [show, setShow] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="label" color={dark ? '#C9C2E8' : 'secondary'}>{label.toUpperCase()}</AppText>
      <View style={{
        flexDirection: 'row', alignItems: 'center', borderRadius: 18, borderWidth: 2,
        borderColor: error ? theme.colors.coral : focused ? theme.colors.violet : 'transparent',
        backgroundColor: theme.colors.surface, paddingHorizontal: 16, ...theme.shadows.soft,
      }}>
        <TextInput
          {...props}
          secureTextEntry={secure && !show}
          placeholderTextColor={theme.colors.textTertiary}
          accessibilityLabel={label}
          onFocus={(e) => { setFocused(true); props.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); props.onBlur?.(e); }}
          style={[{ flex: 1, minHeight: props.multiline ? 110 : 54, color: theme.colors.textPrimary, fontSize: 15, fontWeight: '600', paddingVertical: 12, textAlignVertical: props.multiline ? 'top' : 'center' }, props.style]}
        />
        {secure ? (
          <Pressable onPress={() => setShow((v) => !v)} accessibilityRole="button"
            accessibilityLabel={show ? 'Hide password' : 'Show password'}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={21} color={theme.colors.violet} />
          </Pressable>
        ) : null}
      </View>
      {error ? <AppText variant="caption" color="danger">{error}</AppText>
        : hint ? <AppText variant="caption" color={dark ? '#9890C4' : 'tertiary'}>{hint}</AppText> : null}
    </View>
  );
}

export function SearchField({ value, onChangeText, placeholder }: { value: string; onChangeText: (v: string) => void; placeholder: string }) {
  const { theme } = useTheme();
  return (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 999,
      backgroundColor: theme.colors.surface, paddingHorizontal: 18, ...theme.shadows.soft,
    }}>
      <Ionicons name="search" size={19} color={theme.colors.coral} />
      <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder}
        placeholderTextColor={theme.colors.textTertiary} accessibilityLabel={placeholder}
        returnKeyType="search"
        style={{ flex: 1, minHeight: 54, color: theme.colors.textPrimary, fontSize: 15, fontWeight: '600' }} />
      {value ? (
        <Pressable onPress={() => onChangeText('')} accessibilityRole="button" accessibilityLabel="Clear search"
          style={{ width: 36, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="close-circle" size={19} color={theme.colors.textTertiary} />
        </Pressable>
      ) : null}
    </View>
  );
}

/* ---------- Chips, choices, segmented ---------- */
export function Chip({ label, selected, onPress, icon }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName }) {
  const { theme } = useTheme();
  const content = selected ? (
    <Gradient colors={theme.gradients.primary} direction="diagonal"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 42, paddingHorizontal: 16, borderRadius: 999, ...theme.shadows.button }}>
      <Ionicons name="checkmark" size={15} color="#FFFFFF" />
      <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>{label}</Text>
    </Gradient>
  ) : (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 42, paddingHorizontal: 16, borderRadius: 999,
      backgroundColor: theme.colors.surface, borderWidth: 1.5, borderColor: theme.colors.border, ...theme.shadows.soft,
    }}>
      {icon ? <Ionicons name={icon} size={15} color={theme.colors.coral} /> : null}
      <Text style={{ color: theme.colors.textPrimary, fontWeight: '700', fontSize: 13 }}>{label}</Text>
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
  return (
    <Pressable onPress={onPress} accessibilityRole={multi ? 'checkbox' : 'radio'} accessibilityLabel={title}
      accessibilityState={{ checked: selected, selected }}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 66, padding: 15,
        borderRadius: 22, borderWidth: 2,
        borderColor: selected ? theme.colors.violet : 'transparent',
        backgroundColor: selected ? theme.colors.lavenderSoft : theme.colors.surface,
        opacity: pressed ? 0.88 : 1, ...theme.shadows.soft,
      })}>
      {icon ? <IconTile icon={icon} size={46} toneKey={title} /> : null}
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="bodyMedium">{title}</AppText>
        {subtitle ? <AppText variant="caption" color="secondary">{subtitle}</AppText> : null}
      </View>
      {selected ? (
        <Gradient colors={theme.gradients.primary} style={{
          width: 28, height: 28, borderRadius: multi ? 9 : 14, alignItems: 'center', justifyContent: 'center',
        }}>
          <Ionicons name="checkmark" size={16} color="#FFFFFF" />
        </Gradient>
      ) : (
        <View style={{
          width: 28, height: 28, borderRadius: multi ? 9 : 14,
          borderWidth: 2, borderColor: theme.colors.lavender, backgroundColor: theme.colors.surface,
        }} />
      )}
    </Pressable>
  );
}

export function SegmentedControl<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void;
}) {
  const { theme } = useTheme();
  return (
    <View style={{
      flexDirection: 'row', backgroundColor: theme.colors.lavenderSoft,
      borderRadius: 999, padding: 5, gap: 5,
    }}>
      {options.map((opt) => {
        const active = opt.value === value;
        const label = (
          <Text style={{ fontWeight: '800', fontSize: 13, color: active ? '#FFFFFF' : theme.colors.textSecondary }}>
            {opt.label}
          </Text>
        );
        return (
          <Pressable key={opt.value} onPress={() => onChange(opt.value)} accessibilityRole="button"
            accessibilityLabel={opt.label} accessibilityState={{ selected: active }}
            style={{ flex: 1 }}>
            {active ? (
              <Gradient colors={theme.gradients.primary} direction="diagonal"
                style={{ minHeight: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}>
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
export function ProgressBar({ value, label, color, onDark = false }: {
  value: number; label?: string; color?: string; onDark?: boolean;
}) {
  const { theme } = useTheme();
  const pct = Math.max(0, Math.min(100, value));
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label ?? 'Progress'}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}
      style={{
        height: 11, borderRadius: 999, overflow: 'hidden',
        backgroundColor: onDark ? 'rgba(255,255,255,0.25)' : theme.colors.lavenderSoft,
      }}>
      {color ? (
        <View style={{ width: `${pct}%`, height: 11, backgroundColor: color, borderRadius: 999 }} />
      ) : (
        <Gradient colors={theme.gradients.primary} style={{ width: `${pct}%`, height: 11, borderRadius: 999 }} />
      )}
    </View>
  );
}

/** Gradient dot ring (XP / score ring): filled dots sweep indigo→coral. */
export function CircularProgress({ value, size = 96, label, sublabel, onDark = false }: {
  value: number; size?: number; label: string; sublabel?: string; onDark?: boolean;
}) {
  const { theme } = useTheme();
  const pct = Math.max(0, Math.min(100, value));
  const dots = 40;
  const filled = Math.round((pct / 100) * dots);
  const dot = Math.max(5, size * 0.082);
  const radius = size / 2 - dot / 2 - 1;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{
        position: 'absolute', width: size - dot * 2.4, height: size - dot * 2.4, borderRadius: 999,
        backgroundColor: onDark ? 'rgba(255,255,255,0.14)' : theme.colors.surface, ...theme.shadows.soft,
      }} />
      {Array.from({ length: dots }).map((_, i) => {
        const angle = (i / dots) * Math.PI * 2 - Math.PI / 2;
        const active = i < filled;
        return (
          <View key={i} style={{
            position: 'absolute',
            left: size / 2 + Math.cos(angle) * radius - dot / 2,
            top: size / 2 + Math.sin(angle) * radius - dot / 2,
            width: dot, height: dot, borderRadius: dot / 2,
            backgroundColor: active
              ? gradientColorAt(theme.gradients.ring, i / (dots - 1))
              : onDark ? 'rgba(255,255,255,0.28)' : theme.colors.lavender,
            opacity: active ? 1 : 0.55,
          }} />
        );
      })}
      <AppText variant={size >= 110 ? 'h2' : 'h3'} color={onDark ? '#FFFFFF' : undefined}>{label}</AppText>
      {sublabel ? <AppText variant="caption" color={onDark ? '#E9E2FF' : 'secondary'}>{sublabel}</AppText> : null}
    </View>
  );
}
export const ProgressRing = CircularProgress;

export function SkillBar({ label, score }: { label: string; score: number }) {
  const { theme } = useTheme();
  const pair = pastelPair(label);
  return (
    <View style={{ gap: 7 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <AppText variant="bodyMedium">{label}</AppText>
        <View style={{ backgroundColor: pair.bg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 }}>
          <Text style={{ color: pair.fg, fontWeight: '800', fontSize: 12 }}>{score}/100</Text>
        </View>
      </View>
      <ProgressBar value={score} label={`${label} ${score} of 100`} />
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
    danger: [theme.colors.coralSoft, theme.colors.coral],
    info: [theme.colors.infoSoft, theme.colors.indigo],
    coral: [theme.colors.coral, '#FFFFFF'],
    peach: [theme.colors.peachSoft, '#E86A4A'],
    white: ['rgba(255,255,255,0.24)', '#FFFFFF'],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={{ alignSelf: 'flex-start', backgroundColor: bg, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5 }}>
      <Text style={{ color: fg, fontSize: 11, fontWeight: '800' }}>{label}</Text>
    </View>
  );
}

export function Avatar({ initials, size = 48 }: { initials: string; size?: number }) {
  const { theme } = useTheme();
  return (
    <Gradient colors={theme.gradients.primary} direction="diagonal"
      style={{
        width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        borderWidth: 2.5, borderColor: '#FFFFFF', ...theme.shadows.soft,
      }}>
      <Text accessible accessibilityLabel={`Avatar ${initials}`}
        style={{ color: '#FFFFFF', fontWeight: '800', fontSize: size * 0.36 }}>{initials}</Text>
    </Gradient>
  );
}

export function TutorAvatar({ size = 72, status }: { size?: number; status?: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: 7 }}>
      <View style={{
        width: size, height: size, borderRadius: size / 2, backgroundColor: theme.colors.lavenderSoft,
        alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
        borderWidth: 2.5, borderColor: '#FFFFFF', ...theme.shadows.soft,
      }}>
        <Mascot size={size * 0.92} />
      </View>
      {status ? <Badge label={status} tone="success" /> : null}
    </View>
  );
}

/** Pastel achievement medallion (earned = gradient ring, locked = muted). */
export function AchievementBadge({ icon, label, sublabel, earned = true, toneKey }: {
  icon: IconName; label: string; sublabel?: string; earned?: boolean; toneKey?: string;
}) {
  const { theme } = useTheme();
  const pair = pastelPair(toneKey ?? label);
  return (
    <View accessible accessibilityLabel={`${label}${earned ? ', earned' : ', not earned yet'}`}
      style={{ flex: 1, alignItems: 'center', gap: 6 }}>
      {earned ? (
        <Gradient colors={theme.gradients.primary} direction="diagonal"
          style={{ width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', ...theme.shadows.button }}>
          <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: pair.bg, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={icon} size={25} color={pair.fg} />
          </View>
        </Gradient>
      ) : (
        <View style={{
          width: 62, height: 62, borderRadius: 31, backgroundColor: theme.colors.surfaceSubtle,
          alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: theme.colors.border,
        }}>
          <Ionicons name="lock-closed" size={22} color={theme.colors.textTertiary} />
        </View>
      )}
      <AppText variant="caption" style={{ textAlign: 'center', fontWeight: '800' }}>{label}</AppText>
      {sublabel ? <AppText variant="caption" color="tertiary" style={{ textAlign: 'center' }}>{sublabel}</AppText> : null}
    </View>
  );
}

/** Gradient bar chart (violet→coral across bars, tallest in coral). */
export function BarChart({ data, height = 118, unit = '' }: {
  data: { label: string; value: number }[]; height?: number; unit?: string;
}) {
  const { theme } = useTheme();
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height }}>
      {data.map((bar, i) => {
        const isMax = bar.value === max;
        return (
          <View key={`${bar.label}-${i}`} style={{ flex: 1, alignItems: 'center', gap: 6, justifyContent: 'flex-end', height: '100%' }}>
            <AppText variant="caption" color={isMax ? 'coral' : 'secondary'} style={{ fontWeight: '800' }}>
              {bar.value}{unit}
            </AppText>
            <Gradient
              colors={isMax ? theme.gradients.coral : [gradientColorAt(theme.gradients.ring, data.length <= 1 ? 0 : i / (data.length - 1)), gradientColorAt(theme.gradients.ring, Math.min(1, (i + 0.7) / Math.max(1, data.length - 1)))]}
              direction="vertical"
              style={{
                width: '72%', borderRadius: 9,
                height: Math.max(12, (bar.value / max) * (height - 52)),
                opacity: bar.value === 0 ? 0.35 : 1,
              }}
            />
            <AppText variant="caption" color="secondary">{bar.label}</AppText>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Winding-path node: colourful circle node + label card, alternating sides.
 * Dotted connectors are drawn by the screen between nodes.
 */
export function PathNode({ state, title, subtitle, level, icon, align = 'left', onPress }: {
  state: 'completed' | 'in-progress' | 'available' | 'locked' | 'review';
  title: string; subtitle: string; level?: string; icon: IconName;
  align?: 'left' | 'right'; onPress?: () => void;
}) {
  const { theme } = useTheme();
  const pair = pastelPair(title);
  const node = state === 'in-progress' ? (
    <Gradient colors={theme.gradients.coral} direction="diagonal"
      style={{ width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: '#FFFFFF', ...theme.shadows.glow }}>
      <Ionicons name={icon} size={30} color="#FFFFFF" />
    </Gradient>
  ) : state === 'completed' ? (
    <Gradient colors={theme.gradients.primary} direction="diagonal"
      style={{ width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: '#FFFFFF', ...theme.shadows.button }}>
      <Ionicons name="checkmark" size={28} color="#FFFFFF" />
    </Gradient>
  ) : state === 'locked' ? (
    <View style={{
      width: 56, height: 56, borderRadius: 28, backgroundColor: theme.colors.surfaceSubtle,
      alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: theme.colors.border,
    }}>
      <Ionicons name="lock-closed" size={22} color={theme.colors.textTertiary} />
    </View>
  ) : (
    <View style={{
      width: 60, height: 60, borderRadius: 30, backgroundColor: pair.bg,
      alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: '#FFFFFF', ...theme.shadows.soft,
    }}>
      <Ionicons name={icon} size={27} color={pair.fg} />
    </View>
  );
  const label = (
    <View style={{ flex: 1, gap: 3, alignItems: align === 'right' ? 'flex-end' : 'flex-start' }}>
      <View style={{ flexDirection: 'row', gap: 7, alignItems: 'center', flexWrap: 'wrap', justifyContent: align === 'right' ? 'flex-end' : 'flex-start' }}>
        {state === 'in-progress' ? <Badge label="Current" tone="coral" /> : null}
        {level ? <Badge label={level} /> : null}
      </View>
      <AppText variant="bodyMedium" style={{ textAlign: align === 'right' ? 'right' : 'left' }}>{title}</AppText>
      <AppText variant="caption" color="secondary" style={{ textAlign: align === 'right' ? 'right' : 'left' }}>{subtitle}</AppText>
    </View>
  );
  const row = (
    <View style={{
      flexDirection: align === 'right' ? 'row-reverse' : 'row', alignItems: 'center', gap: 14,
      paddingHorizontal: align === 'right' ? 0 : 6, paddingLeft: align === 'right' ? 44 : 6, paddingRight: align === 'right' ? 6 : 44,
    }}>
      {node}
      {label}
    </View>
  );
  if (!onPress) return row;
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      accessibilityLabel={`${title}, ${state}`}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>{row}</Pressable>
  );
}

/** Dotted winding connector between path nodes. */
export function PathConnector({ flip = false }: { flip?: boolean }) {
  const { theme } = useTheme();
  return (
    <View pointerEvents="none" style={{ height: 44, justifyContent: 'center' }}>
      {Array.from({ length: 9 }).map((_, i) => {
        const t = i / 8;
        const x = flip ? 78 - Math.sin(t * Math.PI) * 46 : 22 + Math.sin(t * Math.PI) * 46;
        return (
          <View key={i} style={{
            position: 'absolute', left: `${x}%`, top: t * 38, width: 6, height: 6, borderRadius: 3,
            backgroundColor: gradientColorAt(theme.gradients.ring, t), opacity: 0.75,
          }} />
        );
      })}
    </View>
  );
}

/* ---------- Feedback states ---------- */
export function Banner({ title, body, tone = 'info', icon = 'information-circle-outline', actionLabel, onAction }: {
  title: string; body?: string; tone?: 'info' | 'success' | 'warning' | 'danger';
  icon?: IconName; actionLabel?: string; onAction?: () => void;
}) {
  const { theme } = useTheme();
  const map = {
    info: [theme.colors.infoSoft, theme.colors.indigo],
    success: [theme.colors.mintSoft, theme.colors.mint],
    warning: [theme.colors.goldSoft, theme.colors.warning],
    danger: [theme.colors.coralSoft, theme.colors.coral],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View accessible accessibilityLabel={`${title}. ${body ?? ''}`}
      style={{ backgroundColor: bg, borderRadius: 22, padding: 16, flexDirection: 'row', gap: 12 }}>
      <View style={{ width: 42, height: 42, borderRadius: 15, backgroundColor: theme.colors.surface, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={21} color={fg} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="bodyMedium">{title}</AppText>
        {body ? <AppText variant="caption" color="secondary">{body}</AppText> : null}
        {actionLabel && onAction ? (
          <Pressable onPress={onAction} accessibilityRole="button" style={{ minHeight: 40, justifyContent: 'center' }}>
            <AppText variant="bodyMedium" color="primary">{actionLabel}</AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function EmptyState({ icon, title, body, actionLabel, onAction }: {
  icon: IconName; title: string; body: string; actionLabel?: string; onAction?: () => void;
}) {
  return (
    <Card tone="soft" style={{ alignItems: 'center', paddingVertical: 28 }}>
      <Mascot size={84} bubble />
      <AppText variant="h4" style={{ textAlign: 'center' }}>{title}</AppText>
      <AppText color="secondary" style={{ textAlign: 'center' }}>{body}</AppText>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Ionicons name={icon} size={16} color="#FF4D3D" />
        <AppText variant="caption" color="tertiary">Leri is cheering you on</AppText>
      </View>
      {actionLabel && onAction ? <Button title={actionLabel} onPress={onAction} size="medium" /> : null}
    </Card>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <EmptyState icon="cloud-offline-outline" title="Something went wrong" body={message}
      actionLabel="Try again" onAction={onRetry} />
  );
}

export function Skeleton({ height = 92 }: { height?: number }) {
  const { theme } = useTheme();
  const { state } = useApp();
  const opacity = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    if (state.accessibility.reducedMotion) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.9, duration: 650, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0.45, duration: 650, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [opacity, state.accessibility.reducedMotion]);
  return (
    <Animated.View accessible accessibilityLabel="Loading"
      style={{ height, borderRadius: theme.radius.xl, backgroundColor: theme.colors.lavenderSoft, opacity }} />
  );
}

export function LoadingList({ count = 3 }: { count?: number }) {
  return <View style={{ gap: 14 }}>{Array.from({ length: count }).map((_, i) => <Skeleton key={i} />)}</View>;
}

/* ---------- Dialog & sheet ---------- */
export function Dialog({ visible, title, body, confirmLabel, cancelLabel = 'Cancel', destructive = false, onConfirm, onCancel, children }: React.PropsWithChildren<{
  visible: boolean; title: string; body?: string; confirmLabel: string; cancelLabel?: string;
  destructive?: boolean; onConfirm: () => void; onCancel: () => void;
}>) {
  const { theme } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={{ flex: 1, backgroundColor: 'rgba(23,18,59,0.55)', justifyContent: 'center', padding: 24 }}>
        <View accessible accessibilityLabel={title}
          style={{ backgroundColor: theme.colors.elevated, borderRadius: 30, padding: 24, gap: 13, ...theme.shadows.floating }}>
          <View style={{ alignItems: 'center' }}><Mascot size={64} /></View>
          <AppText variant="h3" style={{ textAlign: 'center' }}>{title}</AppText>
          {body ? <AppText color="secondary" style={{ textAlign: 'center' }}>{body}</AppText> : null}
          {children}
          <Button title={confirmLabel} onPress={onConfirm} variant={destructive ? 'destructive' : 'primary'} />
          <Button title={cancelLabel} onPress={onCancel} variant="tertiary" />
        </View>
      </View>
    </Modal>
  );
}

export function BottomSheet({ visible, title, onClose, children }: React.PropsWithChildren<{
  visible: boolean; title: string; onClose: () => void;
}>) {
  const { theme } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(23,18,59,0.45)', justifyContent: 'flex-end' }} onPress={onClose}
        accessibilityLabel="Close sheet">
        <Pressable onPress={() => undefined} accessible={false}
          style={{ backgroundColor: theme.colors.elevated, borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 24, gap: 13, ...theme.shadows.floating }}>
          <View style={{ width: 48, height: 5, borderRadius: 3, backgroundColor: theme.colors.lavender, alignSelf: 'center' }} />
          <AppText variant="h3">{title}</AppText>
          {children}
          <Button title="Close" onPress={onClose} variant="secondary" />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/* ---------- Audio / voice visuals ---------- */
export function Waveform({ active, bars = 28, dark = false }: { active: boolean; bars?: number; dark?: boolean }) {
  const { theme } = useTheme();
  const { state } = useApp();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active || state.accessibility.reducedMotion) return;
    const id = setInterval(() => setTick((t) => t + 1), 180);
    return () => clearInterval(id);
  }, [active, state.accessibility.reducedMotion]);
  return (
    <View accessible accessibilityLabel={active ? 'Voice activity indicator, active' : 'Voice activity indicator, idle'}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3.5, height: 58 }}>
      {Array.from({ length: bars }).map((_, i) => {
        const wave = active
          ? 12 + Math.abs(Math.sin((i + tick) * 0.65)) * 42 * (0.45 + Math.sin((i / bars) * Math.PI) * 0.55)
          : 9 + Math.abs(Math.sin(i * 0.9)) * 16;
        return (
          <View key={i} style={{
            width: 4.5, height: wave, borderRadius: 3,
            backgroundColor: active || dark
              ? gradientColorAt(theme.gradients.ring, bars <= 1 ? 0 : i / (bars - 1))
              : theme.colors.lavender,
            opacity: active ? 1 : 0.75,
          }} />
        );
      })}
    </View>
  );
}

/** Glowing voice orb for the dark navy tutor surface. */
export function VoiceOrb({ size = 190, active = true, icon = 'mic' }: {
  size?: number; active?: boolean; icon?: IconName | null;
}) {
  const { theme } = useTheme();
  const { state } = useApp();
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!active || state.accessibility.reducedMotion) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1.06, duration: 1100, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 1100, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [active, pulse, state.accessibility.reducedMotion]);
  return (
    <View accessible accessibilityLabel={active ? 'Voice orb, listening' : 'Voice orb, idle'}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(124,58,237,0.22)' }} />
      <View style={{ position: 'absolute', width: size * 0.84, height: size * 0.84, borderRadius: size / 2, borderWidth: 2, borderColor: 'rgba(167,139,250,0.55)' }} />
      <View style={{ position: 'absolute', width: size * 0.72, height: size * 0.72, borderRadius: size / 2, backgroundColor: 'rgba(255,77,61,0.18)' }} />
      <Animated.View style={{ transform: [{ scale: pulse }] }}>
        <Gradient colors={['#3B3BD6', '#7C3AED', '#EC4899', '#FF4D3D']} direction="diagonal"
          style={{
            width: size * 0.58, height: size * 0.58, borderRadius: size / 2,
            alignItems: 'center', justifyContent: 'center', ...theme.shadows.glow,
          }}>
          <View style={{
            position: 'absolute', top: size * 0.07, left: size * 0.1, width: size * 0.2, height: size * 0.12,
            borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.5)', transform: [{ rotate: '-24deg' }],
          }} />
          {icon ? <Ionicons name={icon} size={size * 0.2} color="#FFFFFF" /> : null}
        </Gradient>
      </Animated.View>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{
          position: 'absolute', width: 8, height: 8, borderRadius: 4,
          backgroundColor: ['#FFB59E', '#F9A8D4', '#DDD6FE'][i],
          top: size * (0.08 + i * 0.3), right: size * (0.04 + (i % 2) * 0.08),
        }} />
      ))}
    </View>
  );
}

/** Local sample player: controls advance a progress timer and reveal the
 *  transcript. No audio file is bundled, so it is labelled honestly. */
export function SamplePlayer({ title, durationSeconds, transcript, showTranscript }: {
  title: string; durationSeconds: number; transcript?: string; showTranscript: boolean;
}) {
  const { theme } = useTheme();
  const { state, actions } = useApp();
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [speed, setSpeed] = useState(state.accessibility.audioSpeed);
  const [revealed, setRevealed] = useState(showTranscript);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setElapsed((e) => {
      const next = e + speed;
      if (next >= durationSeconds) { setPlaying(false); return durationSeconds; }
      return next;
    }), 500);
    return () => clearInterval(id);
  }, [playing, speed, durationSeconds]);
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>
        <Pressable
          onPress={() => { if (elapsed >= durationSeconds) setElapsed(0); setPlaying((p) => !p); }}
          accessibilityRole="button" accessibilityLabel={playing ? `Pause ${title}` : `Play ${title}`}
          style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
          <Gradient colors={theme.gradients.primary} direction="diagonal"
            style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', ...theme.shadows.button }}>
            <Ionicons name={playing ? 'pause' : 'play'} size={25} color="#FFFFFF" />
          </Gradient>
        </Pressable>
        <View style={{ flex: 1, gap: 5 }}>
          <AppText variant="bodyMedium">{title}</AppText>
          <Waveform active={playing} bars={22} />
          <ProgressBar value={(elapsed / durationSeconds) * 100} label={`${title} progress`} />
          <AppText variant="caption" color="secondary">{fmt(elapsed)} / {fmt(durationSeconds)} · Demo sample — no audio file in this build; follow the transcript.</AppText>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {[0.75, 1, 1.25].map((s) => (
          <Chip key={s} label={`${s}×`} selected={speed === s} onPress={() => setSpeed(s)} />
        ))}
        <Chip label="Replay" icon="refresh-outline" onPress={() => { setElapsed(0); setPlaying(true); }} />
        {transcript ? (
          <Chip label={revealed ? 'Hide transcript' : 'Show transcript'} selected={revealed}
            onPress={() => setRevealed((v) => !v)} />
        ) : null}
      </View>
      {transcript && revealed ? (
        <View style={{ backgroundColor: theme.colors.lavenderSoft, borderRadius: 18, padding: 14 }}>
          <AppText>{transcript}</AppText>
        </View>
      ) : null}
      <Button title="Report audio issue" variant="tertiary" size="small"
        onPress={() => { actions.reportContent(title); actions.showToast('Thanks — audio issue noted for review.', 'info'); }} />
    </Card>
  );
}

export function StepDots({ total, current }: { total: number; current: number }) {
  const { theme } = useTheme();
  return (
    <View accessible accessibilityLabel={`Step ${current + 1} of ${total}`}
      style={{ flexDirection: 'row', gap: 7, justifyContent: 'center', alignItems: 'center' }}>
      {Array.from({ length: total }).map((_, i) => (i === current ? (
        <Gradient key={i} colors={theme.gradients.primary} style={{ width: 30, height: 9, borderRadius: 5 }} />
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
  const bg = state.toast.kind === 'error' ? theme.colors.coral
    : state.toast.kind === 'info' ? theme.colors.indigo : theme.colors.mint;
  return (
    <Pressable onPress={actions.dismissToast} accessibilityRole="button" accessibilityLabel={`Notification: ${state.toast.message}`}
      style={{
        position: 'absolute', left: 20, right: 20, bottom: 104, backgroundColor: bg,
        borderRadius: 999, paddingVertical: 14, paddingHorizontal: 18,
        flexDirection: 'row', gap: 10, alignItems: 'center', ...theme.shadows.floating,
      }}>
      <Ionicons name={state.toast.kind === 'error' ? 'alert-circle' : 'checkmark-circle'} size={20} color="#FFFFFF" />
      <Text style={{ color: '#FFFFFF', fontWeight: '800', flex: 1 }}>{state.toast.message}</Text>
    </Pressable>
  );
}

export function OfflineBanner() {
  const { state, actions } = useApp();
  if (!state.offline) return null;
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>
      <Banner tone="warning" icon="cloud-offline-outline" title="You are offline (simulated)"
        body="Network features will show retry states. Drafts stay on screen."
        actionLabel="Reconnect" onAction={() => actions.setOffline(false)} />
    </View>
  );
}
