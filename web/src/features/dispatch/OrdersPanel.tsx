'use client';
// Floating panel with today's orders by state (sketch faro-panel-2, left).
import type { Order } from '@faro/contracts';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { Icon } from '@/components/Icon';
import { DelayedPill, StatusPill } from '@/components/StatusPill';
import { formatTime } from '@/lib/format';
import { driverLook, groupOrders, initials, LOOK_COLORS, type Indicators, type OrdersTab } from '../live/selectors';
import type { LiveState } from '../live/state';

interface Props {
  live: LiveState;
  counts: Indicators;
  query: string;
  selectedOrderId: number | null;
  onOpen: (orderId: number, intent: 'view' | 'assign') => void;
  onAutoAssign: (orderId: number) => void;
  onNewOrder: () => void;
}

const TABS: { id: OrdersTab; label: string; count: (c: Indicators) => number }[] = [
  { id: 'active', label: 'tabActive', count: (c) => c.active },
  { id: 'unassigned', label: 'tabUnassigned', count: (c) => c.unassigned },
  { id: 'in_transit', label: 'tabInTransit', count: (c) => c.inTransit },
  { id: 'done', label: 'tabDone', count: (c) => c.done },
];

export function OrdersPanel({ live, counts, query, selectedOrderId, onOpen, onAutoAssign, onNewOrder }: Props) {
  const t = useTranslations('orders');
  const [tab, setTab] = useState<OrdersTab>('active');
  const groups = useMemo(() => groupOrders(live, tab, query), [live, tab, query]);
  const shown = groups.unassigned.length + groups.ongoing.length + groups.done.length;

  return (
    <section aria-labelledby="orders-title" className="float flex h-full flex-col overflow-hidden">
      <header className="flex items-center gap-2 px-4 pt-4 pb-2.5">
        <h2 id="orders-title" className="text-base font-extrabold tracking-tight">
          {t('title')}
        </h2>
        <span className="mono rounded-md border border-[var(--line)] bg-[var(--surface-2)] px-1.5 text-xs font-bold text-[var(--muted)]">
          {live.loaded ? counts.total : '–'}
        </span>
      </header>

      <div role="tablist" aria-label={t('title')} className="flex gap-1 border-b border-[var(--line)] px-3 pb-2.5">
        {TABS.map((tb) => {
          const on = tab === tb.id;
          return (
            <button
              key={tb.id}
              role="tab"
              type="button"
              aria-selected={on}
              onClick={() => setTab(tb.id)}
              className={`focus-ring flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-1 py-2 text-xs font-bold whitespace-nowrap ${
                on ? 'bg-[var(--ink)] text-[var(--surface)]' : 'text-[var(--muted)] hover:bg-[var(--surface-2)]'
              }`}
            >
              {t(tb.label)}
              <b className="mono text-[11px] opacity-80">{live.loaded ? tb.count(counts) : 0}</b>
            </button>
          );
        })}
      </div>

      <div role="tabpanel" className="scroll-thin flex flex-1 flex-col gap-1.5 overflow-y-auto p-2">
        {!live.loaded ? (
          <OrdersSkeleton />
        ) : shown === 0 ? (
          counts.total === 0 && !query ? (
            <Empty title={t('emptyTitle')} body={t('emptyBody')} action={onNewOrder} />
          ) : (
            <Empty title={t('emptyFilteredTitle')} body={t('emptyFilteredBody')} />
          )
        ) : (
          <>
            {groups.unassigned.length > 0 && <GroupTitle text={t('groupUnassigned', { n: groups.unassigned.length })} />}
            {groups.unassigned.map((o) => (
              <OrderCard key={o.id} order={o} live={live} selected={o.id === selectedOrderId} onOpen={onOpen} onAutoAssign={onAutoAssign} />
            ))}
            {groups.ongoing.length > 0 && <GroupTitle text={t('groupOngoing', { n: groups.ongoing.length })} />}
            {groups.ongoing.map((o) => (
              <OrderCard key={o.id} order={o} live={live} selected={o.id === selectedOrderId} onOpen={onOpen} onAutoAssign={onAutoAssign} />
            ))}
            {groups.done.length > 0 && <GroupTitle text={t('groupDone', { n: groups.done.length })} />}
            {groups.done.map((o) => (
              <OrderCard key={o.id} order={o} live={live} selected={o.id === selectedOrderId} onOpen={onOpen} onAutoAssign={onAutoAssign} />
            ))}
          </>
        )}
      </div>
    </section>
  );
}

function GroupTitle({ text }: { text: string }) {
  return <h3 className="px-1.5 pt-2 pb-0.5 text-[11px] font-extrabold tracking-[.07em] text-[var(--faint)] uppercase">{text}</h3>;
}

function OrderCard({
  order,
  live,
  selected,
  onOpen,
  onAutoAssign,
}: {
  order: Order;
  live: LiveState;
  selected: boolean;
  onOpen: Props['onOpen'];
  onAutoAssign: Props['onAutoAssign'];
}) {
  const t = useTranslations('orders');
  const tDrivers = useTranslations('drivers');
  const locale = useLocale();
  const driver = order.driverId ? live.drivers[order.driverId] : undefined;
  const searching = !!live.searching[order.id];
  const failed = !!live.assignmentFailed[order.id];
  const look = driver ? driverLook(driver, live.orders) : null;

  return (
    <article
      className={`relative grid grid-cols-[1fr_auto] gap-x-2.5 gap-y-1 rounded-xl border bg-[var(--surface)] px-3 py-[11px] ${
        selected ? 'border-[var(--signal)] shadow-[0_0_0_3px_rgb(15_164_108/15%)]' : 'border-[var(--line)]'
      }`}
    >
      <div className="min-w-0">
        <div className="mono flex flex-wrap items-center gap-2 text-xs font-bold text-[var(--muted)]">
          {/* The whole card opens the detail; the action buttons below sit above this overlay. */}
          <button
            type="button"
            onClick={() => onOpen(order.id, 'view')}
            aria-label={t('open', { code: order.code })}
            className="focus-ring cursor-pointer rounded after:absolute after:inset-0 after:rounded-xl after:content-['']"
          >
            {order.code}
          </button>
          <StatusPill status={order.status} />
          {order.delayed && order.status !== 'delivered' && <DelayedPill />}
        </div>
        <div className="mt-1 truncate text-sm font-bold">{order.recipientName}</div>
      </div>
      <div className="mono text-right text-sm font-bold">
        {order.eta ? formatTime(order.eta.at, locale) : '—'}
        <small className="block font-sans text-[10.5px] font-semibold text-[var(--faint)]">{order.eta ? t('etaApprox') : t('noEta')}</small>
      </div>
      <div className="col-span-2 flex items-center gap-1.5 text-[12.5px] text-[var(--muted)]">
        <Icon name="pin" small />
        <span className="truncate">
          {order.address.street} {order.address.number} · {order.address.area}
        </span>
      </div>

      {order.status === 'created' ? (
        <div className="relative z-[1] col-span-2 mt-1 flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-ghost btn-sm" disabled={searching} onClick={() => onAutoAssign(order.id)}>
            <Icon name="bolt" small />
            {searching ? t('searching') : t('autoAssign')}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen(order.id, 'assign')}>
            {t('choose')}
          </button>
          {failed && (
            <p role="status" className="flex w-full items-center gap-1.5 text-xs font-semibold text-[var(--st-delay)]">
              <Icon name="warning" small />
              {t('noDriverAvailable')}
            </p>
          )}
        </div>
      ) : driver && look ? (
        <div className="col-span-2 mt-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)]">
          <span
            className="grid size-[22px] place-items-center rounded-full text-[10px] font-extrabold text-white"
            style={{ background: LOOK_COLORS[look] }}
            aria-hidden="true"
          >
            {initials(driver.name)}
          </span>
          {driver.name} · {tDrivers(`vehicle.${driver.vehicle}`)}
        </div>
      ) : null}
    </article>
  );
}

function OrdersSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-1.5">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex flex-col gap-2 rounded-xl border border-[var(--line)] p-3">
          <div className="skeleton h-3 w-2/5" />
          <div className="skeleton h-3.5 w-3/5" />
          <div className="skeleton h-2.5 w-4/5" />
        </div>
      ))}
    </div>
  );
}

function Empty({ title, body, action }: { title: string; body: string; action?: () => void }) {
  const t = useTranslations('dispatch');
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2.5 p-8 text-center">
      <div className="mb-1 grid size-[92px] place-items-center rounded-[28px] bg-[var(--signal-soft)] text-[var(--signal-text)]">
        <svg className="icon" style={{ width: 40, height: 40, strokeWidth: 1.6 }} viewBox="0 0 24 24" aria-hidden="true">
          <path d="m21 8-9-5-9 5 9 5z" />
          <path d="M3 8v8l9 5 9-5V8M12 13v8" />
        </svg>
      </div>
      <h3 className="text-[17px] font-extrabold">{title}</h3>
      <p className="max-w-[260px] text-[13px] leading-normal text-[var(--muted)]">{body}</p>
      {action && (
        <button type="button" className="btn btn-primary mt-1" onClick={action}>
          <Icon name="plus" />
          {t('newOrder')}
        </button>
      )}
    </div>
  );
}
