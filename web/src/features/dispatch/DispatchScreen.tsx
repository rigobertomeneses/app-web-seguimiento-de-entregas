'use client';
// Live dispatch (sketches faro-panel-2, -5 and -6): icon rail, full-screen map and floating panels.
import type { Order } from '@faro/contracts';
import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon, Logo } from '@/components/Icon';
import { LocaleToggle, ThemeToggle } from '@/components/Preferences';
import { useRouter } from '@/i18n/navigation';
import { api, ApiFailure, setUnauthorizedHandler } from '@/lib/api';
import { canDispatch, clearSession, markExpired, readSession, type Session } from '@/lib/session';
import { useErrorText } from '@/lib/useErrorText';
import { useTheme } from '@/lib/useTheme';
import { indicators, initials, LOOK_COLORS } from '../live/selectors';
import type { LiveDriver } from '../live/state';
import { useLiveDispatch } from '../live/useLiveDispatch';
import { DriversPanel } from './DriversPanel';
import { OrdersPanel } from './OrdersPanel';
import { NewOrderSlot, OrderDetailSlot } from './slots';

const LiveMap = dynamic(() => import('../map/LiveMap'), { ssr: false });

/** Room taken by the floating panels (rail + orders on the left, drivers on the right, top bar). */
const MAP_PADDING = { top: 110, bottom: 70, left: 500, right: 340 };

type Selection = { orderId: number; intent: 'view' | 'assign' } | null;

export function DispatchScreen() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  const toLogin = useCallback(
    (expired: boolean) => {
      if (expired) markExpired();
      else clearSession();
      router.replace('/ingresar');
    },
    [router],
  );

  useEffect(() => {
    const s = readSession();
    if (!s || !canDispatch(s.user)) {
      toLogin(false);
      return;
    }
    setSession(s);
    setUnauthorizedHandler(() => toLogin(true));
    return () => setUnauthorizedHandler(null);
  }, [toLogin]);

  if (!session) return <BootScreen />;
  return <Dispatch session={session} onLogout={() => toLogin(false)} onExpired={() => toLogin(true)} />;
}

function BootScreen() {
  const t = useTranslations('shell');
  return (
    <main className="grid h-dvh place-items-center bg-[var(--bg)] text-sm font-semibold text-[var(--muted)]" aria-busy="true">
      {t('loading')}
    </main>
  );
}

function Dispatch({ session, onLogout, onExpired }: { session: Session; onLogout: () => void; onExpired: () => void }) {
  const t = useTranslations('dispatch');
  const tShell = useTranslations('shell');
  const tOrders = useTranslations('orders');
  const errorText = useErrorText();
  const locale = useLocale();
  const [theme] = useTheme();
  const { state: live, dispatch, retry, p95 } = useLiveDispatch({ token: session.accessToken, locale, onUnauthorized: onExpired });
  const counts = useMemo(() => indicators(live), [live]);
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<Selection>(null);
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [showOrders, setShowOrders] = useState(true);
  const [showDrivers, setShowDrivers] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Ctrl/Cmd + K focuses the search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 6_000);
    return () => window.clearTimeout(id);
  }, [toast]);

  const openOrder = useCallback((orderId: number, intent: 'view' | 'assign' = 'view') => setSelection({ orderId, intent }), []);
  const selectOnMap = useCallback((orderId: number) => openOrder(orderId, 'view'), [openOrder]);

  const autoAssign = useCallback(
    async (orderId: number) => {
      dispatch({ type: 'auto_assign_requested', orderId });
      try {
        await api.autoAssign(orderId, locale);
      } catch (err) {
        dispatch({ type: 'auto_assign_rejected', orderId });
        setToast(errorText(err instanceof ApiFailure ? err.code : 'network_error'));
      }
    },
    [dispatch, locale, errorText],
  );

  const onSelectDriver = useCallback(
    (d: LiveDriver) => {
      if (d.activeOrderId) openOrder(d.activeOrderId, 'view');
    },
    [openOrder],
  );

  const onCreated = useCallback(
    (order: Order) => {
      dispatch({ type: 'order_updated', order });
      setNewOrderOpen(false);
      setSelection({ orderId: order.id, intent: 'view' });
    },
    [dispatch],
  );

  const markerLabels = useMemo(
    () => ({ driver: (name: string) => name, order: (code: string) => tOrders('open', { code }) }),
    [tOrders],
  );

  const reconnecting = live.connection === 'reconnecting';
  const showSyncError = !!live.syncError && !reconnecting;

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-[var(--bg)]">
      <div className="absolute inset-0 left-[72px]">
        <LiveMap
          theme={theme}
          drivers={live.drivers}
          orders={live.orders}
          stale={live.stale && live.loaded}
          selectedOrderId={selection?.orderId ?? null}
          onSelectOrder={selectOnMap}
          padding={MAP_PADDING}
          labels={markerLabels}
        />
      </div>

      {/* Icon rail */}
      <nav
        aria-label={tShell('map')}
        className="absolute inset-y-0 left-0 z-[5] flex w-[72px] flex-col items-center gap-1.5 bg-[var(--rail)] py-4 dark:border-r dark:border-[#1A2522]"
      >
        <div className="mb-4">
          <Logo />
        </div>
        <RailButton label={tShell('map')} icon="map" active />
        <RailButton label={tShell('orders')} icon="list" pressed={showOrders} onClick={() => setShowOrders((v) => !v)} dot={counts.delayed > 0} />
        <RailButton label={tShell('drivers')} icon="users" pressed={showDrivers} onClick={() => setShowDrivers((v) => !v)} />
        <div className="flex-1" />
        <ThemeToggle className="focus-ring grid size-[46px] cursor-pointer place-items-center rounded-xl text-[#8FA29B] hover:text-white" />
        <LocaleToggle className="focus-ring grid size-[46px] cursor-pointer place-items-center rounded-xl text-[11px] font-extrabold text-[#8FA29B] hover:text-white" />
        <button
          type="button"
          onClick={onLogout}
          title={`${tShell('account', { name: session.user.name })} · ${tShell('logout')}`}
          aria-label={tShell('logout')}
          className="focus-ring group mt-2 grid size-[38px] cursor-pointer place-items-center rounded-full bg-[#2B3D37] text-[13px] font-extrabold text-[#DDEBE5]"
        >
          <span className="group-hover:hidden">{initials(session.user.name)}</span>
          <span className="hidden group-hover:block">
            <Icon name="logout" small />
          </span>
        </button>
      </nav>

      {/* Top bar */}
      <header className="float absolute top-4 right-5 left-[92px] z-[4] flex h-[58px] items-center gap-3.5 pr-3 pl-4">
        <label className="flex h-[38px] w-[330px] min-w-[180px] shrink items-center gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] px-3 text-[13.5px] text-[var(--faint)] focus-within:border-[var(--signal)]">
          <Icon name="search" />
          <span className="sr-only">{t('search')}</span>
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('search')}
            className="h-full min-w-0 flex-1 bg-transparent text-[var(--ink)] outline-none placeholder:text-[var(--faint)]"
          />
          <kbd className="mono rounded-md border border-[var(--line)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--faint)]">
            {t('searchShortcut')}
          </kbd>
        </label>

        <LiveChip connection={live.connection} attempt={live.attempt} p95={p95} />

        <div className="ml-1 hidden gap-1.5 xl:flex">
          <Kpi color={LOOK_COLORS.in_transit} label={t('kpiInTransit')} value={counts.inTransit} />
          <Kpi color="var(--st-created)" label={t('kpiUnassigned')} value={counts.unassigned} />
          <Kpi color="var(--st-delay)" label={t('kpiDelayed')} value={counts.delayed} />
          <Kpi color="var(--st-offline)" label={t('kpiNoSignal')} value={counts.noSignal} />
        </div>

        <button type="button" className="btn btn-primary ml-auto" onClick={() => setNewOrderOpen(true)}>
          <Icon name="plus" />
          {t('newOrder')}
        </button>
      </header>

      {showOrders && (
        <div className="absolute top-[90px] bottom-5 left-[92px] z-[4] w-[384px]">
          <OrdersPanel
            live={live}
            counts={counts}
            query={query}
            selectedOrderId={selection?.orderId ?? null}
            onOpen={openOrder}
            onAutoAssign={autoAssign}
            onNewOrder={() => setNewOrderOpen(true)}
          />
        </div>
      )}

      {showDrivers && (
        <div className="absolute top-[90px] right-5 bottom-24 z-[4] hidden w-[300px] lg:block">
          <DriversPanel live={live} counts={counts} query={query} onSelectDriver={onSelectDriver} />
        </div>
      )}

      <Legend />

      {reconnecting && (
        <div
          role="status"
          className="absolute bottom-7 left-1/2 z-[6] flex max-w-[min(760px,calc(100%-120px))] -translate-x-1/2 items-center gap-2.5 rounded-xl bg-[var(--st-delay)] px-3.5 py-3 text-[13px] font-semibold text-white shadow-[var(--shadow)]"
        >
          <Icon name="refresh" />
          {t('reconnectBanner')}
        </div>
      )}

      {showSyncError && (
        <div
          role="alert"
          className="absolute right-5 bottom-6 z-[6] flex items-center gap-2.5 rounded-xl bg-[#B23434] px-3.5 py-3 text-[13px] font-semibold text-white shadow-[var(--shadow)]"
        >
          <Icon name="warning" />
          <span>
            {t.rich('syncError', { code: live.syncError!, c: (chunks) => <span className="mono">{chunks}</span> })}
          </span>
          <button type="button" onClick={retry} className="focus-ring ml-2 cursor-pointer rounded font-extrabold underline">
            {t('retry')}
          </button>
        </div>
      )}

      {toast && (
        <div
          role="alert"
          className="absolute bottom-6 left-1/2 z-[6] flex -translate-x-1/2 items-center gap-2.5 rounded-xl bg-[#0F1A17] px-3.5 py-3 text-[13px] font-semibold text-white shadow-[var(--shadow)]"
        >
          <Icon name="warning" />
          {toast}
        </div>
      )}

      {selection && (
        <OrderDetailSlot orderId={selection.orderId} intent={selection.intent} live={live} onClose={() => setSelection(null)} />
      )}
      <NewOrderSlot open={newOrderOpen} live={live} onClose={() => setNewOrderOpen(false)} onCreated={onCreated} />
    </main>
  );
}

function RailButton({
  label,
  icon,
  active,
  pressed,
  dot,
  onClick,
}: {
  label: string;
  icon: 'map' | 'list' | 'users';
  active?: boolean;
  pressed?: boolean;
  dot?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      aria-pressed={pressed}
      className={`focus-ring relative grid size-[46px] cursor-pointer place-items-center rounded-xl ${
        active ? 'bg-[var(--rail-on)] text-white' : pressed ? 'text-[#DDEBE5] hover:bg-[var(--rail-on)]' : 'text-[#5E716A] hover:bg-[var(--rail-on)]'
      }`}
    >
      {active && <span className="absolute top-3 bottom-3 -left-[13px] w-[3px] rounded bg-[var(--signal)]" />}
      <Icon name={icon} />
      {dot && <span className="absolute top-[9px] right-[9px] size-2 rounded-full border-2 border-[var(--rail)] bg-[var(--st-delay)]" />}
    </button>
  );
}

function LiveChip({ connection, attempt, p95 }: { connection: string; attempt: number; p95: number | null }) {
  const t = useTranslations('dispatch');
  if (connection === 'live')
    return (
      <span className="live" role="status">
        <span className="dot" />
        {t('live')}
        {p95 !== null && <small>{t('p95', { ms: p95 })}</small>}
      </span>
    );
  if (connection === 'reconnecting')
    return (
      <span className="live warn" role="status">
        <span className="dot" />
        {t('reconnecting')}
        {attempt > 0 && <small>{t('attempt', { n: attempt })}</small>}
      </span>
    );
  return (
    <span className="live warn" role="status">
      <span className="dot" />
      {connection === 'syncing' ? t('syncing') : t('connecting')}
    </span>
  );
}

function Kpi({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <span className="flex h-[34px] items-center gap-[7px] rounded-[9px] border border-[var(--line)] px-[11px] text-[12.5px] font-semibold whitespace-nowrap text-[var(--muted)]">
      <span className="size-[9px] rounded-[3px]" style={{ background: color }} aria-hidden="true" />
      {label}
      <b className="mono text-[13.5px] text-[var(--ink)]">{value}</b>
    </span>
  );
}

function Legend() {
  const t = useTranslations('drivers.look');
  const tD = useTranslations('dispatch');
  const items = (['free', 'assigned', 'picked_up', 'in_transit', 'offline'] as const).map((k) => ({
    k,
    color: k === 'free' ? 'var(--ink)' : LOOK_COLORS[k],
  }));
  return (
    <div
      aria-label={tD('legendTitle')}
      className="float absolute right-5 bottom-9 z-[3] hidden items-center gap-3.5 px-3.5 py-2.5 text-xs font-semibold text-[var(--muted)] lg:flex"
    >
      {items.map(({ k, color }) => (
        <span key={k} className="flex items-center gap-1.5">
          <span className="size-[9px] rounded-full" style={{ background: color }} aria-hidden="true" />
          {t(k)}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <span className="flex gap-[3px]" aria-hidden="true">
          <span className="h-[3px] w-[6px] rounded bg-[var(--ink)]" />
          <span className="h-[3px] w-[6px] rounded bg-[var(--ink)]" />
        </span>
        {tD('legendPending')}
      </span>
    </div>
  );
}
