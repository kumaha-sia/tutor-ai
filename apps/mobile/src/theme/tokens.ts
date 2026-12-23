export type ThemeMode = 'light' | 'dark' | 'system';
export type Theme = {
  mode: 'light' | 'dark';
  colors: {
    canvas: string; surface: string; surfaceSubtle: string; elevated: string;
    textPrimary: string; textSecondary: string; textTertiary: string; textInverse: string;
    border: string; borderStrong: string; primary: string; primaryPressed: string;
    primarySoft: string; secondary: string; success: string; warning: string;
    danger: string; info: string; deep: string; focus: string;
    successSoft: string; warningSoft: string; dangerSoft: string; infoSoft: string;
  };
  spacing: { xs: number; sm: number; md: number; lg: number; xl: number; xxl: number };
  radius: { sm: number; md: number; lg: number; xl: number; pill: number };
};

const shared = {
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
  radius: { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 },
};

export const lightTheme: Theme = {
  mode: 'light',
  colors: {
    canvas: '#F7F6F2', surface: '#FFFFFF', surfaceSubtle: '#F0EFF8', elevated: '#FFFFFF',
    textPrimary: '#19182A', textSecondary: '#68677A', textTertiary: '#9291A2', textInverse: '#FFFFFF',
    border: '#E5E3EF', borderStrong: '#C9C6DA', primary: '#7562E8', primaryPressed: '#6551D7',
    primarySoft: '#EEEAFE', secondary: '#A99BFF', success: '#168A65', warning: '#B97819',
    danger: '#C34D5A', info: '#397BC5', deep: '#29234F', focus: '#8D7CFF',
    successSoft: '#E2F3EC', warningSoft: '#FBF0DC', dangerSoft: '#FAE7E9', infoSoft: '#E4EEF9',
  }, ...shared,
};

export const darkTheme: Theme = {
  mode: 'dark',
  colors: {
    canvas: '#11111B', surface: '#1B1B29', surfaceSubtle: '#242438', elevated: '#29293D',
    textPrimary: '#F5F3FF', textSecondary: '#C0BED2', textTertiary: '#9290A8', textInverse: '#19182A',
    border: '#35354B', borderStrong: '#4A4963', primary: '#9A8BFF', primaryPressed: '#B0A5FF',
    primarySoft: '#302B50', secondary: '#B9AEFF', success: '#54C69A', warning: '#E9B45F',
    danger: '#F07D88', info: '#79B5F2', deep: '#211D3B', focus: '#B0A5FF',
    successSoft: '#173A30', warningSoft: '#3D2F14', dangerSoft: '#3D1E24', infoSoft: '#1B2E45',
  }, ...shared,
};

export const typography = {
  display: { size: 32, lineHeight: 38, weight: '700' as const },
  h1: { size: 28, lineHeight: 34, weight: '700' as const },
  h2: { size: 24, lineHeight: 30, weight: '700' as const },
  h3: { size: 20, lineHeight: 26, weight: '700' as const },
  h4: { size: 18, lineHeight: 24, weight: '600' as const },
  bodyLarge: { size: 16, lineHeight: 24, weight: '400' as const },
  body: { size: 14, lineHeight: 21, weight: '400' as const },
  bodyMedium: { size: 14, lineHeight: 21, weight: '600' as const },
  caption: { size: 12, lineHeight: 17, weight: '400' as const },
  label: { size: 12, lineHeight: 16, weight: '600' as const },
  button: { size: 15, lineHeight: 20, weight: '600' as const },
  metric: { size: 28, lineHeight: 34, weight: '700' as const },
};
export type TypographyVariant = keyof typeof typography;
