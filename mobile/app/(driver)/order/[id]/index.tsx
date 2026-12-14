// Delivery detail (faro-app-2): map with the destination and the driver, the order with its notes, «Navegar», the
// actions of its state and the timeline. The order shown is the live copy in Redux; the timeline is reloaded from
// GET /orders/{id} whenever that copy changes.
import type { OrderDetail } from '@faro/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { toFailure } from '../../../../src/core/api/errors';
import { displayLocale, formatClock } from '../../../../src/core/i18n';
import { useAppSelector } from '../../../../src/core/store';
import { radius } from '../../../../src/core/theme/tokens';
import { useTheme } from '../../../../src/core/theme/ThemeProvider';
import { AppText } from '../../../../src/core/ui/AppText';
import { Button } from '../../../../src/core/ui/Button';
import { ConnectionBanner } from '../../../../src/core/ui/ConnectionBanner';
import { Icon } from '../../../../src/core/ui/Icon';
import { loadOrderDetail } from '../../../../src/features/deliveries/actions';
import { DeliveryMap } from '../../../../src/features/deliveries/components/DeliveryMap';
import { OrderActions } from '../../../../src/features/deliveries/components/OrderActions';
import { StatusPill } from '../../../../src/features/deliveries/components/StatusPill';
import { Timeline } from '../../../../src/features/deliveries/components/Timeline';
import { addressLine, distanceMetres, etaMinutes, formatDistance, initials, isActive } from '../../../../src/features/deliveries/logic';
import { useOrderErrorKey } from '../../../../src/features/deliveries/useOrderActions';

export default function OrderDetailScreen() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = Number(rawId);
  const { t } = useTranslation();
  const { colors, dark } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const errorKey = useOrderErrorKey();

  const live = useAppSelector((s) => s.driver.orders.find((o) => o.id === id) ?? s.day.orders.find((o) => o.id === id) ?? null);
  const user = useAppSelector((s) => s.session.user);
  const driver = useAppSelector((s) => s.driver.driver);
  const shift = useAppSelector((s) => s.shift);
  const connection = useAppSelector((s) => s.connection);
  const language = useAppSelector((s) => s.preferences.language);
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const order = live ?? detail?.order ?? null;
  const version = live?.updatedAt;

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    loadOrderDetail(id)
      .then((d) => !cancelled && setDetail(d))
      .catch((err: unknown) => !cancelled && setLoadError(errorKey(toFailure(err).code)));
    return () => {
      cancelled = true;
    };
  }, [id, version, errorKey]);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/deliveries'));

  if (!order) {
    return (
      <View style={[styles.fill, styles.centered, { backgroundColor: colors.bg }]}>
        {loadError ? (
          <View style={styles.loadError}>
            <AppText weight="bold" size={16} style={styles.center}>
              {t('order.loadError')}
            </AppText>
            <AppText size={14} color={colors.muted} style={styles.center}>
              {t(loadError)}
            </AppText>
            <Button variant="ghost" icon="chevronLeft" label={t('order.back')} onPress={goBack} />
          </View>
        ) : (
          <ActivityIndicator color={colors.signal} />
        )}
      </View>
    );
  }

  const me = shift.lastPosition ?? (driver?.position ? { lat: driver.position.lat, lng: driver.position.lng } : null);
  const open = isActive(order);
  const sending = shift.tracking && connection.socket === 'online' && connection.synced;
  const minutes = etaMinutes(order.eta, new Date());
  const distance = me && open ? formatDistance(distanceMetres(me, order.address), displayLocale(language)) : null;
  const mapHeight = Math.round(height * 0.42);
  const finishedAt = formatClock(order.updatedAt, language) ?? '';

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View style={{ height: mapHeight + insets.top }}>
        <DeliveryMap
          destination={order.address}
          me={open ? me : null}
          meLabel={initials(user?.name ?? '')}
          showLeg={order.status === 'picked_up' || order.status === 'in_transit'}
          topInset={insets.top + 60}
          bottomInset={20}
        />
        <View style={[styles.topBar, { paddingTop: insets.top + 10 }]} pointerEvents="box-none">
          <ConnectionBanner style={styles.banner} />
          <View style={styles.topRow} pointerEvents="box-none">
            <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel={t('order.back')} style={[styles.round, { backgroundColor: colors.surface }]} testID="back">
              <Icon name="chevronLeft" color={colors.text} size={22} />
            </Pressable>
            {open && (
              <View style={[styles.sendPill, { backgroundColor: colors.surface }]}>
                <View style={[styles.sendTag, { backgroundColor: sending ? colors.signalSoft : colors.surface2 }]}>
                  <View style={[styles.dot, { backgroundColor: sending ? colors.signal : colors.offline }]} />
                  <AppText weight="bold" size={13.5} color={sending ? colors.signalStrong : colors.muted}>
                    {sending ? t('order.sending') : t('order.notSending')}
                  </AppText>
                </View>
                {shift.lastQueuedSeq ? (
                  <AppText weight="mono" size={13} color={colors.muted}>
                    {t('order.seq', { seq: shift.lastQueuedSeq })}
                  </AppText>
                ) : null}
              </View>
            )}
          </View>
        </View>
      </View>

      <ScrollView style={[styles.sheet, { backgroundColor: colors.surface }]} contentContainerStyle={[styles.sheetBody, { paddingBottom: insets.bottom + 24 }]}>
        <View style={[styles.grip, { backgroundColor: colors.line }]} />
        <View style={styles.headRow}>
          <AppText weight="mono" size={14} color={colors.muted}>
            {order.code}
          </AppText>
          <StatusPill status={order.status} />
          <View style={styles.flex} />
          {(distance || minutes !== null) && (
            <AppText weight="monoBold" size={15} testID="eta">
              {[distance, minutes !== null ? t('deliveries.eta', { minutes }) : null].filter(Boolean).join(' · ')}
            </AppText>
          )}
        </View>
        <AppText weight="extrabold" size={24} style={styles.title}>
          {addressLine(order)}
        </AppText>
        <AppText weight="medium" size={14.5} color={colors.muted}>
          {order.recipientName} · {order.address.area}
        </AppText>

        <View style={[styles.infoBox, { backgroundColor: colors.surface2, borderColor: colors.line }]}>
          <Info icon="note" label={t('order.notes')} value={order.address.notes || t('order.noNotes')} />
          <Info
            icon="clock"
            label={t('order.window')}
            value={t('deliveries.window', { from: formatClock(order.windowStart, language) ?? '', to: formatClock(order.windowEnd, language) ?? '' })}
          />
          {open && !me && <Info icon="pin" label={t('order.myPosition')} value={t('order.noPosition')} />}
        </View>

        {open ? (
          <OrderActions order={order} full />
        ) : (
          <View
            style={[styles.final, { backgroundColor: order.status === 'delivered' ? colors.signalSoft : order.status === 'failed' ? colors.dangerSoft : colors.surface2 }]}
            testID="order-final"
          >
            <Icon
              name={order.status === 'delivered' ? 'check' : order.status === 'failed' ? 'alert' : 'x'}
              color={order.status === 'delivered' ? colors.signalStrong : order.status === 'failed' ? colors.danger : colors.muted}
              size={20}
            />
            <AppText weight="bold" size={15} style={styles.flex} color={order.status === 'delivered' ? colors.signalStrong : order.status === 'failed' ? colors.danger : colors.text}>
              {order.status === 'delivered'
                ? t('order.finishedDelivered', { time: finishedAt })
                : order.status === 'failed'
                  ? t('order.finishedFailed', { time: finishedAt })
                  : t('order.finishedCancelled')}
            </AppText>
          </View>
        )}

        <AppText weight="extrabold" size={12} color={colors.faint} style={styles.section}>
          {t('order.timeline').toUpperCase()}
        </AppText>
        {detail ? <Timeline events={detail.timeline} /> : loadError ? <AppText color={colors.danger}>{t(loadError)}</AppText> : <ActivityIndicator color={colors.signal} />}
      </ScrollView>
    </View>
  );
}

function Info({ icon, label, value }: { icon: 'note' | 'clock' | 'pin'; label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.info}>
      <Icon name={icon} color={colors.muted} size={18} />
      <View style={styles.flex}>
        <AppText weight="medium" size={12.5} color={colors.faint}>
          {label}
        </AppText>
        <AppText weight="semibold" size={14.5}>
          {value}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  centered: { alignItems: 'center', justifyContent: 'center' },
  loadError: { gap: 10, padding: 24, alignSelf: 'stretch' },
  topBar: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 14, gap: 10 },
  banner: { marginHorizontal: -14, marginTop: -10 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  round: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', elevation: 3 },
  sendPill: { flex: 1, height: 46, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, paddingRight: 14, elevation: 3 },
  sendTag: { flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  sheet: { flex: 1, marginTop: -22, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  sheetBody: { paddingHorizontal: 18, gap: 10 },
  grip: { width: 44, height: 5, borderRadius: 3, alignSelf: 'center', marginTop: 10, marginBottom: 6 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { letterSpacing: -0.3, marginTop: 4 },
  infoBox: { borderWidth: 1, borderRadius: radius.md, padding: 12, gap: 12, marginVertical: 4 },
  info: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  final: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.md, padding: 14 },
  section: { letterSpacing: 0.8, marginTop: 12 },
});
