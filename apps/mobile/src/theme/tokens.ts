// LERIVO design tokens — playful premium direction (violet × coral).
// Warm ivory canvas, indigo/violet/coral/peach/lavender palette, big soft
// radii, layered shadows, bold expressive type. Dark = navy ink with the
// same accents. Gradients are rendered in code (see components/ui.tsx
// Gradient) — no native gradient dependency.
export type ThemeMode = 'light' | 'dark' | 'system';

/** Juragan's decision (24 Dec 2026): new users and anyone who has not
 *  chosen a theme start in light, regardless of the device setting.
 *  A saved manual choice (light/dark/system) always wins over this. */
export const DEFAULT_THEME_MODE: ThemeMode = 'light';

/** Resolve the effective theme for a mode + device colour scheme. */
export function resolveThemeMode(mode: ThemeMode, system: string | null | undefined): 'light' | 'dark' {
  if (mode === 'system') return system === 'dark' ? 'dark' : 'light';
  return mode;
}

export type Theme = {
  mode: 'light' | 'dark';
  colors: {
    canvas: string; surface: string; surfaceSubtle: string; elevated: string;
    textPrimary: string; textSecondary: string; textTertiary: string; textInverse: string;
    border: string; borderStrong: string; borderControl: string; primary: string; primaryPressed: string;
    primarySoft: string; secondary: string; success: string; warning: string;
    danger: string; info: string; deep: string; focus: string;
    successSoft: string; warningSoft: string; dangerSoft: string; infoSoft: string;
    indigo: string; violet: string; coral: string; coralPressed: string;
    peach: string; peachSoft: string; coralSoft: string;
    lavender: string; lavenderSoft: string; ink: string; navy: string;
    gold: string; goldSoft: string; mint: string; mintSoft: string;
    sky: string; skySoft: string; pink: string; pinkSoft: string;
    onGradient: string; onGradientSoft: string;
  };
  gradients: {
    primary: string[]; hero: string[]; navy: string[]; coral: string[];
    peach: string[]; soft: string[]; ring: string[];
  };
  shadows: {
    card: object; soft: object; button: object; floating: object; glow: object;
  };
  spacing: { xs: number; sm: number; md: number; lg: number; xl: number; xxl: number };
  radius: { sm: number; md: number; lg: number; xl: number; xxl: number; pill: number };
};

const shared = {
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
  radius: { sm: 14, md: 18, lg: 22, xl: 28, xxl: 32, pill: 999 },
};

export const lightTheme: Theme = {
  mode: 'light',
  colors: {
    canvas: '#FFF8F0', surface: '#FFFFFF', surfaceSubtle: '#F4EFFF', elevated: '#FFFFFF',
    textPrimary: '#211D4D', textSecondary: '#6E6890', textTertiary: '#655E96', textInverse: '#FFFFFF',
    border: '#F1E9F7', borderStrong: '#DFD3F5', borderControl: '#8B7FE8', primary: '#7C3AED', primaryPressed: '#6D28D9',
    primarySoft: '#EDE9FE', secondary: '#D92D20', success: '#067647', warning: '#B54708',
    danger: '#B42318', info: '#3B3BD6', deep: '#241B5E', focus: '#7C3AED',
    successSoft: '#DFF7EC', warningSoft: '#FFF1D6', dangerSoft: '#FFE4DE', infoSoft: '#E4E4FF',
    indigo: '#3B3BD6', violet: '#7C3AED', coral: '#D92D20', coralPressed: '#B42318',
    peach: '#FFB59E', peachSoft: '#FFE9DE', coralSoft: '#FFE4DE',
    lavender: '#DDD6FE', lavenderSoft: '#F1EBFF', ink: '#211D4D', navy: '#17123B',
    gold: '#B54708', goldSoft: '#FFF1D6', mint: '#067647', mintSoft: '#DFF7EC',
    sky: '#175CD3', skySoft: '#E1EEFF', pink: '#C11574', pinkSoft: '#FDE7F3',
    onGradient: '#FFFFFF', onGradientSoft: '#E9E2FF',
  },
  gradients: {
    primary: ['#3B3BD6', '#7C3AED', '#D92D20'],
    hero: ['#4F46E5', '#7C3AED', '#C026D3', '#D92D20'],
    navy: ['#17123B', '#2E1A7A', '#5B21B6'],
    coral: ['#D92D20', '#B42318'],
    peach: ['#FFB59E', '#FF7A59'],
    soft: ['#EDE9FE', '#FFE9DE'],
    ring: ['#3B3BD6', '#7C3AED', '#C11574', '#D92D20'],
  },
  shadows: {
    card: { shadowColor: '#4C2A9E', shadowOpacity: 0.1, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3 },
    soft: { shadowColor: '#4C2A9E', shadowOpacity: 0.07, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
    button: { shadowColor: '#7C3AED', shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 5 },
    floating: { shadowColor: '#2E1A7A', shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
    glow: { shadowColor: '#FF4D3D', shadowOpacity: 0.45, shadowRadius: 28, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  },
  ...shared,
};

export const darkTheme: Theme = {
  mode: 'dark',
  colors: {
    canvas: '#100D2B', surface: '#1E1A45', surfaceSubtle: '#2A2560', elevated: '#2A2560',
    textPrimary: '#F7F3FF', textSecondary: '#C9C2E8', textTertiary: '#AEA6D8', textInverse: '#211D4D',
    border: '#352E6E', borderStrong: '#4A4090', borderControl: '#8B7FE8', primary: '#A78BFA', primaryPressed: '#C4B5FD',
    primarySoft: '#342A72', secondary: '#FF7A66', success: '#3ED6A4', warning: '#FFC24D',
    danger: '#FF7A66', info: '#8B8BFF', deep: '#1B1650', focus: '#A78BFA',
    successSoft: '#123C30', warningSoft: '#453310', dangerSoft: '#4A211D', infoSoft: '#26246E',
    indigo: '#6366F1', violet: '#A78BFA', coral: '#FF6B5A', coralPressed: '#FF4D3D',
    peach: '#FFB59E', peachSoft: '#4A2A52', coralSoft: '#55283C',
    lavender: '#8B7FE8', lavenderSoft: '#2E2768', ink: '#F7F3FF', navy: '#0C0A24',
    gold: '#FFC24D', goldSoft: '#4A3A14', mint: '#3ED6A4', mintSoft: '#123C30',
    sky: '#6FB1FF', skySoft: '#1D3462', pink: '#F472B6', pinkSoft: '#55264A',
    onGradient: '#FFFFFF', onGradientSoft: '#E9E2FF',
  },
  gradients: {
    primary: ['#4F46E5', '#7C3AED', '#D92D20'],
    hero: ['#3730A3', '#6D28D9', '#A21CAF', '#D92D20'],
    navy: ['#0C0A24', '#241B5E', '#4C1D95'],
    coral: ['#D92D20', '#B42318'],
    peach: ['#FFB59E', '#FF7A59'],
    soft: ['#352B78', '#4E2A63'],
    ring: ['#6366F1', '#A78BFA', '#F472B6', '#E93D30'],
  },
  shadows: {
    card: { shadowColor: '#000000', shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3 },
    soft: { shadowColor: '#000000', shadowOpacity: 0.28, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
    button: { shadowColor: '#7C3AED', shadowOpacity: 0.5, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 5 },
    floating: { shadowColor: '#000000', shadowOpacity: 0.5, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
    glow: { shadowColor: '#FF4D3D', shadowOpacity: 0.55, shadowRadius: 28, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  },
  ...shared,
};

export const typography = {
  display: { size: 35, lineHeight: 40, weight: '800' as const, tracking: -0.5 },
  h1: { size: 30, lineHeight: 36, weight: '800' as const, tracking: -0.4 },
  h2: { size: 25, lineHeight: 31, weight: '800' as const, tracking: -0.3 },
  h3: { size: 20, lineHeight: 26, weight: '800' as const, tracking: -0.2 },
  h4: { size: 17, lineHeight: 23, weight: '700' as const, tracking: -0.1 },
  bodyLarge: { size: 16, lineHeight: 24, weight: '500' as const, tracking: 0 },
  body: { size: 14, lineHeight: 21, weight: '500' as const, tracking: 0 },
  bodyMedium: { size: 14, lineHeight: 20, weight: '700' as const, tracking: 0 },
  caption: { size: 12, lineHeight: 17, weight: '500' as const, tracking: 0 },
  label: { size: 11, lineHeight: 15, weight: '800' as const, tracking: 1.1 },
  button: { size: 15, lineHeight: 20, weight: '800' as const, tracking: 0.1 },
  metric: { size: 31, lineHeight: 36, weight: '800' as const, tracking: -0.5 },
};
export type TypographyVariant = keyof typeof typography;
