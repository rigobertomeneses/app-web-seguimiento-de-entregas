'use client';
// Order detail (sketch faro-panel-4): fixed column with ETA, progress, recipient, driver, timeline and the actions the
// state allows; map with the travelled route (solid) and the pending leg (dashed). It covers the dispatch map while
// open and follows the order live: `order:updated` and `driver:moved` through the dispatch state, `tracking:updated`
// through `order:watch`. A 409 shows the message of its code and reloads the detail.
import type { Candidate, Order, OrderDetail, OrderEvent } from '@faro/contracts';
import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Icon, type IconName } from '@/components/Icon';
import { DelayedPill, StatusPill } from '@/components/StatusPill';
import { api, ApiFailure } from '@/lib/api';
import { formatTime } from '@/lib/format';
import { readSession } from '@/lib/session';
import { useErrorText } from '@/lib/useErrorText';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/lib/useTheme';
import { driverLook, initials, LOOK_COLORS, secondsSince } from '../live/selectors';
import type { LiveState } from '../live/state';
import { availableActions, isConflict } from './actions';
import { formatDistance } from './candidates';
import { CandidateList } from './CandidateList';
import { OrderIcon } from './icons';
import { Avatar, CopyLink, Dialog, Progress } from './parts';
import { appendRoute, buildRouteLines, isMoving, type RoutePoint } from './route';
import { etaMinutes, stepsFromStatus } from './tracking';
import { useOrderWatch } from './useOrderWatch';

const OrderMap = dynamic(() => import('./OrderMap'), { ssr: false });

/** While the parcel is on its way the ETA is computed when read (ADR 0010): reload it this often. */
const ETA_REFRESH_MS = 30_000;
const VEHICLE_ICON: Record<'moto' | 'bike' | 'car', IconName> = { moto: 'moto', bike: 'bike', car: 'car' };

interface Props {
  orderId: number;
  intent: 'view' | 'assign';
  live: LiveState;
  onClose: () => void;
}

type Load = { kind: 'loading' } | { kind: 'error'; code: string } | { kind: 'ready'; detail: OrderDetail };
type Pending = null | 'cancel' | 'fail' | 'link';

export function OrderDetailView({ orderId, intent, live, onClose }: Props) {
  const t = useTranslations('detail');
  const errorText = useErrorText();
  const locale = useLocale();
  const [theme] = useTheme();
  const now = useNow(1_000);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [extra, setExtra] = useState<RoutePoint[]>([]);
  const [choosing, setChoosing] = useState(intent === 'assign');
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [dialog, setDialogState] = useState<Pending>(null);
  const setDialog = (d: Pending) => {
    if (d) setNotice(null);
    setDialogState(d);
  };
  const [newLink, setNewLink] = useState<string | null>(null);
  const token = useMemo(() => readSession()?.accessToken ?? null, []);
  const backRef = useRef<HTMLButtonElement>(null);

  // ---- Loading -------------------------------------------------------------------------------------------------
  const reqId = useRef(0);
  const reload = useCallback(async () => {
    const id = ++reqId.current;
    try {
      const detail = await api.orderDetail(orderId, locale);
      if (id !== reqId.current) return;
      setLoad({ kind: 'ready', detail });
      setExtra([]);
    } catch (err) {
      if (id !== reqId.current) return;
      const code = err instanceof ApiFailure ? err.code : 'network_error';
      setLoad((prev) => (prev.kind === 'ready' && code === 'network_error' ? prev : { kind: 'error', code }));
    }
  }, [orderId, locale]);

  const debounce = useRef<number | null>(null);
  const scheduleReload = useCallback(() => {
    if (debounce.current) window.clearTimeout(debounce.current);
    debounce.current = window.setTimeout(() => void reload(), 250);
  }, [reload]);
  useEffect(() => () => {
    if (debounce.current) window.clearTimeout(debounce.current);
  }, []);

  useEffect(() => {
    setLoad({ kind: 'loading' });
    setChoosing(intent === 'assign');
    setNotice(null);
    void reload();
  }, [reload, intent]);

  useEffect(() => {
    backRef.current?.focus();
  }, [orderId]);

  useOrderWatch(orderId, token, scheduleReload);

  // Escape goes back to the map (unless a dialog is open: it handles its own Escape).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // ---- Live order and driver -----------------------------------------------------------------------------------
  const detail = load.kind === 'ready' ? load.detail : null;
  const liveOrder = live.orders[orderId];
  const order: Order | null = useMemo(() => {
    if (!detail) return liveOrder ?? null;
    if (liveOrder && Date.parse(liveOrder.updatedAt) > Date.parse(detail.order.updatedAt)) return liveOrder;
    return detail.order;
  }, [detail, liveOrder]);

  // A newer order from the socket means a state change: the timeline and the route come with the detail.
  const lastSeen = useRef<string | null>(null);
  useEffect(() => {
    if (!detail || !liveOrder) return;
    if (Date.parse(liveOrder.updatedAt) > Date.parse(detail.order.updatedAt) && lastSeen.current !== liveOrder.updatedAt) {
      lastSeen.current = liveOrder.updatedAt;
      scheduleReload();
    }
  }, [detail, liveOrder, scheduleReload]);

  const status = order?.status ?? null;
  const moving = status ? isMoving(status) : false;

  useEffect(() => {
    if (!moving) return;
    const id = window.setInterval(() => void reload(), ETA_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [moving, reload]);

  const driverId = order?.driverId ?? null;
  const liveDriver = driverId ? live.drivers[driverId] : undefined;
  const driver = liveDriver ?? (detail?.driver && detail.driver.id === driverId ? detail.driver : null);

  // Positions received while the detail is open extend the route until the next reload.
  const livePos = liveDriver?.position ?? null;
  useEffect(() => {
    if (!moving || !livePos) return;
    setExtra((prev) => appendRoute(prev, [{ lat: livePos.lat, lng: livePos.lng, recordedAt: livePos.recordedAt }]));
  }, [moving, livePos]);

  const lines = useMemo(() => {
    if (!detail || !order) return null;
    return buildRouteLines({
      route: appendRoute(detail.route, extra),
      live: moving && driver?.position ? { ...driver.position } : null,
      destination: order.address,
      status: order.status,
    });
  }, [detail, order, extra, moving, driver]);

  // ---- Candidates ----------------------------------------------------------------------------------------------
  // Asked again when a driver's availability changes (took an order, lost signal), not on every position.
  const availability = useMemo(
    () =>
      Object.values(live.drivers)
        .map((d) => `${d.id}:${d.onShift ? 1 : 0}:${d.status}:${d.activeOrderId ?? ''}`)
        .join('|'),
    [live.drivers],
  );
  useEffect(() => {
    if (!choosing || status !== 'created') return;
    const ctrl = new AbortController();
    setCandidates(null);
    api
      .candidates(orderId, locale, ctrl.signal)
      .then((c) => {
        setCandidates(c);
        setChosen((prev) => (prev && c.some((x) => x.driver.id === prev && x.eligible) ? prev : null));
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setCandidates([]);
        setNotice({ tone: 'error', text: errorText(err instanceof ApiFailure ? err.code : 'network_error') });
      });
    return () => ctrl.abort();
  }, [choosing, status, orderId, locale, errorText, availability]);

  useEffect(() => {
    if (status !== 'created') {
      setChoosing(false);
      setSearching(false);
    }
  }, [status]);
  useEffect(() => {
    if (live.assignmentFailed[orderId]) setSearching(false);
  }, [live.assignmentFailed, orderId]);

  // ---- Actions -------------------------------------------------------------------------------------------------
  const fail = (err: unknown) => {
    const f = err instanceof ApiFailure ? err : new ApiFailure(0, 'network_error');
    if (f.status === 401) return;
    let text = errorText(f.code);
    if (f.code === 'driver_not_available' && typeof f.details?.reason === 'string' && t.has(`unavailable.${f.details.reason}`)) {
      text = t(`unavailable.${f.details.reason}`);
    }
    setNotice({ tone: 'error', text });
    if (isConflict(f.status)) void reload();
  };

  const run = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      if (done) setNotice({ tone: 'info', text: done });
      await reload();
      return true;
    } catch (err) {
      fail(err);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const assign = async () => {
    if (!chosen) return;
    if (await run(() => api.assign(orderId, chosen, locale), t('done.assigned'))) setChoosing(false);
  };
  const autoAssign = () => {
    setSearching(true);
    void run(() => api.autoAssign(orderId, locale), t('done.searching')).then((ok) => !ok && setSearching(false));
  };
  const unassign = () => void run(() => api.unassign(orderId, locale), t('done.unassigned'));

  // ---- Render --------------------------------------------------------------------------------------------------
  if (load.kind === 'loading' && !order) return <Shell onClose={onClose} backRef={backRef} loading />;
  if (load.kind === 'error' && !detail)
    return (
      <Shell onClose={onClose} backRef={backRef}>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <span className="grid size-14 place-items-center rounded-2xl bg-[var(--surface-2)] text-[var(--muted)]">
            <Icon name="warning" />
          </span>
          <p className="text-[15px] font-extrabold">{load.code === 'not_found' ? t('notFound') : t('loadError')}</p>
          <p className="text-[13px] text-[var(--muted)]">{errorText(load.code)}</p>
          <button type="button" className="btn btn-ghost" onClick={() => void reload()}>
            <Icon name="refresh" small />
            {t('retry')}
          </button>
        </div>
      </Shell>
    );
  if (!order || !detail) return <Shell onClose={onClose} backRef={backRef} loading />;

  const actions = availableActions(order.status);
  const look = liveDriver ? driverLook(liveDriver, live.orders) : null;
  const driverColor = look && look !== 'off_shift' && look !== 'offline' ? LOOK_COLORS[look] : LOOK_COLORS.offline;
  const ago = driver ? secondsSince(driver.lastSeenAt, now) : null;
  const reached = Object.fromEntries(detail.timeline.filter((e) => e.to).map((e) => [e.to!, true]));
  const eta = order.eta;
  const etaLabel = eta ? `${formatTime(eta.at, locale)} ${t('approx')}` : null;

  return (
    <Shell
      onClose={onClose}
      backRef={backRef}
      header={
        <>
          <span className="mono text-[18px] font-bold whitespace-nowrap">{order.code}</span>
          <StatusPill status={order.status} />
          {order.delayed && !['delivered', 'cancelled', 'failed'].includes(order.status) && <DelayedPill />}
          {actions.includes('regenerateLink') && (
            <button type="button" className="btn btn-ghost btn-sm ml-auto" onClick={() => setDialog('link')} title={t('newLinkHint')}>
              <OrderIcon name="link" small />
              {t('newLink')}
            </button>
          )}
        </>
      }
      map={
        <>
          <OrderMap
            theme={theme}
            destination={order.address}
            destinationLabel={`${order.address.street} ${order.address.number}`}
            driver={
              driver?.position && (moving || order.status === 'assigned')
                ? {
                    lat: driver.position.lat,
                    lng: driver.position.lng,
                    heading: driver.position.heading,
                    initials: initials(driver.name),
                    color: driverColor,
                    label: driver.name,
                    dim: live.stale || driver.status === 'offline',
                  }
                : null
            }
            bubble={moving ? etaLabel : null}
            done={lines?.done}
            pending={lines?.pending}
            fitKey={`${order.id}-${order.status}`}
            padding={{ top: 90, bottom: 60, left: 60, right: 60 }}
            ariaLabel={t('mapLabel', { code: order.code })}
          />
          <div className="float absolute top-4 left-4 z-[2] flex flex-wrap items-center gap-4 px-3.5 py-2.5 text-[12.5px] font-semibold text-[var(--muted)]">
            <span className="flex items-center gap-2">
              <span className="h-[4px] w-5 rounded bg-[var(--ink)]" aria-hidden="true" />
              {t('legendDone')}
            </span>
            <span className="flex items-center gap-2">
              <span className="flex gap-[3px]" aria-hidden="true">
                <span className="h-[4px] w-[7px] rounded bg-[var(--signal)]" />
                <span className="h-[4px] w-[7px] rounded bg-[var(--signal)]" />
              </span>
              {t('legendPending')}
            </span>
          </div>
        </>
      }
      footer={
        actions.length > 0 && (
          <div className="flex flex-col gap-2.5">
            {notice && (
              <p
                role={notice.tone === 'error' ? 'alert' : 'status'}
                className={`flex items-center gap-1.5 text-[13px] font-semibold ${notice.tone === 'error' ? 'text-[var(--st-failed)]' : 'text-[var(--signal-text)]'}`}
              >
                <Icon name={notice.tone === 'error' ? 'warning' : 'check'} small />
                {notice.text}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {actions.includes('autoAssign') && (
                <button type="button" className="btn btn-ghost" disabled={busy || searching} onClick={autoAssign}>
                  <Icon name="bolt" small />
                  {searching ? t('searching') : t('autoAssign')}
                </button>
              )}
              {actions.includes('chooseDriver') && (
                <button type="button" className="btn btn-ghost" aria-expanded={choosing} onClick={() => setChoosing((v) => !v)}>
                  <OrderIcon name="user" small />
                  {t('chooseDriver')}
                </button>
              )}
              {actions.includes('unassign') && (
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={unassign}>
                  {t('unassign')}
                </button>
              )}
              {actions.includes('fail') && (
                <button type="button" className="btn btn-ghost text-[var(--st-failed)]" disabled={busy} onClick={() => setDialog('fail')}>
                  {t('fail')}
                </button>
              )}
              {actions.includes('cancel') && (
                <button type="button" className="btn btn-ghost text-[var(--st-failed)]" disabled={busy} onClick={() => setDialog('cancel')}>
                  {t('cancel')}
                </button>
              )}
            </div>
            <p className="text-[12px] text-[var(--faint)]">{t('codeNote')}</p>
          </div>
        )
      }
    >
      {/* ETA or window */}
      <section className="flex items-end gap-4" aria-label={moving ? t('etaTitle') : t('windowTitle')}>
        {moving ? (
          <>
            <div>
              <p className="text-[13px] font-semibold text-[var(--muted)]">{t('etaTitle')}</p>
              <p className="mono text-[44px] leading-none font-bold tracking-tight">{eta ? formatTime(eta.at, locale) : '—'}</p>
            </div>
            <div className="min-w-0 flex-1 pb-1">
              {eta ? (
                <p className="mono text-[15px] font-bold">
                  {formatDistance(eta.remainingM, locale)} · {t('minutes', { n: etaMinutes(eta.at, now) })}
                </p>
              ) : (
                <p className="text-[13px] font-semibold">{t('noEta')}</p>
              )}
              <p className="text-[12.5px] text-[var(--muted)]">{t('etaHint')}</p>
            </div>
            <span
              className={`mb-1 flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-bold whitespace-nowrap ${
                order.delayed ? 'bg-[var(--delay-soft)] text-[var(--st-delay)]' : 'bg-[var(--signal-soft)] text-[var(--signal-text)]'
              }`}
            >
              <Icon name={order.delayed ? 'warning' : 'check'} small />
              {order.delayed ? t('late') : t('onTime')}
            </span>
          </>
        ) : (
          <div>
            <p className="text-[13px] font-semibold text-[var(--muted)]">{t('windowTitle')}</p>
            <p className="mono text-[28px] leading-tight font-bold">
              {formatTime(order.windowStart, locale)} – {formatTime(order.windowEnd, locale)}
            </p>
          </div>
        )}
      </section>

      <Progress steps={stepsFromStatus(order.status, reached)} />

      <div className="grid grid-cols-2 gap-3">
        <section className="rounded-xl border border-[var(--line)] p-3.5" aria-labelledby="od-recipient">
          <h3 id="od-recipient" className="text-[12.5px] font-bold text-[var(--muted)]">
            {t('recipient')}
          </h3>
          <p className="mt-1.5 text-[15px] font-extrabold">{order.recipientName}</p>
          <p className="text-[13px] text-[var(--muted)]">
            {order.address.street} {order.address.number}, {order.address.area}
          </p>
          {order.address.notes && <p className="mt-0.5 text-[13px] text-[var(--muted)]">{order.address.notes}</p>}
        </section>
        <section className="rounded-xl border border-[var(--line)] p-3.5" aria-labelledby="od-driver">
          <h3 id="od-driver" className="text-[12.5px] font-bold text-[var(--muted)]">
            {t('driver')}
          </h3>
          {driver ? (
            <div className="mt-1.5 flex items-center gap-2.5">
              <Avatar text={initials(driver.name)} color={driverColor} dot={driver.status === 'offline' ? 'var(--st-failed)' : 'var(--signal)'} />
              <div className="min-w-0 leading-tight">
                <p className="truncate text-[14.5px] font-extrabold">{driver.name}</p>
                <p className={`flex items-center gap-1 text-[12.5px] ${driver.status === 'offline' ? 'text-[var(--st-failed)]' : 'text-[var(--muted)]'}`}>
                  <Icon name={driver.status === 'offline' ? 'signalOff' : VEHICLE_ICON[driver.vehicle]} small />
                  {t(`vehicle.${driver.vehicle}`)}
                  {ago !== null && ` · ${ago < 120 ? t('agoSeconds', { s: ago }) : t('agoMinutes', { m: Math.floor(ago / 60) })}`}
                </p>
              </div>
            </div>
          ) : (
            <p className="mt-1.5 text-[13px] text-[var(--muted)]">{t('noDriver')}</p>
          )}
        </section>
      </div>

      {choosing && order.status === 'created' && (
        <section aria-labelledby="od-candidates" className="flex flex-col gap-2.5 rounded-xl border border-[var(--line)] p-3.5">
          <h3 id="od-candidates" className="text-[14px] font-extrabold">
            {t('candidatesTitle')}
          </h3>
          <p id="od-candidates-help" className="text-[12.5px] text-[var(--muted)]">
            {t('candidatesHelp')}
          </p>
          {candidates === null ? (
            <div aria-busy="true" className="flex flex-col gap-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="skeleton h-[58px]" />
              ))}
            </div>
          ) : (
            <CandidateList
              name="od-driver"
              candidates={candidates}
              selectedId={chosen}
              onSelect={setChosen}
              orders={live.orders}
              describedBy="od-candidates-help"
            />
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => setChoosing(false)}>
              {t('close')}
            </button>
            <button type="button" className="btn btn-primary" disabled={!chosen || busy} onClick={() => void assign()}>
              {t('assign')}
            </button>
          </div>
        </section>
      )}

      <section aria-labelledby="od-timeline">
        <h3 id="od-timeline" className="mb-3 text-[12px] font-extrabold tracking-[.07em] text-[var(--faint)] uppercase">
          {t('timeline')}
        </h3>
        <Timeline events={detail.timeline} />
      </section>

      <ReasonDialog
        kind={dialog === 'cancel' || dialog === 'fail' ? dialog : null}
        busy={busy}
        error={notice?.tone === 'error' ? notice.text : null}
        onClose={() => setDialog(null)}
        onConfirm={async (reason) => {
          const kind = dialog;
          const ok = await run(
            () => (kind === 'cancel' ? api.cancel(orderId, reason, locale) : api.fail(orderId, reason, locale)),
            kind === 'cancel' ? t('done.cancelled') : t('done.failed'),
          );
          if (ok) setDialog(null);
          return ok;
        }}
      />

      <Dialog
        open={dialog === 'link'}
        title={newLink ? t('linkDialog.doneTitle') : t('linkDialog.title')}
        onClose={() => {
          setDialog(null);
          setNewLink(null);
        }}
      >
        {newLink ? (
          <>
            <CopyLink url={newLink} />
            <p className="text-[12.5px] leading-snug text-[var(--muted)]">{t('linkDialog.once')}</p>
            <div className="flex justify-end">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setDialog(null);
                  setNewLink(null);
                }}
              >
                {t('linkDialog.close')}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="text-[13.5px] leading-snug text-[var(--muted)]">{t('linkDialog.body')}</p>
            {notice?.tone === 'error' && (
              <p role="alert" className="text-[13px] font-semibold text-[var(--st-failed)]">
                {notice.text}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)}>
                {t('linkDialog.keep')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setNotice(null);
                  try {
                    const r = await api.regenerateLink(orderId, locale);
                    setNewLink(r.trackingUrl);
                    void reload();
                  } catch (err) {
                    fail(err);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {t('linkDialog.confirm')}
              </button>
            </div>
          </>
        )}
      </Dialog>
    </Shell>
  );
}

function Shell({
  onClose,
  backRef,
  header,
  map,
  footer,
  loading,
  children,
}: {
  onClose: () => void;
  backRef: RefObject<HTMLButtonElement | null>;
  header?: ReactNode;
  map?: ReactNode;
  footer?: ReactNode;
  loading?: boolean;
  children?: ReactNode;
}) {
  const t = useTranslations('detail');
  return (
    <section aria-label={t('title')} className="absolute inset-y-0 right-0 left-[72px] z-[7] flex bg-[var(--bg)]">
      <div className="flex w-[480px] max-w-full flex-none flex-col border-r border-[var(--line)] bg-[var(--surface)]">
        <header className="flex min-h-[72px] items-center gap-2.5 border-b border-[var(--line)] px-5">
          <button
            ref={backRef}
            type="button"
            onClick={onClose}
            aria-label={t('back')}
            title={t('back')}
            className="focus-ring grid size-9 flex-none cursor-pointer place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-2)]"
          >
            <OrderIcon name="back" />
          </button>
          {header}
        </header>
        {loading ? (
          <div aria-busy="true" className="flex flex-col gap-4 p-5">
            <div className="skeleton h-12 w-1/2" />
            <div className="skeleton h-3 w-full" />
            <div className="grid grid-cols-2 gap-3">
              <div className="skeleton h-24" />
              <div className="skeleton h-24" />
            </div>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="skeleton h-10" />
            ))}
          </div>
        ) : (
          <>
            <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">{children}</div>
            {footer && <footer className="border-t border-[var(--line)] px-5 py-3.5">{footer}</footer>}
          </>
        )}
      </div>
      <div className="relative hidden flex-1 md:block">{map}</div>
    </section>
  );
}

const EVENT_ICON: Record<string, { icon: IconName; color: string }> = {
  created: { icon: 'check', color: 'var(--st-delivered)' },
  assigned: { icon: 'users', color: 'var(--st-assigned)' },
  unassigned: { icon: 'x', color: 'var(--st-created)' },
  picked_up: { icon: 'box', color: 'var(--st-picked)' },
  in_transit: { icon: 'arrowRight', color: 'var(--st-transit)' },
  delivered: { icon: 'check', color: 'var(--st-delivered)' },
  cancelled: { icon: 'x', color: 'var(--st-failed)' },
  failed: { icon: 'x', color: 'var(--st-failed)' },
  delivery_code_rejected: { icon: 'lock', color: 'var(--st-delay)' },
  tracking_link_regenerated: { icon: 'refresh', color: 'var(--st-created)' },
  assignment_failed: { icon: 'warning', color: 'var(--st-delay)' },
};

function Timeline({ events }: { events: OrderEvent[] }) {
  const t = useTranslations('timeline');
  const locale = useLocale();
  if (events.length === 0) return <p className="text-[13px] text-[var(--muted)]">{t('empty')}</p>;
  return (
    <ol className="flex flex-col">
      {events.map((e, i) => {
        const look = EVENT_ICON[e.type] ?? { icon: 'clock' as IconName, color: 'var(--st-created)' };
        const title = t.has(`type.${e.type}`) ? t(`type.${e.type}`) : e.type;
        const who =
          e.actor === 'system'
            ? e.type === 'assigned'
              ? t('actor.systemAuto')
              : t('actor.system')
            : e.actor === 'driver'
              ? t('actor.driver', { name: e.actorName ?? t('actor.unknown') })
              : t('actor.dispatcher', { name: e.actorName ?? t('actor.unknown') });
        const last = i === events.length - 1;
        return (
          <li key={`${e.at}-${i}`} className="relative grid grid-cols-[32px_1fr_auto] gap-x-3 pb-4">
            {!last && <span aria-hidden="true" className="absolute top-8 bottom-0 left-[15px] w-[2px] bg-[var(--line)]" />}
            <span className="relative grid size-8 place-items-center rounded-full text-white" style={{ background: look.color }} aria-hidden="true">
              <Icon name={look.icon} small />
            </span>
            <div className="min-w-0 pt-0.5">
              <p className="text-[14.5px] font-bold">{title}</p>
              <p className="text-[13px] text-[var(--muted)]">
                {who}
                {e.note ? ` · ${t('reason', { note: e.note })}` : ''}
              </p>
            </div>
            <time dateTime={e.at} className="mono pt-1 text-[12.5px] font-semibold text-[var(--muted)]">
              {formatTime(e.at, locale)}
            </time>
          </li>
        );
      })}
    </ol>
  );
}

const FAIL_REASONS = ['nobodyHome', 'wrongAddress', 'refused'] as const;

function ReasonDialog({
  kind,
  busy,
  error: serverError,
  onClose,
  onConfirm,
}: {
  kind: 'cancel' | 'fail' | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<boolean>;
}) {
  const t = useTranslations('detail.reasonDialog');
  const [reason, setReason] = useState('');
  const [error, setError] = useState(false);
  useEffect(() => {
    setReason('');
    setError(false);
  }, [kind]);
  return (
    <Dialog open={kind !== null} title={kind === 'fail' ? t('failTitle') : t('cancelTitle')} onClose={onClose}>
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const r = reason.trim();
          if (!r) {
            setError(true);
            return;
          }
          void onConfirm(r.slice(0, 200));
        }}
      >
        <p className="text-[13.5px] leading-snug text-[var(--muted)]">{kind === 'fail' ? t('failBody') : t('cancelBody')}</p>
        {kind === 'fail' && (
          <div className="flex flex-wrap gap-1.5">
            {FAIL_REASONS.map((r) => (
              <button key={r} type="button" className="btn btn-ghost btn-sm" onClick={() => setReason(t(`preset.${r}`))}>
                {t(`preset.${r}`)}
              </button>
            ))}
          </div>
        )}
        <label htmlFor="od-reason" className="text-[13px] font-bold">
          {t('label')}
        </label>
        <textarea
          id="od-reason"
          autoFocus
          rows={3}
          maxLength={200}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setError(false);
          }}
          aria-invalid={error || undefined}
          aria-describedby={error ? 'od-reason-error' : undefined}
          className={`w-full resize-none rounded-[10px] border bg-[var(--surface)] px-3 py-2 text-[14px] outline-none focus:border-[var(--signal)] ${
            error ? 'border-[var(--st-failed)]' : 'border-[var(--line)]'
          }`}
        />
        {error && (
          <p id="od-reason-error" className="text-[12px] font-semibold text-[var(--st-failed)]">
            {t('required')}
          </p>
        )}
        {serverError && (
          <p role="alert" className="text-[13px] font-semibold text-[var(--st-failed)]">
            {serverError}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('back')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {kind === 'fail' ? t('failConfirm') : t('cancelConfirm')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
