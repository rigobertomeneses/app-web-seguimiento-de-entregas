'use client';
// Order state pill: color + icon + text, never color alone.
import type { OrderStatus } from '@faro/contracts';
import { useTranslations } from 'next-intl';
import { Icon, type IconName } from './Icon';

const ICONS: Record<OrderStatus, IconName> = {
  created: 'clock',
  assigned: 'users',
  picked_up: 'bag',
  in_transit: 'arrowRight',
  delivered: 'check',
  cancelled: 'x',
  failed: 'x',
};

export function StatusPill({ status }: { status: OrderStatus }) {
  const t = useTranslations('status');
  return (
    <span className={`pill pill-${status}`}>
      <Icon name={ICONS[status]} />
      {t(status)}
    </span>
  );
}

export function DelayedPill() {
  const t = useTranslations('orders');
  return (
    <span className="pill pill-delayed">
      <Icon name="warning" />
      {t('delayed')}
    </span>
  );
}
