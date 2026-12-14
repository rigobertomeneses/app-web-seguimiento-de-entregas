// i18next with Spanish as the starting language (portfolio rule: English is an option, never the default).
// expo-localization gives the device's region and time zone, used to format dates and times.
import { getCalendars, getLocales } from 'expo-localization';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { en } from './en';
import { es } from './es';

export const i18n = i18next.createInstance();

void i18n.use(initReactI18next).init({
  resources: { es: { translation: es }, en: { translation: en } },
  lng: 'es',
  fallbackLng: 'es',
  interpolation: { escapeValue: false },
  returnNull: false,
});

/** Time zone for showing times: the device's, or the company's when the device does not say. */
export function displayTimeZone(): string {
  return getCalendars()[0]?.timeZone ?? 'America/Argentina/Buenos_Aires';
}

/** Locale tag for Intl: the chosen language with the device's region (es-AR, en-US…). */
export function displayLocale(language: string): string {
  const region = getLocales()[0]?.regionCode;
  return region ? `${language}-${region}` : language;
}

export function formatTime(iso: string | null, language: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat(displayLocale(language), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: displayTimeZone(),
  }).format(d);
}
