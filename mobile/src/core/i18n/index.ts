// i18next with Spanish as the starting language (portfolio rule: English is an option, never the default).
// expo-localization gives the device's region and time zone, used to format dates and times.
import { getLocales } from 'expo-localization';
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
  // The operation is in Buenos Aires and the API reads `date` as a day there: a phone in another zone would
  // otherwise ask for the wrong day between 21:00 and midnight.
  return 'America/Argentina/Buenos_Aires';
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

/** Hour and minute («14:35»): windows, ETAs and the history. Times of a delivery never show seconds. */
export function formatClock(iso: string | null, language: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat(displayLocale(language), { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: displayTimeZone() }).format(d);
}

/** Long date for the header: «lunes 14 de diciembre» / «Monday, December 14». */
export function formatLongDate(at: Date, language: string): string {
  return new Intl.DateTimeFormat(displayLocale(language), { weekday: 'long', day: 'numeric', month: 'long', timeZone: displayTimeZone() }).format(at);
}
