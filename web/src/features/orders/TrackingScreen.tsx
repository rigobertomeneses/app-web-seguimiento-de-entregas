'use client';
// Public tracking page (sketch faro-seguimiento-publico): no account, no panel chrome. It reads GET /tracking/{token}
// and then follows the order through Socket.IO with `auth: { trackingToken }`: `state:sync` on every connect,
// `tracking:updated` on each state change, `driver:moved` (without driverId) while the parcel is on its way.
// What each state shows is decided in tracking.ts; an invalid, unknown or expired link always gets the same message.
import type { ClientToServerEvents, ServerToClientEvents, SyncAnswer, TrackingView } from '@faro/contracts';
import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { Icon, Logo, type IconName } from '@/components/Icon';
import { LocaleToggle, ThemeToggle } from '@/components/Preferences';
import { StatusPill } from '@/components/StatusPill';
import { api, ApiFailure } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { formatTime } from '@/lib/format';
import { useErrorText } from '@/lib/useErrorText';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/lib/useTheme';
import { initials, LOOK_COLORS, secondsSince } from '../live/selectors';
import { OrderIcon } from './icons';
import { Avatar, Progress } from './parts';
import { applyMoved, applyView, etaMinutes, loadFromError, stepsFromTracking, trackingLayout, type TrackingLoad } from './tracking';

const OrderMap = dynamic(() => import('./OrderMap'), { ssr: false });

type TrackingSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
const SYNC_TIMEOUT_MS = 8_000;
/** The ETA is computed when the view is read (ADR 0010): ask for a fresh one this often while on the way. */
const ETA_REFRESH_MS = 30_000;
const VEHICLE_ICON: Record<'moto' | 'bike' | 'car', IconName> = { moto: 'moto', bike: 'bike', car: 'car' };

export function TrackingScreen({ token }: { token: string }) {
  const locale = useLocale();
  const [load, setLoad] = useState<TrackingLoad>({ kind: 'loading' });
  const [online, setOnline] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const socketRef = useRef<TrackingSocket | null>(null);

  const setView = useCallback((next: TrackingView) => {
    setLoad((prev) => ({ kind: 'ready', view: applyView(prev.kind === 'ready' ? prev.view : null, next) }));
  }, []);

  // 1. REST read.
  useEffect(() => {
    const ctrl = new AbortController();
    setLoad({ kind: 'loading' });
    api
      .tracking(token, locale, ctrl.signal)
      .then(setView)
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setLoad(loadFromError(err instanceof ApiFailure ? err.code : 'network_error'));
      });
    return () => ctrl.abort();
  }, [token, locale, attempt, setView]);

  const ready = load.kind === 'ready';
  const moving = ready && (load.view.status === 'picked_up' || load.view.status === 'in_transit');

  // 2. Live updates, once the link is known to be valid.
  const sync = useCallback(() => {
    const socket = socketRef.current;
    if (!socket?.connected) return;
    socket.timeout(SYNC_TIMEOUT_MS).emit('state:sync', {}, (err: Error | null, ack) => {
      if (err) return;
      if (!ack.ok) {
        if (ack.code === 'tracking_not_found') setLoad({ kind: 'invalid' });
        return;
      }
      const answer = ack as SyncAnswer;
      if ('tracking' in answer) setView(answer.tracking);
    });
  }, [setView]);

  useEffect(() => {
    if (!ready) return;
    const socket: TrackingSocket = io(API_URL, {
      auth: { trackingToken: token },
      transports: ['websocket'],
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 10_000,
    });
    socketRef.current = socket;
    socket.on('connect', () => {
      setOnline(true);
      sync();
    });
    socket.on('disconnect', () => setOnline(false));
    socket.on('connect_error', (err) => {
      if (err.message === 'tracking_not_found') {
        socket.disconnect();
        setLoad({ kind: 'invalid' });
        return;
      }
      setOnline(false);
    });
    socket.on('tracking:updated', (v) => setView(v));
    socket.on('driver:moved', (p) => setLoad((prev) => (prev.kind === 'ready' ? { kind: 'ready', view: applyMoved(prev.view, p) } : prev)));
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
    // Opened once per valid link: the view changing does not reconnect.
  }, [ready, token, sync, setView]);

  useEffect(() => {
    if (!moving) return;
    const id = window.setInterval(sync, ETA_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [moving, sync]);

  const layout = trackingLayout(load);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[520px] flex-col bg-[var(--bg)] text-[var(--ink)]">
      {layout.phase === 'moving' && load.kind === 'ready' ? (
        <MovingView view={load.view} online={online} showCode={layout.deliveryCode} showPosition={layout.position} showDriver={layout.driver} />
      ) : (
        <>
          <TopBar view={load.kind === 'ready' ? load.view : null} />
          <div className="flex flex-1 flex-col px-5 pt-6 pb-8">
            {layout.phase === 'loading' && <LoadingView />}
            {layout.phase === 'invalid' && <InvalidView />}
            {layout.phase === 'error' && load.kind === 'error' && <ErrorView code={load.code} onRetry={() => setAttempt((n) => n + 1)} />}
            {layout.phase === 'waiting' && load.kind === 'ready' && <WaitingView view={load.view} />}
            {layout.phase === 'final' && load.kind === 'ready' && <FinalView view={load.view} showProgress={layout.progress} />}
          </div>
        </>
      )}
    </main>
  );
}

function TopBar({ view, floating = false }: { view: TrackingView | null; floating?: boolean }) {
  const t = useTranslations('tracking');
  return (
    <header
      className={`flex items-center gap-2.5 ${
        floating ? 'float absolute top-3 right-3 left-3 z-[2] px-3 py-2' : 'mx-3 mt-3 rounded-[var(--radius)] bg-[var(--surface)] px-3 py-2 shadow-[var(--shadow)]'
      }`}
    >
      {view ? (
        <>
          <span className="min-w-0 truncate rounded-full bg-[var(--signal-soft)] px-2.5 py-1 text-[11.5px] font-extrabold tracking-[.06em] text-[var(--signal-text)] uppercase">
            {view.company}
          </span>
          <span className="mono flex-none text-[13px] font-bold whitespace-nowrap text-[var(--muted)]">{view.orderCode}</span>
        </>
      ) : (
        <span className="flex items-center gap-2 text-[14px] font-extrabold">
          <Logo size={26} />
          Faro
        </span>
      )}
      <span className="ml-auto hidden text-[12px] font-semibold whitespace-nowrap text-[var(--faint)] min-[440px]:inline">{t('withFaro')}</span>
      <span className="ml-auto min-[440px]:hidden" aria-hidden="true" />
      <ThemeToggle className="focus-ring grid size-9 flex-none cursor-pointer place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-2)]" />
      <LocaleToggle className="focus-ring grid size-9 flex-none cursor-pointer place-items-center rounded-lg text-[11px] font-extrabold text-[var(--muted)] hover:bg-[var(--surface-2)]" />
    </header>
  );
}

function Hero({ icon, tone, title, children }: { icon: ReactNode; tone: 'blue' | 'gray' | 'green' | 'red' | 'solid'; title: string; children?: ReactNode }) {
  const tones = {
    blue: 'bg-[#e3ecfc] text-[#2459b8] dark:bg-[#16233d] dark:text-[#8fb3ff]',
    gray: 'bg-[var(--surface-2)] text-[var(--muted)] border border-[var(--line)]',
    green: 'bg-[var(--signal-soft)] text-[var(--signal-text)]',
    red: 'bg-[#fbe6e6] text-[#b23434] dark:bg-[#3a1a1a] dark:text-[#f19a9a]',
    solid: 'bg-[var(--st-delivered)] text-white rounded-full',
  } as const;
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <span className={`grid size-[92px] place-items-center rounded-[26px] ${tones[tone]}`} aria-hidden="true">
        {icon}
      </span>
      <h1 className="mt-2 text-[22px] leading-tight font-extrabold tracking-tight">{title}</h1>
      {children && <div className="max-w-[340px] text-[15px] leading-relaxed text-[var(--muted)]">{children}</div>}
    </div>
  );
}

const big = (name: IconName) => (
  <span className="[&_.icon]:!size-10 [&_.icon]:[stroke-width:1.7]">
    <Icon name={name} />
  </span>
);

function WaitingView({ view }: { view: TrackingView }) {
  const t = useTranslations('tracking');
  const locale = useLocale();
  const firstName = view.driver?.shortName.split(' ')[0] ?? null;
  return (
    <div className="flex flex-col gap-7">
      {view.status === 'assigned' ? (
        <Hero icon={<span className="[&_.icon]:!size-10"><OrderIcon name="user" /></span>} tone="blue" title={t('assignedTitle')}>
          {firstName ? t('assignedBody', { name: firstName }) : t('assignedBodyNoName')}
        </Hero>
      ) : (
        <Hero icon={big('box')} tone="gray" title={t('createdTitle')}>
          {t('createdBody')}
        </Hero>
      )}
      <Progress steps={stepsFromTracking(view)} compact />
      <section aria-labelledby="tr-window" className="rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] px-5 py-4">
        <h2 id="tr-window" className="text-[13.5px] font-semibold text-[var(--muted)]">
          {t('windowTitle')}
        </h2>
        <p className="mono mt-1 text-[27px] leading-tight font-bold">
          {formatTime(view.windowStart, locale)} – {formatTime(view.windowEnd, locale)}
        </p>
        <p className="mt-0.5 text-[13.5px] text-[var(--muted)]">{view.destination.label}</p>
      </section>
    </div>
  );
}

function MovingView({
  view,
  online,
  showCode,
  showPosition,
  showDriver,
}: {
  view: TrackingView;
  online: boolean;
  showCode: boolean;
  showPosition: boolean;
  showDriver: boolean;
}) {
  const t = useTranslations('tracking');
  const tVehicle = useTranslations('drivers.vehicle');
  const locale = useLocale();
  const [theme] = useTheme();
  const now = useNow(1_000);
  const pos = showPosition ? view.position : null;
  const ago = pos ? secondsSince(pos.recordedAt, now) : null;
  const pending = useMemo(
    () =>
      pos
        ? ([
            [pos.lng, pos.lat],
            [view.destination.lng, view.destination.lat],
          ] as [number, number][])
        : [],
    [pos, view.destination.lng, view.destination.lat],
  );
  const driverName = view.driver?.shortName ?? '';
  const code = view.deliveryCode ?? '';

  return (
    <>
      <div className="relative h-[46dvh] min-h-[260px] w-full overflow-hidden">
        <OrderMap
          theme={theme}
          destination={view.destination}
          destinationLabel={t('destinationLabel', { label: view.destination.label })}
          driver={
            pos
              ? {
                  lat: pos.lat,
                  lng: pos.lng,
                  heading: pos.heading,
                  initials: initials(driverName) || '·',
                  color: LOOK_COLORS.in_transit,
                  label: t('driverOnMap', { name: driverName }),
                  dim: !online,
                }
              : null
          }
          pending={pending}
          fitKey={`${view.orderCode}-${view.status}-${pos ? 1 : 0}`}
          padding={{ top: 80, bottom: 50, left: 50, right: 50 }}
          ariaLabel={t('mapLabel')}
        />
        <TopBar view={view} floating />
        {!online && (
          <p role="status" className="live warn absolute bottom-8 left-1/2 z-[2] -translate-x-1/2">
            <span className="dot" />
            {t('reconnecting')}
          </p>
        )}
      </div>

      <section
        aria-label={t('sheetLabel')}
        className="relative z-[3] -mt-6 flex flex-1 flex-col gap-4 rounded-t-[26px] bg-[var(--surface)] px-5 pt-3 pb-8 shadow-[0_-8px_28px_rgb(15_26_23/10%)]"
      >
        <span aria-hidden="true" className="mx-auto h-1 w-10 rounded-full bg-[var(--line)]" />
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-[14px] font-semibold text-[var(--muted)]">{t('etaTitle')}</p>
            {view.eta ? (
              <p className="mono text-[46px] leading-none font-bold tracking-tight">
                {formatTime(view.eta.at, locale)}
              </p>
            ) : (
              <p className="pt-1 text-[17px] font-extrabold">{t('noEta')}</p>
            )}
          </div>
          <span className="mb-1">
            <StatusPill status={view.status} />
          </span>
        </div>
        <p className="-mt-2 text-[13.5px] text-[var(--muted)]">
          {view.eta ? `${t('etaMinutes', { n: etaMinutes(view.eta.at, now) })} · ` : ''}
          {t('etaHint')}
        </p>

        <Progress steps={stepsFromTracking(view)} compact />

        {showDriver && view.driver && (
          <div className="flex items-center gap-3 border-y border-[var(--line)] py-3">
            <Avatar text={initials(view.driver.shortName)} color={LOOK_COLORS.in_transit} dot={online ? 'var(--signal)' : 'var(--st-offline)'} size={40} />
            <div className="leading-tight">
              <p className="text-[15.5px] font-bold">{view.driver.shortName}</p>
              <p className="flex items-center gap-1.5 text-[13px] text-[var(--muted)]">
                <Icon name={VEHICLE_ICON[view.driver.vehicle]} small />
                {tVehicle(view.driver.vehicle)}
                {ago !== null && ` · ${ago < 120 ? t('agoSeconds', { s: ago }) : t('agoMinutes', { m: Math.floor(ago / 60) })}`}
              </p>
            </div>
          </div>
        )}

        {showCode && (
          <section aria-labelledby="tr-code" className="rounded-2xl bg-[var(--signal-soft)] px-5 py-4">
            <h2 id="tr-code" className="text-[14.5px] font-bold text-[var(--signal-text)]">
              {t('codeTitle')}
            </h2>
            <p className="mono mt-1 text-[38px] leading-tight font-bold tracking-[.3em]" aria-label={code.split('').join(' ')}>
              {code}
            </p>
            <p className="mt-1 text-[13.5px] leading-snug text-[var(--muted)]">{t('codeHint')}</p>
          </section>
        )}

        <p className="text-[12px] text-[var(--faint)]">{t('privacyMoving')}</p>
      </section>
    </>
  );
}

function FinalView({ view, showProgress }: { view: TrackingView; showProgress: boolean }) {
  const t = useTranslations('tracking');
  const tStatus = useTranslations('status');
  const locale = useLocale();
  const timed = view.steps.filter((s) => s.at !== null && s.status !== 'created' && s.status !== 'assigned');
  return (
    <div className="flex flex-col gap-7 pt-6">
      {view.status === 'delivered' ? (
        <Hero icon={big('check')} tone="solid" title={t('deliveredTitle')}>
          {view.deliveredAt
            ? t.rich('deliveredBody', { time: formatTime(view.deliveredAt, locale), b: (c) => <b className="mono text-[var(--ink)]">{c}</b> })
            : t('deliveredBodyNoTime')}
        </Hero>
      ) : view.status === 'cancelled' ? (
        <Hero icon={big('x')} tone="red" title={t('cancelledTitle')}>
          {t('cancelledBody', { company: view.company })}
        </Hero>
      ) : (
        <Hero icon={big('warning')} tone="red" title={t('failedTitle')}>
          {t('failedBody', { company: view.company })}
        </Hero>
      )}
      {showProgress && <Progress steps={stepsFromTracking(view)} compact />}
      {timed.length > 0 && (
        <dl className="flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] px-5 py-4 text-[14px]">
          {timed.map((s) => (
            <div key={s.status} className="flex justify-between gap-3">
              <dt className="text-[var(--muted)]">{tStatus(s.status)}</dt>
              <dd className="mono font-bold">{formatTime(s.at!, locale)}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mx-auto max-w-[320px] text-center text-[13px] leading-relaxed text-[var(--muted)]">{t('privacyFinal')}</p>
    </div>
  );
}

function InvalidView() {
  const t = useTranslations('tracking');
  return (
    <div className="flex flex-1 flex-col justify-center pb-16">
      <Hero icon={<span className="[&_.icon]:!size-10"><OrderIcon name="link" /></span>} tone="gray" title={t('invalidTitle')}>
        {t('invalidBody')}
      </Hero>
    </div>
  );
}

function ErrorView({ code, onRetry }: { code: string; onRetry: () => void }) {
  const t = useTranslations('tracking');
  const errorText = useErrorText();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 pb-16">
      <Hero icon={big('signalOff')} tone="gray" title={t('errorTitle')}>
        {errorText(code)}
      </Hero>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        <Icon name="refresh" small />
        {t('retry')}
      </button>
    </div>
  );
}

function LoadingView() {
  const t = useTranslations('tracking');
  return (
    <div aria-busy="true" className="flex flex-col items-center gap-4 pt-10">
      <span className="sr-only">{t('loading')}</span>
      <div className="skeleton size-[92px] rounded-[26px]" />
      <div className="skeleton h-6 w-3/5" />
      <div className="skeleton h-4 w-4/5" />
      <div className="skeleton mt-4 h-24 w-full" />
    </div>
  );
}
