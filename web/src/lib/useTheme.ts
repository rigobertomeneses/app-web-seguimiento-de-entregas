'use client';
import { useSyncExternalStore } from 'react';
import { currentTheme, setTheme, type Theme } from './theme';

function subscribe(onChange: () => void) {
  window.addEventListener('faro:theme', onChange);
  return () => window.removeEventListener('faro:theme', onChange);
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => 'light' as Theme);
  return [theme, setTheme];
}

