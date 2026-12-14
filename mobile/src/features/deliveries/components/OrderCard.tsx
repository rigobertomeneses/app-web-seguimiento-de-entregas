// Card of an order as the mock-ups draw it (faro-app-1): position, state, time, address, recipient and area; the
// active one carries the window, the approximate ETA and its action below.
import type { Order } from '@faro/contracts';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatClock } from '../../../core/i18n';
import { useAppSelector } from '../../../core/store';
import { radius } from '../../../core/theme/tokens';
import { useTheme } from '../../../core/theme/ThemeProvider';
import { AppText } from '../../../core/ui/AppText';
import { Icon } from '../../../core/ui/Icon';
import { addressLine, etaMinutes } from '../logic';
import { StatusPill } from './StatusPill';

interface Props {
  order: Order;
  position?: number;
  active?: boolean;
  /** Time on the right: the window start by default, the finish time in the history. */
  time?: string | null;
  onPress?: () => void;
  children?: ReactNode;
}

export function OrderCard({ order, position, active, time, onPress, children }: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const language = useAppSelector((s) => s.preferences.language);
  const from = formatClock(order.windowStart, language);
  const to = formatClock(order.windowEnd, language);
  const minutes = etaMinutes(order.eta, new Date());
  const shown = time === undefined ? from : time;

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: active ? colors.signal : colors.line },
        active && { borderWidth: 2 },
      ]}
      testID={`order-card-${order.code}`}
    >
      <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityHint={onPress ? t('deliveries.details') : undefined}>
        <View style={styles.head}>
          {position !== undefined && (
            <View style={[styles.index, { borderColor: colors.line }]}>
              <AppText weight="monoBold" size={13}>
                {position}
              </AppText>
            </View>
          )}
          <StatusPill status={order.status} />
          {order.delayed && (
            <AppText weight="bold" size={12.5} color={colors.warning}>
              {t('deliveries.delayed')}
            </AppText>
          )}
          <View style={styles.flex} />
          {shown && (
            <AppText weight="monoBold" size={14.5}>
              {shown}
            </AppText>
          )}
        </View>
        <AppText weight="extrabold" size={19} style={styles.title}>
          {addressLine(order)}
        </AppText>
        <View style={styles.meta}>
          <Icon name="user" color={colors.muted} size={16} />
          <AppText weight="medium" size={14} color={colors.muted} style={styles.flex} numberOfLines={1}>
            {order.recipientName} · {order.address.area}
          </AppText>
        </View>
        {active && (
          <View style={[styles.facts, { borderTopColor: colors.line }]}>
            <Fact icon="clock" label={t('order.window')} value={from && to ? t('deliveries.window', { from, to }) : '—'} />
            {minutes !== null && <Fact icon="navigation" label={t('deliveries.etaLabel')} value={t('deliveries.eta', { minutes })} strong />}
          </View>
        )}
      </Pressable>
      {children}
    </View>
  );
}

function Fact({ icon, label, value, strong }: { icon: 'clock' | 'navigation'; label: string; value: string; strong?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={styles.fact}>
      <Icon name={icon} color={strong ? colors.signalStrong : colors.muted} size={15} />
      <View>
        <AppText weight="medium" size={12} color={colors.faint}>
          {label}
        </AppText>
        <AppText weight="monoBold" size={13.5} color={strong ? colors.signalStrong : colors.text}>
          {value}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: 16, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  index: { width: 28, height: 28, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  title: { marginTop: 10, letterSpacing: -0.2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  facts: { flexDirection: 'row', gap: 18, marginTop: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
