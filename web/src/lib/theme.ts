// Light/dark theme: saved in localStorage, applied to <html data-theme> by an inline script before the first paint
// (no flash), and by setTheme() afterwards.
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'faro.theme';

/** Runs in <head> before paint: saved preference, else the system's. */
export const themeBootScript = `(function(){try{var t=localStorage.getItem('${THEME_KEY}');if(t!=='light'&&t!=='dark'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}document.documentElement.setAttribute('data-theme',t)}catch(e){}})()`;

/** Saved preference, else the system's (same rule as the boot script). */
export function preferredTheme(): Theme {
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === 'light' || t === 'dark') return t;
  } catch {
    // storage blocked: fall through to the system preference
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function currentTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

export function setTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // private mode: the choice lasts until reload
  }
  window.dispatchEvent(new CustomEvent<Theme>('faro:theme', { detail: theme }));
}
