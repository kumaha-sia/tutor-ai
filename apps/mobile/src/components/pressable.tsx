// Shared Pressable + web layout helpers.
//
// Web (desktop) polish without touching native behaviour:
//  - WEB_CONTENT_MAX_WIDTH: on web the app column (content, bottom nav,
//    modal/sheet, toast) is centred at this width while the canvas
//    background stays full-bleed. At phone widths (< 560) the column
//    is simply 100% wide, so mobile web is unchanged. Native never
//    applies the cap.
//  - Pressable wrapper: react-native-web reports hovered/focused in
//    the style callback state (native types only declare `pressed`).
//    On web every pressable gets a pointer cursor, a subtle hover
//    dim and a violet focus ring for keyboard users. On native the
//    wrapper is a pass-through with the original props untouched.
import React from 'react';
import { shouldBlockPressAfterScreenChange } from '../domain/format';
import { useThemeOptional } from '../theme/ThemeContext';
import {
  Platform, Pressable as RNPressable, PressableProps, View, ViewStyle,
} from 'react-native';

export const WEB_CONTENT_MAX_WIDTH = 560;
export const IS_WEB = Platform.OS === 'web';

/** Centred content column on web; undefined (no-op) on native. */
export function webColumnStyle(): ViewStyle | undefined {
  if (!IS_WEB) return undefined;
  return { width: '100%', maxWidth: WEB_CONTENT_MAX_WIDTH, alignSelf: 'center' };
}

type WebPressableState = {
  pressed: boolean;
  hovered?: boolean;
  focused?: boolean;
};

function webInteractionStyle(
  state: WebPressableState,
  disabled: boolean | null | undefined,
  dark: boolean,
): ViewStyle {
  if (disabled) return {};
  return {
    cursor: 'pointer',
    ...(state.hovered && !state.pressed ? { opacity: 0.92 } : null),
    // Solid brand-violet ring >=3:1 on canvas/surface in both themes
    // (audit 71 K9: the 55%-alpha ring was 2.42:1 light / 1.81:1 dark).
    ...(state.focused
      ? { boxShadow: `0 0 0 3px ${dark ? '#C4B5FD' : '#7C3AED'}` }
      : null),
  };
}

// PF01 press guard: App notes every screen change; a press landing
// within the guard window is the tail of the double-tap/click that
// navigated here and must not activate this screen's controls.
let screenChangedAt = 0;
export function noteScreenChange(now: number = Date.now()): void {
  screenChangedAt = now;
}

export const Pressable = React.forwardRef<View, PressableProps>(
  function Pressable(props, ref) {
    const theme = useThemeOptional()?.theme;
    const { onPress, ...guarded } = props;
    const safeOnPress = onPress
      ? (e: Parameters<NonNullable<PressableProps['onPress']>>[0]) => {
          if (shouldBlockPressAfterScreenChange(screenChangedAt, Date.now())) return;
          onPress(e);
        }
      : onPress;
    if (!IS_WEB) {
      return <RNPressable ref={ref} {...guarded} onPress={safeOnPress} />;
    }
    const { style, disabled, ...rest } = guarded;
    return (
      <RNPressable
        ref={ref}
        disabled={disabled}
        onPress={safeOnPress}
        {...rest}
        style={(state) => [
          typeof style === 'function'
            ? style(state)
            : style,
          webInteractionStyle(state as WebPressableState, disabled, theme?.mode === 'dark'),
        ]}
      />
    );
  },
);
