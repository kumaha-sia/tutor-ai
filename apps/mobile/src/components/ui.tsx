// Design-system components (spec §6). All consume semantic theme tokens,
// support light/dark, disabled/loading states, and accessibility labels.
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
    : color === 'success' ? theme.colors.success
    : color === 'danger' ? theme.colors.danger
    : color === 'warning' ? theme.colors.warning
    : color || theme.colors.textPrimary;
  return (
    <Text
      numberOfLines={numberOfLines}
      accessibilityLabel={accessibilityLabel}
      style={[{ color: resolved, fontSize: t.size * scale, lineHeight: t.lineHeight * scale, fontWeight: t.weight }, style]}
    >{children}</Text>
  );
}

/* ---------- Layout ---------- */
export function Screen({ children, style }: React.PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const { theme } = useTheme();
  return <View style={[{ flex: 1, backgroundColor: theme.colors.canvas }, style]}>{children}</View>;
}

export function Page({ children, footer, scroll = true }: React.PropsWithChildren<{ footer?: React.ReactNode; scroll?: boolean }>) {
  const { theme } = useTheme();
  const content = <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 28, gap: 16 }}>{children}</View>;
  return (
    <Screen>
      {scroll ? <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">{content}</ScrollView> : content}
      {footer ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 18, gap: 10, borderTopWidth: 1, borderTopColor: theme.colors.border, backgroundColor: theme.colors.canvas }}>
          {footer}
        </View>
      ) : null}
    </Screen>
  );
}

export function ScreenHeader({ title, subtitle, onBack, right }: {
  title: string; subtitle?: string; onBack?: () => void; right?: React.ReactNode;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
      {onBack ? (
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Go back"
          style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border }}>
          <Ionicons name="chevron-back" size={22} color={theme.colors.textPrimary} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1 }}>
        <AppText variant="h2">{title}</AppText>
        {subtitle ? <AppText color="secondary">{subtitle}</AppText> : null}
      </View>
      {right}
    </View>
  );
}

export function SectionHeader({ title, actionLabel, onAction }: { title: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <AppText variant="h4">{title}</AppText>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }}>
          <AppText variant="bodyMedium" color="primary">{actionLabel}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

/* ---------- Buttons ---------- */
export function Button({ title, onPress, variant = 'primary', size = 'large', disabled = false, loading = false, icon, style }: {
  title: string; onPress: () => void;
  variant?: 'primary' | 'secondary' | 'tertiary' | 'destructive';
  size?: 'large' | 'medium' | 'small';
  disabled?: boolean; loading?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const height = size === 'large' ? 52 : size === 'medium' ? 48 : 40;
  const bg = variant === 'primary' ? theme.colors.primary
    : variant === 'destructive' ? theme.colors.danger
    : variant === 'secondary' ? theme.colors.primarySoft : 'transparent';
  const fg = variant === 'primary' || variant === 'destructive' ? '#FFFFFF' : theme.colors.primary;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading} onPress={onPress}
      style={({ pressed }) => [{
        minHeight: height, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
        paddingHorizontal: 18, flexDirection: 'row', gap: 8, backgroundColor: bg,
        borderWidth: variant === 'secondary' ? 1 : 0, borderColor: theme.colors.border,
        opacity: disabled ? 0.45 : pressed ? 0.82 : 1,
      }, style]}
    >
      {loading ? <ActivityIndicator color={fg} /> : (
        <>
          {icon ? <Ionicons name={icon} size={19} color={fg} /> : null}
          <Text style={{ color: fg, fontWeight: '600', fontSize: 15 }}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, badge, tone = 'surface' }: {
  icon: IconName; label: string; onPress: () => void; badge?: number; tone?: 'surface' | 'soft' | 'danger';
}) {
  const { theme } = useTheme();
  const bg = tone === 'soft' ? theme.colors.primarySoft : tone === 'danger' ? theme.colors.dangerSoft : theme.colors.surface;
  const fg = tone === 'danger' ? theme.colors.danger : theme.colors.textPrimary;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: bg, borderWidth: 1, borderColor: theme.colors.border }}>
      <Ionicons name={icon} size={21} color={fg} />
      {badge ? (
        <View style={{ position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: theme.colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
          <Text style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/* ---------- Cards & rows ---------- */
export function Card({ children, style, onPress, accessibilityLabel, tone = 'surface' }: React.PropsWithChildren<{
  style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string; tone?: 'surface' | 'soft' | 'deep';
}>) {
  const { theme } = useTheme();
  const bg = tone === 'soft' ? theme.colors.primarySoft : tone === 'deep' ? theme.colors.deep : theme.colors.surface;
  const inner = (
    <View style={[{
      backgroundColor: bg, borderColor: theme.colors.border, borderWidth: tone === 'deep' ? 0 : 1,
      borderRadius: theme.radius.xl, padding: 18, gap: 10,
    }, style]}>{children}</View>
  );
  if (!onPress) return inner;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>{inner}</Pressable>
  );
}

export function ListRow({ icon, title, subtitle, value, onPress, danger = false, right }: {
  icon?: IconName; title: string; subtitle?: string; value?: string;
  onPress?: () => void; danger?: boolean; right?: React.ReactNode;
}) {
  const { theme } = useTheme();
  const content = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 6 }}>
      {icon ? (
        <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: danger ? theme.colors.dangerSoft : theme.colors.primarySoft }}>
          <Ionicons name={icon} size={20} color={danger ? theme.colors.danger : theme.colors.primary} />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="bodyMedium" color={danger ? 'danger' : undefined}>{title}</AppText>
        {subtitle ? <AppText variant="caption" color="secondary">{subtitle}</AppText> : null}
      </View>
      {value ? <AppText color="secondary">{value}</AppText> : null}
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={theme.colors.textTertiary} /> : null)}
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

export function SwitchRow({ title, subtitle, value, onValueChange }: {
  title: string; subtitle?: string; value: boolean; onValueChange: (v: boolean) => void;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="bodyMedium">{title}</AppText>
        {subtitle ? <AppText variant="caption" color="secondary">{subtitle}</AppText> : null}
      </View>
      <Switch value={value} onValueChange={onValueChange} accessibilityLabel={title}
        trackColor={{ false: theme.colors.borderStrong, true: theme.colors.primary }}
        thumbColor={theme.colors.surface} />
    </View>
  );
}

/* ---------- Inputs ---------- */
export function Field({ label, error, hint, secure, ...props }: TextInputProps & {
  label: string; error?: string; hint?: string; secure?: boolean;
}) {
  const { theme } = useTheme();
  const [show, setShow] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 7 }}>
      <AppText variant="label">{label}</AppText>
      <View style={{
        flexDirection: 'row', alignItems: 'center', borderRadius: theme.radius.md, borderWidth: 1.5,
        borderColor: error ? theme.colors.danger : focused ? theme.colors.focus : theme.colors.border,
        backgroundColor: theme.colors.surface, paddingHorizontal: 14,
      }}>
        <TextInput
          {...props}
          secureTextEntry={secure && !show}
          placeholderTextColor={theme.colors.textTertiary}
          accessibilityLabel={label}
          onFocus={(e) => { setFocused(true); props.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); props.onBlur?.(e); }}
          style={[{ flex: 1, minHeight: props.multiline ? 110 : 52, color: theme.colors.textPrimary, fontSize: 15, paddingVertical: 12, textAlignVertical: props.multiline ? 'top' : 'center' }, props.style]}
        />
        {secure ? (
          <Pressable onPress={() => setShow((v) => !v)} accessibilityRole="button"
            accessibilityLabel={show ? 'Hide password' : 'Show password'}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={21} color={theme.colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      {error ? <AppText variant="caption" color="danger">{error}</AppText>
        : hint ? <AppText variant="caption" color="tertiary">{hint}</AppText> : null}
    </View>
  );
}

export function SearchField({ value, onChangeText, placeholder }: { value: string; onChangeText: (v: string) => void; placeholder: string }) {
  const { theme } = useTheme();
  return (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: theme.radius.md, borderWidth: 1,
      borderColor: theme.colors.border, backgroundColor: theme.colors.surface, paddingHorizontal: 14,
    }}>
      <Ionicons name="search-outline" size={19} color={theme.colors.textTertiary} />
      <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder}
        placeholderTextColor={theme.colors.textTertiary} accessibilityLabel={placeholder}
        returnKeyType="search"
        style={{ flex: 1, minHeight: 50, color: theme.colors.textPrimary, fontSize: 15 }} />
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
  const content = (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: 999,
      backgroundColor: selected ? theme.colors.primary : theme.colors.surface,
      borderWidth: 1.5, borderColor: selected ? theme.colors.primary : theme.colors.border,
    }}>
      {selected ? <Ionicons name="checkmark" size={15} color="#fff" /> : icon ? <Ionicons name={icon} size={15} color={theme.colors.textSecondary} /> : null}
      <Text style={{ color: selected ? '#fff' : theme.colors.textPrimary, fontWeight: '600', fontSize: 13 }}>{label}</Text>
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ selected: !!selected }}>{content}</Pressable>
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
        flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, padding: 14,
        borderRadius: theme.radius.lg, borderWidth: 1.5,
        borderColor: selected ? theme.colors.primary : theme.colors.border,
        backgroundColor: selected ? theme.colors.primarySoft : theme.colors.surface,
        opacity: pressed ? 0.85 : 1,
      })}>
      {icon ? <Ionicons name={icon} size={22} color={selected ? theme.colors.primary : theme.colors.textSecondary} /> : null}
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="bodyMedium">{title}</AppText>
        {subtitle ? <AppText variant="caption" color="secondary">{subtitle}</AppText> : null}
      </View>
      <View style={{
        width: 26, height: 26, borderRadius: multi ? 8 : 13, alignItems: 'center', justifyContent: 'center',
        backgroundColor: selected ? theme.colors.primary : 'transparent',
        borderWidth: 2, borderColor: selected ? theme.colors.primary : theme.colors.borderStrong,
      }}>
        {selected ? <Ionicons name="checkmark" size={15} color="#fff" /> : null}
      </View>
    </Pressable>
  );
}

export function SegmentedControl<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', backgroundColor: theme.colors.surfaceSubtle, borderRadius: 14, padding: 4, gap: 4 }}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable key={opt.value} onPress={() => onChange(opt.value)} accessibilityRole="button"
            accessibilityLabel={opt.label} accessibilityState={{ selected: active }}
            style={{ flex: 1, minHeight: 42, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? theme.colors.surface : 'transparent', borderWidth: active ? 1 : 0, borderColor: theme.colors.border }}>
            <Text style={{ fontWeight: '600', fontSize: 13, color: active ? theme.colors.primary : theme.colors.textSecondary }}>{opt.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ---------- Progress ---------- */
export function ProgressBar({ value, label, color }: { value: number; label?: string; color?: string }) {
  const { theme } = useTheme();
  const pct = Math.max(0, Math.min(100, value));
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label ?? 'Progress'}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}
      style={{ height: 9, backgroundColor: theme.colors.surfaceSubtle, borderRadius: 999, overflow: 'hidden' }}>
      <View style={{ width: `${pct}%`, height: 9, backgroundColor: color ?? theme.colors.primary, borderRadius: 999 }} />
    </View>
  );
}

export function CircularProgress({ value, size = 92, label, sublabel }: { value: number; size?: number; label: string; sublabel?: string }) {
  const { theme } = useTheme();
  const pct = Math.max(0, Math.min(100, value));
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 9, borderColor: theme.colors.surfaceSubtle }} />
      <View style={{
        position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 9,
        borderColor: 'transparent', borderTopColor: theme.colors.primary,
        borderRightColor: pct > 25 ? theme.colors.primary : 'transparent',
        borderBottomColor: pct > 50 ? theme.colors.primary : 'transparent',
        borderLeftColor: pct > 75 ? theme.colors.primary : 'transparent',
        transform: [{ rotate: '-45deg' }],
      }} />
      <AppText variant="h3">{label}</AppText>
      {sublabel ? <AppText variant="caption" color="secondary">{sublabel}</AppText> : null}
    </View>
  );
}

export function SkillBar({ label, score }: { label: string; score: number }) {
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <AppText variant="bodyMedium">{label}</AppText>
        <AppText color="secondary">{score}/100</AppText>
      </View>
      <ProgressBar value={score} label={`${label} ${score} of 100`} />
    </View>
  );
}

export function Badge({ label, tone = 'soft' }: { label: string; tone?: 'soft' | 'success' | 'warning' | 'danger' | 'info' }) {
  const { theme } = useTheme();
  const map = {
    soft: [theme.colors.primarySoft, theme.colors.primary],
    success: [theme.colors.successSoft, theme.colors.success],
    warning: [theme.colors.warningSoft, theme.colors.warning],
    danger: [theme.colors.dangerSoft, theme.colors.danger],
    info: [theme.colors.infoSoft, theme.colors.info],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={{ alignSelf: 'flex-start', backgroundColor: bg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
      <Text style={{ color: fg, fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function Avatar({ initials, size = 48 }: { initials: string; size?: number }) {
  const { theme } = useTheme();
  return (
    <View accessible accessibilityLabel={`Avatar ${initials}`}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '700', fontSize: size * 0.36 }}>{initials}</Text>
    </View>
  );
}

export function TutorAvatar({ size = 72, status }: { size?: number; status?: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: 6 }}>
      <View accessible accessibilityLabel="LERIVO AI tutor"
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: theme.colors.deep, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: theme.colors.secondary }}>
        <Ionicons name="sparkles" size={size * 0.42} color={theme.colors.secondary} />
      </View>
      {status ? <Badge label={status} tone="success" /> : null}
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
    info: [theme.colors.infoSoft, theme.colors.info],
    success: [theme.colors.successSoft, theme.colors.success],
    warning: [theme.colors.warningSoft, theme.colors.warning],
    danger: [theme.colors.dangerSoft, theme.colors.danger],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View accessible accessibilityLabel={`${title}. ${body ?? ''}`}
      style={{ backgroundColor: bg, borderRadius: theme.radius.lg, padding: 14, flexDirection: 'row', gap: 10 }}>
      <Ionicons name={icon} size={21} color={fg} />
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
  const { theme } = useTheme();
  return (
    <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
      <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: theme.colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={28} color={theme.colors.primary} />
      </View>
      <AppText variant="h4" style={{ textAlign: 'center' }}>{title}</AppText>
      <AppText color="secondary" style={{ textAlign: 'center' }}>{body}</AppText>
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
      style={{ height, borderRadius: theme.radius.xl, backgroundColor: theme.colors.surfaceSubtle, opacity }} />
  );
}

export function LoadingList({ count = 3 }: { count?: number }) {
  return <View style={{ gap: 12 }}>{Array.from({ length: count }).map((_, i) => <Skeleton key={i} />)}</View>;
}

/* ---------- Dialog & sheet ---------- */
export function Dialog({ visible, title, body, confirmLabel, cancelLabel = 'Cancel', destructive = false, onConfirm, onCancel, children }: React.PropsWithChildren<{
  visible: boolean; title: string; body?: string; confirmLabel: string; cancelLabel?: string;
  destructive?: boolean; onConfirm: () => void; onCancel: () => void;
}>) {
  const { theme } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={{ flex: 1, backgroundColor: 'rgba(10,10,20,0.55)', justifyContent: 'center', padding: 24 }}>
        <View accessible accessibilityLabel={title}
          style={{ backgroundColor: theme.colors.elevated, borderRadius: theme.radius.xl, padding: 22, gap: 12, borderWidth: 1, borderColor: theme.colors.border }}>
          <AppText variant="h3">{title}</AppText>
          {body ? <AppText color="secondary">{body}</AppText> : null}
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
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(10,10,20,0.45)', justifyContent: 'flex-end' }} onPress={onClose}
        accessibilityLabel="Close sheet">
        <Pressable onPress={() => undefined} accessible={false}
          style={{ backgroundColor: theme.colors.elevated, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, gap: 12, borderWidth: 1, borderColor: theme.colors.border }}>
          <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: theme.colors.borderStrong, alignSelf: 'center' }} />
          <AppText variant="h3">{title}</AppText>
          {children}
          <Button title="Close" onPress={onClose} variant="secondary" />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/* ---------- Audio / voice visuals ---------- */
export function Waveform({ active, bars = 24 }: { active: boolean; bars?: number }) {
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
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, height: 56 }}>
      {Array.from({ length: bars }).map((_, i) => {
        const wave = active ? 12 + Math.abs(Math.sin((i + tick) * 0.7)) * 38 : 8 + (i % 4) * 3;
        return <View key={i} style={{ width: 4, height: wave, borderRadius: 2, backgroundColor: active ? theme.colors.primary : theme.colors.borderStrong }} />;
      })}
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Pressable
          onPress={() => { if (elapsed >= durationSeconds) setElapsed(0); setPlaying((p) => !p); }}
          accessibilityRole="button" accessibilityLabel={playing ? `Pause ${title}` : `Play ${title}`}
          style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={playing ? 'pause' : 'play'} size={24} color="#fff" />
        </Pressable>
        <View style={{ flex: 1, gap: 4 }}>
          <AppText variant="bodyMedium">{title}</AppText>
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
        <View style={{ backgroundColor: theme.colors.surfaceSubtle, borderRadius: theme.radius.md, padding: 12 }}>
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
      style={{ flexDirection: 'row', gap: 6, justifyContent: 'center' }}>
      {Array.from({ length: total }).map((_, i) => (
        <View key={i} style={{
          width: i === current ? 24 : 8, height: 8, borderRadius: 4,
          backgroundColor: i <= current ? theme.colors.primary : theme.colors.borderStrong,
        }} />
      ))}
    </View>
  );
}

export function ToastHost() {
  const { theme } = useTheme();
  const { state, actions } = useApp();
  if (!state.toast) return null;
  const bg = state.toast.kind === 'error' ? theme.colors.danger : state.toast.kind === 'info' ? theme.colors.info : theme.colors.success;
  return (
    <Pressable onPress={actions.dismissToast} accessibilityRole="button" accessibilityLabel={`Notification: ${state.toast.message}`}
      style={{ position: 'absolute', left: 20, right: 20, bottom: 92, backgroundColor: bg, borderRadius: 14, padding: 14, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
      <Ionicons name={state.toast.kind === 'error' ? 'alert-circle' : 'checkmark-circle'} size={20} color="#fff" />
      <Text style={{ color: '#fff', fontWeight: '600', flex: 1 }}>{state.toast.message}</Text>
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
