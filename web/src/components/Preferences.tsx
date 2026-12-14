'use client';
// Language and theme switches, shared by the login footer and the icon rail.
import { useLocale, useTranslations } from 'next-intl';
import { useTransition } from 'react';
import { routing } from '@/i18n/routing';
import { usePathname, useRouter } from '@/i18n/navigation';
import { useTheme } from '@/lib/useTheme';
import { Icon } from './Icon';

const LANGUAGE_NAMES: Record<string, string> = { es: 'Español', en: 'English' };

function useSwitchLocale() {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const go = (locale: string) => start(() => router.replace(pathname, { locale }));
  return { go, pending };
}

/** «Español · English» on the login screen. */
export function LocaleLinks() {
  const locale = useLocale();
  const t = useTranslations('shell');
  const { go } = useSwitchLocale();
  return (
    <span className="flex items-center gap-1" role="group" aria-label={t('language')}>
      {routing.locales.map((l, i) => (
        <span key={l} className="flex items-center gap-1">
          {i > 0 && <span aria-hidden="true">·</span>}
          <button
            type="button"
            lang={l}
            onClick={() => go(l)}
            aria-current={l === locale ? 'true' : undefined}
            className={`focus-ring cursor-pointer rounded ${l === locale ? 'text-white' : 'opacity-70 hover:opacity-100'}`}
          >
            {LANGUAGE_NAMES[l]}
          </button>
        </span>
      ))}
    </span>
  );
}

/** «ES» / «EN» button on the rail: switches to the other language. */
export function LocaleToggle({ className = '' }: { className?: string }) {
  const locale = useLocale();
  const t = useTranslations('shell');
  const { go, pending } = useSwitchLocale();
  const next = routing.locales.find((l) => l !== locale) ?? routing.defaultLocale;
  return (
    <button
      type="button"
      onClick={() => go(next)}
      disabled={pending}
      title={t('switchTo', { language: LANGUAGE_NAMES[next] ?? next })}
      aria-label={t('switchTo', { language: LANGUAGE_NAMES[next] ?? next })}
      className={className}
    >
      {locale.toUpperCase()}
    </button>
  );
}

export function ThemeToggle({ className = '', withLabel = false }: { className?: string; withLabel?: boolean }) {
  const t = useTranslations('shell');
  const [theme, setTheme] = useTheme();
  const dark = theme === 'dark';
  const label = dark ? t('themeToLight') : t('themeToDark');
  return (
    <button type="button" onClick={() => setTheme(dark ? 'light' : 'dark')} title={label} aria-label={label} className={className}>
      {withLabel ? (dark ? t('themeDark') : t('themeLight')) : <Icon name={dark ? 'sun' : 'moon'} />}
    </button>
  );
}
