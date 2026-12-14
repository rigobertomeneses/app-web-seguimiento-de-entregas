'use client';
// Login: a card over the live map (sketch faro-panel-1). Only admin and dispatcher get in; a driver is told the
// panel is for dispatch. Errors are shown by `code`, never by the server's message.
import { LoginRequest } from '@faro/contracts';
import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Icon, Logo } from '@/components/Icon';
import { LocaleLinks, ThemeToggle } from '@/components/Preferences';
import { useRouter } from '@/i18n/navigation';
import { api, ApiFailure } from '@/lib/api';
import { canDispatch, readSession, saveSession, takeExpiredNotice } from '@/lib/session';
import { useErrorText } from '@/lib/useErrorText';
import { useTheme } from '@/lib/useTheme';

const LiveMap = dynamic(() => import('../map/LiveMap'), { ssr: false });

type FieldErrors = Partial<Record<'email' | 'password', string>>;
type Notice = { kind: 'error' | 'info'; text: string } | null;
type Health = 'checking' | 'up' | 'down';

const MAP_PADDING = { top: 40, bottom: 40, left: 600, right: 40 };

export function LoginScreen() {
  const t = useTranslations('login');
  const tApp = useTranslations('app');
  const errorText = useErrorText();
  const locale = useLocale();
  const router = useRouter();
  const [theme] = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<Notice>(null);
  const [health, setHealth] = useState<Health>('checking');
  const ids = { email: useId(), password: useId(), notice: useId() };

  // Already signed in: straight to dispatch. Expired session: say so.
  useEffect(() => {
    const s = readSession();
    if (s && canDispatch(s.user)) {
      router.replace('/');
      return;
    }
    if (takeExpiredNotice()) setNotice({ kind: 'info', text: t('sessionExpired') });
  }, [router, t]);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .health(locale, ctrl.signal)
      .then((h) => setHealth(h.status === 'ok' ? 'up' : 'down'))
      .catch((err: unknown) => {
        if (!(err instanceof DOMException)) setHealth('down');
      });
    return () => ctrl.abort();
  }, [locale]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    const parsed = LoginRequest.safeParse({ email: email.trim(), password });
    if (!parsed.success) {
      const errs: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'email') errs.email = t('emailInvalid');
        if (issue.path[0] === 'password') errs.password = t('passwordRequired');
      }
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await api.login(parsed.data, locale);
      if (!canDispatch(res.user)) {
        setNotice({ kind: 'info', text: t('driverOnly') });
        setSubmitting(false);
        return;
      }
      saveSession({ accessToken: res.accessToken, expiresAt: res.expiresAt, user: res.user });
      router.replace('/');
    } catch (err) {
      const code = err instanceof ApiFailure ? err.code : 'network_error';
      if (err instanceof ApiFailure && code === 'validation_failed' && err.fieldErrors) {
        setFieldErrors({
          email: err.fieldErrors.email ? t('emailInvalid') : undefined,
          password: err.fieldErrors.password ? t('passwordRequired') : undefined,
        });
      }
      setNotice({ kind: 'error', text: errorText(code) });
      setSubmitting(false);
    }
  }

  const inputBox = (invalid: boolean) =>
    `flex h-11 items-center gap-2.5 rounded-[10px] border bg-[var(--surface)] px-3 text-sm transition focus-within:border-[var(--signal)] focus-within:shadow-[0_0_0_3px_rgb(15_164_108/16%)] ${
      invalid ? 'border-[var(--st-failed)] shadow-[0_0_0_3px_rgb(214_69_69/12%)]' : 'border-[var(--line)]'
    }`;

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-[var(--bg)]">
      <LiveMap theme={theme} interactive={false} padding={MAP_PADDING} />
      <div className="login-scrim pointer-events-none absolute inset-0 z-[2]" />

      <div className="relative z-[3] flex h-full w-full max-w-[560px] flex-col justify-center overflow-y-auto px-6 py-8 sm:pl-24">
        <div className="mb-8 flex items-center gap-2.5 text-white">
          <Logo />
          <div>
            <b className="block text-[22px] leading-tight font-extrabold tracking-tight">{tApp('name')}</b>
            <small className="block text-[11.5px] font-semibold text-[#9FB4AC]">{tApp('tagline')}</small>
          </div>
        </div>

        <form onSubmit={submit} noValidate className="float w-full max-w-[440px] p-[30px] text-[var(--ink)]" aria-describedby={notice ? ids.notice : undefined}>
          <span className="inline-block rounded-full bg-[var(--signal-soft)] px-2.5 py-1 text-[11px] font-extrabold tracking-[.08em] text-[var(--signal-text)] uppercase">
            {tApp('company')}
          </span>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight">{t('title')}</h1>
          <p className="mt-1.5 mb-5 text-[13.5px] leading-relaxed text-[var(--muted)]">{t('subtitle')}</p>

          {notice && (
            <div
              id={ids.notice}
              role={notice.kind === 'error' ? 'alert' : 'status'}
              className={`mb-4 flex items-start gap-2 rounded-[10px] px-3 py-2.5 text-[13px] font-semibold ${
                notice.kind === 'error' ? 'pill-failed' : 'pill-assigned'
              }`}
            >
              <Icon name={notice.kind === 'error' ? 'warning' : 'users'} small className="mt-0.5" />
              <span>{notice.text}</span>
            </div>
          )}

          <div className="mb-3.5 flex flex-col gap-1.5">
            <label htmlFor={ids.email} className="text-[12.5px] font-bold text-[var(--ink-2)]">
              {t('email')}
            </label>
            <div className={inputBox(!!fieldErrors.email)}>
              <Icon name="mail" />
              <input
                id={ids.email}
                type="email"
                autoComplete="username"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={!!fieldErrors.email}
                aria-describedby={fieldErrors.email ? `${ids.email}-err` : undefined}
                placeholder="dispatcher@example.com"
                className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-[var(--faint)]"
              />
            </div>
            {fieldErrors.email && (
              <span id={`${ids.email}-err`} className="text-xs font-semibold text-[var(--st-failed)]">
                {fieldErrors.email}
              </span>
            )}
          </div>

          <div className="mb-5 flex flex-col gap-1.5">
            <label htmlFor={ids.password} className="text-[12.5px] font-bold text-[var(--ink-2)]">
              {t('password')}
            </label>
            <div className={inputBox(!!fieldErrors.password)}>
              <Icon name="lock" />
              <input
                id={ids.password}
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!fieldErrors.password}
                aria-describedby={fieldErrors.password ? `${ids.password}-err` : undefined}
                className="h-full min-w-0 flex-1 bg-transparent outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                aria-pressed={showPassword}
                className="focus-ring grid cursor-pointer place-items-center rounded text-[var(--faint)] hover:text-[var(--ink)]"
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} />
              </button>
            </div>
            {fieldErrors.password && (
              <span id={`${ids.password}-err`} className="text-xs font-semibold text-[var(--st-failed)]">
                {fieldErrors.password}
              </span>
            )}
          </div>

          <button type="submit" disabled={submitting} className="btn btn-primary btn-block">
            {submitting ? t('submitting') : t('submit')}
            {!submitting && <Icon name="arrowRight" />}
          </button>

          <p className="mt-[18px] rounded-[10px] border border-dashed border-[var(--line)] bg-[var(--surface-2)] p-3 text-[12.5px] leading-normal text-[var(--muted)]">
            <b className="text-[var(--ink)]">{t('demoLabel')}</b> {t('demo')}
          </p>
        </form>

        <div className="mt-5 flex gap-5 text-[12.5px] font-semibold text-[#B6C9C2]">
          <LocaleLinks />
          <ThemeToggle withLabel className="focus-ring cursor-pointer rounded hover:text-white" />
        </div>
      </div>

      <div className="float absolute right-7 bottom-10 z-[3] hidden items-center gap-3 px-4 py-3.5 md:flex" role="status">
        <span className={`live ${health === 'up' ? '' : health === 'down' ? 'down' : 'warn'}`}>
          <span className="dot" />
          {health === 'up' ? t('serviceUp') : health === 'down' ? t('serviceDown') : t('checking')}
        </span>
      </div>
    </main>
  );
}
