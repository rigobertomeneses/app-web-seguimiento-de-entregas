// Light or dark: the driver's preference, or the system's when the preference is «system».
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { useAppSelector } from '../store';
import { darkPalette, lightPalette, type Palette } from './tokens';

interface Theme {
  dark: boolean;
  colors: Palette;
}

const ThemeContext = createContext<Theme>({ dark: false, colors: lightPalette });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const preference = useAppSelector((s) => s.preferences.theme);
  const system = useColorScheme();
  const dark = preference === 'dark' || (preference === 'system' && system === 'dark');
  const value = useMemo(() => ({ dark, colors: dark ? darkPalette : lightPalette }), [dark]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
