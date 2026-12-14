// Language and theme the driver picked. Spanish is the default language (portfolio rule); English is an option.
import type { KeyValueStore } from './keyValue';

export type Language = 'es' | 'en';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface Preferences {
  language: Language;
  theme: ThemePreference;
}

export const defaultPreferences: Preferences = { language: 'es', theme: 'system' };

const KEY = 'faro.preferences';

export function parsePreferences(raw: string | null): Preferences {
  if (!raw) return defaultPreferences;
  try {
    const value = JSON.parse(raw) as Partial<Preferences>;
    return {
      language: value.language === 'en' ? 'en' : 'es',
      theme: value.theme === 'light' || value.theme === 'dark' ? value.theme : 'system',
    };
  } catch {
    return defaultPreferences;
  }
}

export async function loadPreferences(kv: KeyValueStore): Promise<Preferences> {
  const { [KEY]: raw } = await kv.getMany([KEY]);
  return parsePreferences(raw ?? null);
}

export async function savePreferences(kv: KeyValueStore, prefs: Preferences): Promise<void> {
  await kv.setMany({ [KEY]: JSON.stringify(prefs) });
}
