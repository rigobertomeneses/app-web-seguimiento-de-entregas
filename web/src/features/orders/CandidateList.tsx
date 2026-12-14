'use client';
// Drivers for an order, eligible first and then nearest, as radio options: straight-line distance, and the reason when one cannot be
// chosen (sketch panel-3). Used by the new order form (local candidates) and the detail (GET /orders/{id}/candidates).
import type { Candidate, Order } from '@faro/contracts';
import { useLocale, useTranslations } from 'next-intl';
import { Icon, type IconName } from '@/components/Icon';
import { initials, LOOK_COLORS } from '../live/selectors';
import { eligibleFirst, formatDistance } from './candidates';
import { Avatar } from './parts';

const VEHICLE_ICON: Record<Candidate['driver']['vehicle'], IconName> = { moto: 'moto', bike: 'bike', car: 'car' };

interface Props {
  name: string;
  candidates: Candidate[];
  selectedId: number | null;
  onSelect: (driverId: number) => void;
  orders?: Record<number, Order>;
  describedBy?: string;
}

export function CandidateList({ name, candidates, selectedId, onSelect, orders, describedBy }: Props) {
  const t = useTranslations('candidates');
  const locale = useLocale();
  if (candidates.length === 0) return <p className="text-[13px] text-[var(--muted)]">{t('none')}</p>;
  return (
    <div role="radiogroup" aria-label={t('title')} aria-describedby={describedBy} className="flex flex-col gap-2">
      {eligibleFirst(candidates).map((c) => {
        const d = c.driver;
        const checked = selectedId === d.id;
        const busyCode = c.reason === 'busy' && d.activeOrderId ? orders?.[d.activeOrderId]?.code : undefined;
        const state = c.reason === null ? t('free') : busyCode ? t('busyWith', { code: busyCode }) : t(`reason.${c.reason}`);
        const color = c.eligible ? LOOK_COLORS.free : c.reason === 'busy' ? LOOK_COLORS.picked_up : LOOK_COLORS.offline;
        const dot = c.eligible ? 'var(--signal)' : c.reason === 'offline' ? 'var(--st-failed)' : 'var(--st-offline)';
        return (
          <label
            key={d.id}
            className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${
              checked
                ? 'border-[var(--signal)] shadow-[0_0_0_3px_rgb(15_164_108/15%)]'
                : 'border-[var(--line)]'
            } ${c.eligible ? 'cursor-pointer hover:bg-[var(--surface-2)]' : 'cursor-not-allowed opacity-70'}`}
          >
            <input
              type="radio"
              name={name}
              value={d.id}
              checked={checked}
              disabled={!c.eligible}
              onChange={() => onSelect(d.id)}
              className="size-[18px] flex-none accent-[var(--signal)]"
            />
            <Avatar text={initials(d.name)} color={color} dot={dot} />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[14px] font-bold">{d.name}</span>
              <span
                className={`flex items-center gap-1.5 text-[12px] font-semibold ${
                  c.reason === 'offline' ? 'text-[var(--st-failed)]' : 'text-[var(--muted)]'
                }`}
              >
                <Icon name={c.reason === 'offline' ? 'signalOff' : VEHICLE_ICON[d.vehicle]} small />
                <span className="truncate">{state}</span>
              </span>
            </span>
            <span className="mono text-right text-[12.5px] font-bold whitespace-nowrap">
              {c.eligible ? (
                c.distanceM !== null ? (
                  <>
                    {formatDistance(c.distanceM, locale)}
                    <small className="block font-sans text-[10.5px] font-semibold text-[var(--faint)]">{t('straightLine')}</small>
                  </>
                ) : (
                  '—'
                )
              ) : (
                <span className="text-[11.5px] font-semibold text-[var(--faint)]">{t('notEligible')}</span>
              )}
            </span>
          </label>
        );
      })}
    </div>
  );
}
