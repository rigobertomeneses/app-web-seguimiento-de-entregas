'use client';
// Floating list of drivers (sketch faro-panel-2, right): state with color + icon + text, and time since last seen.
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { Icon, type IconName } from '@/components/Icon';
import { useNow } from '@/lib/useNow';
import { driverLook, initials, LOOK_COLORS, secondsSince, sortedDrivers, type Indicators } from '../live/selectors';
import type { LiveDriver, LiveState } from '../live/state';

const VEHICLE_ICON: Record<LiveDriver['vehicle'], IconName> = { moto: 'moto', bike: 'bike', car: 'car' };

interface Props {
  live: LiveState;
  counts: Indicators;
  query: string;
  onSelectDriver: (driver: LiveDriver) => void;
}

export function DriversPanel({ live, counts, query, onSelectDriver }: Props) {
  const t = useTranslations('drivers');
  const now = useNow();
  const list = useMemo(() => sortedDrivers(live, query), [live, query]);

  return (
    <section aria-labelledby="drivers-title" className="float flex max-h-full flex-col overflow-hidden">
      <header className="flex items-center gap-2 px-4 pt-4 pb-2.5">
        <h2 id="drivers-title" className="text-base font-extrabold tracking-tight">
          {t('title')}
        </h2>
        {live.loaded && (
          <>
            <span className="mono rounded-md border border-[var(--line)] bg-[var(--surface-2)] px-1.5 text-xs font-bold text-[var(--muted)]">
              {counts.drivers}
            </span>
            <span className="ml-auto text-xs font-semibold text-[var(--muted)]">{t('free', { n: counts.freeDrivers })}</span>
          </>
        )}
      </header>

      <ul className="scroll-thin overflow-y-auto">
        {!live.loaded ? (
          [0, 1, 2, 3, 4].map((i) => (
            <li key={i} aria-hidden="true" className="flex items-center gap-2.5 border-t border-[var(--line)] px-3.5 py-2.5">
              <div className="skeleton size-8 rounded-full" />
              <div className="flex flex-1 flex-col gap-1.5">
                <div className="skeleton h-[11px] w-[70%]" />
                <div className="skeleton h-[9px] w-[45%]" />
              </div>
            </li>
          ))
        ) : list.length === 0 ? (
          <li className="border-t border-[var(--line)] px-4 py-5 text-[13px] text-[var(--muted)]">{t('empty')}</li>
        ) : (
          list.map((d) => {
            const look = driverLook(d, live.orders);
            const order = d.activeOrderId ? live.orders[d.activeOrderId] : undefined;
            const ago = secondsSince(d.lastSeenAt, now);
            const noSignal = look === 'offline';
            const dot = noSignal ? 'var(--st-failed)' : look === 'free' ? 'var(--signal)' : LOOK_COLORS[look];
            return (
              <li key={d.id} className="border-t border-[var(--line)]">
                <button
                  type="button"
                  onClick={() => onSelectDriver(d)}
                  className={`focus-ring flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-[9px] text-left hover:bg-[var(--surface-2)] ${
                    noSignal || look === 'off_shift' ? 'opacity-75' : ''
                  }`}
                >
                  <span
                    className="relative grid size-8 flex-none place-items-center rounded-full text-xs font-extrabold text-white"
                    style={{ background: noSignal || look === 'off_shift' ? LOOK_COLORS.offline : LOOK_COLORS[look] }}
                    aria-hidden="true"
                  >
                    {initials(d.name)}
                    <span
                      className="absolute -right-0.5 -bottom-0.5 size-[11px] rounded-full border-2 border-[var(--surface)]"
                      style={{ background: dot }}
                    />
                  </span>
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-[13.5px] font-bold">{d.name}</span>
                    <span
                      className={`flex items-center gap-1.5 text-[11.5px] font-semibold ${noSignal ? 'text-[var(--st-failed)]' : 'text-[var(--muted)]'}`}
                    >
                      <Icon name={noSignal ? 'signalOff' : VEHICLE_ICON[d.vehicle]} small />
                      <span className="truncate">
                        {t(`look.${look}`)}
                        {order && !noSignal ? ` · ${order.code}` : ''}
                      </span>
                    </span>
                  </span>
                  <span className="mono text-right text-[11px] font-semibold whitespace-nowrap text-[var(--faint)]">
                    {ago === null ? t('never') : ago < 120 ? t('agoSeconds', { s: ago }) : t('agoMinutes', { m: Math.floor(ago / 60) })}
                  </span>
                </button>
              </li>
            );
          })
        )}
      </ul>
    </section>
  );
}
