// Minimal driver home of T8: shift on/off, connection state and the outbox. The deliveries list, order states,
// delivery code and map come with T11 and replace the body of this screen.
import { activeOrderStatuses } from '@faro/contracts';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatTime } from '../../src/core/i18n';
import { LocationRationale } from '../../src/core/permissions/LocationRationale';
import { useLocationPermission } from '../../src/core/permissions/LocationPermissionContext';
import { applyPreferences, endShift, signOut, startShift } from '../../src/core/runtime';
import { actions, useAppDispatch, useAppSelector } from '../../src/core/store';
import type { Language, ThemePreference } from '../../src/core/storage/preferences';
import { radius } from '../../src/core/theme/tokens';
import { useTheme } from '../../src/core/theme/ThemeProvider';
import { AppText } from '../../src/core/ui/AppText';
import { Button } from '../../src/core/ui/Button';
import { ConnectionBanner } from '../../src/core/ui/ConnectionBanner';
import { Icon } from '../../src/core/ui/Icon';
import { StreetHeader } from '../../src/core/ui/StreetHeader';

const SHIFT_ERRORS: readonly string[] = ['invalid_transition', 'location_denied', 'network_error', 'timeout', 'service_unavailable', 'driver_off_shift', 'forbidden'];

export default function DriverHome() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const dispatch = useAppDispatch();
  const permission = useLocationPermission();
  const [askPermission, setAskPermission] = useState(false);

  const user = useAppSelector((s) => s.session.user);
  const { driver, orders } = useAppSelector((s) => s.driver);
  const connection = useAppSelector((s) => s.connection);
  const shift = useAppSelector((s) => s.shift);
  const prefs = useAppSelector((s) => s.preferences);

  const onShift = !!driver?.onShift;
  const activeOrders = orders.filter((o) => activeOrderStatuses.includes(o.status)).length;
  const firstName = (user?.name ?? '').split(' ')[0];
  const socketLabel = connection.socket === 'online' && !connection.synced ? 'connecting' : connection.socket;
  const dotColor = socketLabel === 'online' ? colors.signal : socketLabel === 'connecting' ? colors.warning : colors.offline;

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
  const setPrefs = (next: Partial<{ language: Language; theme: ThemePreference }>) => void applyPreferences({ ...prefs, ...next });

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
          <Pressable accessibilityRole="button" accessibilityLabel={t('home.signOut')} onPress={() => void signOut()} style={styles.iconBox} testID="sign-out">
            <Icon name="logout" color="#FFFFFF" size={20} />
          </Pressable>
        </View>
        <AppText weight="extrabold" size={28} color="#FFFFFF" style={styles.hello}>
          {t('home.hello', { name: firstName })}
        </AppText>
        <AppText weight="medium" size={14.5} color={colors.headerMuted}>
          {onShift ? t('home.subtitleOn') : t('home.subtitleOff')}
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

      <ScrollView contentContainerStyle={styles.body}>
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

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <View style={styles.cardHead}>
            <AppText weight="bold" size={16} style={styles.flex}>
              {t('connection.title')}
            </AppText>
            <View style={[styles.pill, { backgroundColor: socketLabel === 'online' ? colors.signalSoft : colors.surface2 }]} testID="connection-status">
              <View style={[styles.dot, { backgroundColor: dotColor }]} />
              <AppText weight="bold" size={13} color={socketLabel === 'online' ? colors.signalStrong : colors.muted}>
                {t(`connection.${socketLabel}`)}
              </AppText>
            </View>
          </View>
          <Row label={t('connection.queueLabel')} value={String(shift.queued)} />
          <Row label={t('connection.lastSeq')} value={shift.lastQueuedSeq ? `#${shift.lastQueuedSeq}` : t('connection.none')} />
          <Row label={t('connection.lastAck')} value={shift.lastAckSeq ? `#${shift.lastAckSeq}` : t('connection.none')} />
          <Row label={t('connection.lastSync')} value={formatTime(connection.lastSyncAt, prefs.language) ?? t('connection.none')} />
          {shift.droppedByCap > 0 && (
            <AppText size={13} color={colors.warning} style={styles.mt8}>
              {t('connection.droppedByCap', { count: shift.droppedByCap })}
            </AppText>
          )}
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <AppText weight="bold" size={16}>
            {activeOrders ? t('home.activeOrders', { count: activeOrders }) : t('home.noOrders')}
          </AppText>
          <AppText size={14} color={colors.muted} style={styles.mt4}>
            {t('home.nextTask')}
          </AppText>
        </View>

        <Button
          testID="shift-button"
          label={onShift ? t('home.endShift') : t('home.startShift')}
          variant={onShift ? 'danger' : 'primary'}
          icon={onShift ? 'power' : 'navigation'}
          loading={!!shift.pending}
          onPress={onToggleShift}
        />

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <AppText weight="bold" size={16}>
            {t('preferences.title')}
          </AppText>
          <Choice
            label={t('preferences.language')}
            options={[['es', t('languageNames.es')], ['en', t('languageNames.en')]]}
            value={prefs.language}
            onChange={(language) => setPrefs({ language: language as Language })}
          />
          <Choice
            label={t('preferences.theme')}
            options={[['system', t('preferences.themeSystem')], ['light', t('preferences.themeLight')], ['dark', t('preferences.themeDark')]]}
            value={prefs.theme}
            onChange={(theme) => setPrefs({ theme: theme as ThemePreference })}
          />
        </View>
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

function Row({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.row, { borderTopColor: colors.line }]}>
      <AppText weight="medium" size={14} color={colors.muted} style={styles.flex}>
        {label}
      </AppText>
      <AppText weight="monoBold" size={14}>
        {value}
      </AppText>
    </View>
  );
}

function Choice({ label, options, value, onChange }: { label: string; options: Array<[string, string]>; value: string; onChange: (v: string) => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.choice}>
      <AppText weight="medium" size={14} color={colors.muted}>
        {label}
      </AppText>
      <View style={styles.chips}>
        {options.map(([key, text]) => {
          const on = key === value;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(key)}
              style={[styles.chip, { backgroundColor: on ? colors.text : colors.surface, borderColor: on ? colors.text : colors.line }]}
            >
              <AppText weight="bold" size={13.5} color={on ? colors.bg : colors.text}>
                {text}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  mt4: { marginTop: 4 },
  mt8: { marginTop: 8 },
  banner: { marginHorizontal: -20, marginTop: -12, marginBottom: 14 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: { width: 42, height: 42, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  hello: { marginTop: 22, letterSpacing: -0.4 },
  shiftCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16, backgroundColor: 'rgba(255,255,255,0.10)', borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 14 },
  switch: { width: 48, height: 28, borderRadius: 999, justifyContent: 'center', paddingHorizontal: 3 },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF' },
  knobOn: { alignSelf: 'flex-end' },
  knobOff: { alignSelf: 'flex-start' },
  body: { padding: 16, gap: 14, paddingBottom: 32 },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: 16 },
  errorCard: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  cardHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  choice: { marginTop: 12, gap: 8 },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
});
