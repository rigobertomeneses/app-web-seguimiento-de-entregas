// The driver's orders as the screens see them. Open orders come from `driver.orders`, which state:sync replaces on
// every reconnection and the socket events keep current; before the first sync, the day list stands in. Counts and
// history merge the day list with the live copies (newest wins).
import { useMemo } from 'react';
import { useAppSelector } from '../../core/store';
import { dayCounts, historyItems, mergeOrders, splitDeliveries } from './logic';

export function useDayOrders() {
  const live = useAppSelector((s) => s.driver.orders);
  const day = useAppSelector((s) => s.day);
  const everSynced = useAppSelector((s) => s.connection.lastSyncAt !== null);

  return useMemo(() => {
    const merged = mergeOrders(day.orders, live);
    const { active, next } = splitDeliveries(everSynced ? live : merged);
    return { active, next, counts: dayCounts(merged), history: historyItems(merged), day };
  }, [live, day, everSynced]);
}
