// What the screens need to act on an order: whether a state change is allowed now (D-20), the call in flight, and
// the message of the last result.
import type { Order } from '@faro/contracts';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform } from 'react-native';
import { toFailure } from '../../core/api/errors';
import { useAppSelector } from '../../core/store';
import { advanceOrder } from './actions';
import { stateChangeBlock, type PrimaryAction } from './logic';

/** Result of the last call, kept as an i18n key so it follows a language change. */
export type Notice = { tone: 'ok' | 'error'; key: string; params?: Record<string, unknown> } | null;

/** How long a success notice stays before it hides itself. */
export const OK_NOTICE_MS = 6_000;

/** i18n key for a failed order call: the order-specific message when there is one, the general one otherwise. */
export function useOrderErrorKey(): (code: string) => string {
  const { i18n } = useTranslation();
  return useCallback(
    (code: string) => (i18n.exists(`orderErrors.${code}`) ? `orderErrors.${code}` : i18n.exists(`errors.${code}`) ? `errors.${code}` : 'errors.default'),
    [i18n],
  );
}

/** Null when a state change can be tried; otherwise the reason shown under the disabled button. */
export function useChangeBlock(): { block: ReturnType<typeof stateChangeBlock>; reason: string | null } {
  const { t } = useTranslation();
  const connection = useAppSelector((s) => s.connection);
  const block = stateChangeBlock(connection);
  return { block, reason: block === 'offline' ? t('actions.blockedOffline') : block === 'syncing' ? t('actions.blockedSyncing') : null };
}

/** Retirar and Salir a entregar: one tap, the answer replaces the order. */
export function useAdvance(): { busy: boolean; notice: Notice; setNotice: (n: Notice) => void; run: (order: Order, action: Exclude<PrimaryAction, 'deliver'>) => Promise<void> } {
  const errorKey = useOrderErrorKey();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const run = useCallback(
    async (order: Order, action: Exclude<PrimaryAction, 'deliver'>) => {
      setBusy(true);
      setNotice(null);
      try {
        const next = await advanceOrder(order.id, action);
        setNotice({ tone: 'ok', key: `actions.done.${next.status === 'picked_up' ? 'picked_up' : 'in_transit'}` });
      } catch (err) {
        setNotice({ tone: 'error', key: errorKey(toFailure(err).code) });
      } finally {
        setBusy(false);
      }
    },
    [errorKey],
  );
  useEffect(() => {
    if (notice?.tone !== 'ok') return;
    const timer = setTimeout(() => setNotice(null), OK_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  return { busy, notice, setNotice, run };
}

/**
 * Opens the phone's navigation to the destination: Google Maps turn-by-turn on Android, Apple Maps on iOS, and the
 * web directions as the last resort.
 */
export async function openNavigation(order: Pick<Order, 'address'>): Promise<boolean> {
  const { lat, lng, street, number } = order.address;
  const label = encodeURIComponent(`${street} ${number}`);
  const candidates = Platform.OS === 'android'
    ? [`google.navigation:q=${lat},${lng}`, `geo:${lat},${lng}?q=${lat},${lng}(${label})`]
    : [`maps://?daddr=${lat},${lng}&q=${label}`];
  candidates.push(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`);
  for (const url of candidates) {
    try {
      await Linking.openURL(url);
      return true;
    } catch {
      // try the next one
    }
  }
  return false;
}
