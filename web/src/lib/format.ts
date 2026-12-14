import { TIME_ZONE } from './config';

const timeFormats = new Map<string, Intl.DateTimeFormat>();

/** «14:35» in Buenos Aires time, whatever the browser's zone. */
export function formatTime(iso: string, locale: string): string {
  let f = timeFormats.get(locale);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TIME_ZONE });
    timeFormats.set(locale, f);
  }
  return f.format(new Date(iso));
}
