// Deliveries of the day (faro-app-1): shift, the active order on top with its main action, and the assigned ones
// that follow. Orders arrive live (order:assigned / order:unassigned / order:updated) and are replaced by state:sync
// on every reconnection; the day list (GET /orders?date=) gives the counts and the finished ones.
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatLongDate } from '../../../src/core/i18n';
import { LocationRationale } from '../../../src/core/permissions/LocationRationale';
import { useLocationPermission } from '../../../src/core/permissions/LocationPermissionContext';
import { endShift, startShift } from '../../../src/core/runtime';
import { actions, useAppDispatch, useAppSelector } from '../../../src/core/store';
import { radius } from '../../../src/core/theme/tokens';
import { useTheme } from '../../../src/core/theme/ThemeProvider';
import { AppText } from '../../../src/core/ui/AppText';
import { Button } from '../../../src/core/ui/Button';
import { ConnectionBanner } from '../../../src/core/ui/ConnectionBanner';
import { Icon } from '../../../src/core/ui/Icon';
import { StreetHeader } from '../../../src/core/ui/StreetHeader';
import { loadDay } from '../../../src/features/deliveries/actions';
import { OrderActions } from '../../../src/features/deliveries/components/OrderActions';
import { OrderCard } from '../../../src/features/deliveries/components/OrderCard';
import { useDayOrders } from '../../../src/features/deliveries/useDayOrders';

const SHIFT_ERRORS: readonly string[] = ['invalid_transition', 'location_denied', 'network_error', 'timeout', 'service_unavailable', 'driver_off_shift', 'forbidden'];

export default function DeliveriesScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const dispatch = useAppDispatch();
  const router = useRouter();
  const permission = useLocationPermission();
  const [askPermission, setAskPermission] = useState(false);

  const user = useAppSelector((s) => s.session.user);
  const driver = useAppSelector((s) => s.driver.driver);
  const shift = useAppSelector((s) => s.shift);
  const language = useAppSelector((s) => s.preferences.language);
  const { active, next, counts, day } = useDayOrders();

  useFocusEffect(
    useCallback(() => {
      void loadDay();
    }, []),
  );

  const onShift = !!driver?.onShift;
  const firstName = (user?.name ?? '').split(' ')[0];

  const onToggleShift = () => {
    if (shift.pending) return;
    if (onShift) {
      void endShift();
      return;
    }
    if (permission.status === 'granted') void startShift();
    else setAskPermission(true);
  };

  const errorCode = shift.error ? (SHIFT_ERRORS.includes(shift.error.code) ? shift.error.code : 'default') : null;
  const open = (id: number) => router.push({ pathname: '/order/[id]', params: { id: String(id) } });

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      <StreetHeader>
        <ConnectionBanner style={styles.banner} />
        <View style={styles.topRow}>
          <View style={styles.iconBox}>
            <Icon name="list" color="#FFFFFF" size={20} />
          </View>
          <AppText weight="extrabold" size={20} color="#FFFFFF" style={styles.flex}>
            {t('menu.deliveries')}
          </AppText>
        </View>
        <AppText weight="extrabold" size={28} color="#FFFFFF" style={styles.hello}>
          {t('home.hello', { name: firstName })}
        </AppText>
        <AppText weight="medium" size={14.5} color={colors.headerMuted} testID="day-summary">
          {counts.total ? `${t('deliveries.total', { count: counts.total })} · ${t('deliveries.finished', { count: counts.finished })}` : onShift ? t('deliveries.summaryEmpty') : t('home.subtitleOff')}
        </AppText>
        <Pressable
          testID="shift-toggle"
          accessibilityRole="switch"
          accessibilityState={{ checked: onShift, busy: !!shift.pending }}
          onPress={onToggleShift}
          style={styles.shiftCard}
        >
          <Icon name="navigation" color={onShift ? '#5FD8A5' : '#B6C9C2'} size={20} />
          <AppText weight="bold" size={15} color="#FFFFFF" style={styles.flex}>
            {shift.pending === 'start' ? t('home.starting') : shift.pending === 'end' ? t('home.ending') : onShift ? t('home.onShift') : t('home.offShift')}
          </AppText>
          <View style={[styles.switch, { backgroundColor: onShift ? colors.signal : 'rgba(255,255,255,0.22)' }]}>
            <View style={[styles.knob, onShift ? styles.knobOn : styles.knobOff]} />
          </View>
        </Pressable>
      </StreetHeader>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={day.status === 'loading' && !!day.date} onRefresh={() => void loadDay()} colors={[colors.signal]} />}
      >
        {errorCode && (
          <View style={[styles.card, styles.errorCard, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]} testID="shift-error">
            <Icon name="alert" color={colors.danger} size={20} />
            <View style={styles.flex}>
              <AppText weight="bold" size={14.5} color={colors.danger}>
                {t(`errors.${errorCode}`)}
              </AppText>
              {errorCode === 'location_denied' && (
                <>
                  <AppText size={13.5} color={colors.text} style={styles.mt4}>
                    {t('permission.deniedBody')}
                  </AppText>
                  <Pressable onPress={() => void permission.openSettings()} accessibilityRole="button" style={styles.mt8}>
                    <AppText weight="bold" size={14} color={colors.signalStrong}>
                      {t('permission.openSettings')}
                    </AppText>
                  </Pressable>
                </>
              )}
            </View>
            <Pressable onPress={() => dispatch(actions.shift.errorSeen())} hitSlop={10} accessibilityRole="button">
              <Icon name="x" color={colors.muted} size={18} />
            </Pressable>
          </View>
        )}

        <View style={[styles.dateRow, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Icon name="calendar" color={colors.text} size={19} />
          <AppText weight="bold" size={15}>
            {t('deliveries.today')}
          </AppText>
          <AppText weight="medium" size={14} color={colors.muted} style={styles.flex}>
            {formatLongDate(new Date(), language)}
          </AppText>
        </View>

        {day.status === 'error' && (
          <View style={[styles.card, styles.errorCard, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <Icon name="alert" color={colors.warning} size={20} />
            <AppText size={14} style={styles.flex}>
              {t('deliveries.loadError')}
            </AppText>
            <Pressable onPress={() => void loadDay()} accessibilityRole="button" hitSlop={8}>
              <AppText weight="bold" size={14} color={colors.signalStrong}>
                {t('deliveries.retry')}
              </AppText>
            </Pressable>
          </View>
        )}

        {active ? (
          <>
            <SectionTitle text={t('deliveries.activeTitle')} />
            <OrderCard order={active} position={1} active onPress={() => open(active.id)}>
              <OrderActions order={active} />
            </OrderCard>
            {/* The API allows one active order per driver, so this stays hidden today; it shows if that ever changes. */}
            {next.length > 0 && (
              <>
                <SectionTitle text={t('deliveries.nextTitle')} />
                {next.map((o, i) => <OrderCard key={o.id} order={o} position={i + 2} onPress={() => open(o.id)} />)}
              </>
            )}
          </>
        ) : (
          <View style={styles.empty} testID="deliveries-empty">
            <View style={[styles.emptyIcon, { backgroundColor: colors.signalSoft }]}>
              <Icon name="calendar" color={colors.signalStrong} size={34} />
            </View>
            <AppText weight="extrabold" size={19} style={styles.center}>
              {t('deliveries.emptyTitle')}
            </AppText>
            <AppText size={14.5} color={colors.muted} style={styles.center}>
              {onShift ? t('deliveries.emptyOn') : t('deliveries.emptyOff')}
            </AppText>
            {!onShift && (
              <View style={styles.emptyButton}>
                <Button testID="shift-button" label={t('home.startShift')} icon="navigation" loading={shift.pending === 'start'} onPress={onToggleShift} />
              </View>
            )}
          </View>
        )}
      </ScrollView>

      <LocationRationale
        visible={askPermission}
        onClose={() => setAskPermission(false)}
        onDenied={() => {
          setAskPermission(false);
          dispatch(actions.shift.failed({ code: 'location_denied' }));
        }}
        onGranted={() => {
          setAskPermission(false);
          void startShift();
        }}
      />
    </View>
  );
}

function SectionTitle({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <AppText weight="extrabold" size={12} color={colors.faint} style={styles.section}>
      {text.toUpperCase()}
    </AppText>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  mt4: { marginTop: 4 },
  mt8: { marginTop: 8 },
  center: { textAlign: 'center' },
  banner: { marginHorizontal: -20, marginTop: -12, marginBottom: 14 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: { width: 42, height: 42, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  hello: { marginTop: 22, letterSpacing: -0.4 },
  shiftCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16, backgroundColor: 'rgba(255,255,255,0.10)', borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 14 },
  switch: { width: 48, height: 28, borderRadius: 999, justifyContent: 'center', paddingHorizontal: 3 },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF' },
  knobOn: { alignSelf: 'flex-end' },
  knobOff: { alignSelf: 'flex-start' },
  body: { padding: 16, gap: 12, paddingBottom: 32 },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: 16 },
  errorCard: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 13 },
  section: { letterSpacing: 0.8, marginTop: 6 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 28, paddingHorizontal: 20 },
  emptyIcon: { width: 84, height: 84, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  emptyButton: { marginTop: 8, alignSelf: 'stretch' },
});
