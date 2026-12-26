import React, { createContext, useContext, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { darkTheme, DEFAULT_THEME_MODE, lightTheme, resolveThemeMode, Theme, ThemeMode } from './tokens';

type ThemeContextValue = { theme: Theme; mode: ThemeMode; setMode: (mode: ThemeMode) => void };
const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: React.PropsWithChildren) {
  const system = useColorScheme();
  // Default light (Juragan, 24 Dec 2026); App.tsx syncs in the saved
  // manual choice from app state as soon as it is known.
  const [mode, setMode] = useState<ThemeMode>(DEFAULT_THEME_MODE);
  const theme = useMemo(
    () => (resolveThemeMode(mode, system) === 'dark' ? darkTheme : lightTheme),
    [mode, system],
  );
  return <ThemeContext.Provider value={{ theme, mode, setMode }}>{children}</ThemeContext.Provider>;
}
export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used within ThemeProvider');
  return value;
}

/** Theme if a provider is above, else null — for the shared Pressable
 *  wrapper, which the startup error boundary also renders outside the
 *  provider tree. */
export function useThemeOptional() {
  return useContext(ThemeContext);
}
