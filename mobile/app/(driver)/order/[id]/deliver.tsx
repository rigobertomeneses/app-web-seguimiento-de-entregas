// «Confirmar entrega» (faro-app-2): the driver types the 4-digit code the recipient reads on the tracking page.
// A wrong code shows the attempts left; after the third the code is locked and only «No pude entregar» remains
// (flows §4). Without a connection the confirmation is disabled and says why (D-20).
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { toFailure } from '../../../../src/core/api/errors';
import { formatClock } from '../../../../src/core/i18n';
import { useAppSelector } from '../../../../src/core/store';
import { radius } from '../../../../src/core/theme/tokens';
import { useTheme } from '../../../../src/core/theme/ThemeProvider';
import { AppText } from '../../../../src/core/ui/AppText';
import { Button } from '../../../../src/core/ui/Button';
import { ConnectionBanner } from '../../../../src/core/ui/ConnectionBanner';
import { Icon } from '../../../../src/core/ui/Icon';
import { deliverOrder } from '../../../../src/features/deliveries/actions';
import { FailSheet } from '../../../../src/features/deliveries/components/FailSheet';
import { CODE_LENGTH, deliverOutcome, isCompleteCode, pressKey, type DeliverOutcome, type KeypadKey } from '../../../../src/features/deliveries/delivery';
import { useChangeBlock, useOrderErrorKey } from '../../../../src/features/deliveries/useOrderActions';

const KEYS: Array<KeypadKey | null> = ['1', '2', '3', '4', '5', '6', '7', '8', '9', null, '0', 'back'];

export default function DeliverScreen() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = Number(rawId);
  const { t } = useTranslation();
  const { colors, dark } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const errorKey = useOrderErrorKey();
  const { reason: blockReason } = useChangeBlock();
  const order = useAppSelector((s) => s.driver.orders.find((o) => o.id === id) ?? s.day.orders.find((o) => o.id === id) ?? null);
  const language = useAppSelector((s) => s.preferences.language);

  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<DeliverOutcome | null>(null);
  const [failing, setFailing] = useState(false);

  const delivered = order?.status === 'delivered';
  const locked = outcome?.kind === 'locked';
  const wrong = outcome?.kind === 'wrong_code';

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/deliveries'));

  const press = (key: KeypadKey) => {
    if (busy || locked) return;
    setCode((c) => pressKey(wrong && key !== 'back' && c.length === CODE_LENGTH ? '' : c, key));
    setOutcome(null);
  };

  const confirm = async () => {
    if (!isCompleteCode(code) || busy) return;
    setBusy(true);
    setOutcome(null);
    try {
      await deliverOrder(id, code);
    } catch (err) {
      setOutcome(deliverOutcome(toFailure(err)));
    } finally {
      setBusy(false);
    }
  };

  if (delivered && order) {
    return (
      <View style={[styles.fill, styles.done, { backgroundColor: colors.bg, paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24 }]} testID="deliver-done">
        <StatusBar style={dark ? 'light' : 'dark'} />
        <View style={[styles.doneIcon, { backgroundColor: colors.signalSoft }]}>
          <View style={[styles.doneInner, { backgroundColor: colors.signal }]}>
            <Icon name="check" color="#FFFFFF" size={44} strokeWidth={2.6} />
          </View>
        </View>
        <AppText weight="extrabold" size={26} style={styles.center}>
          {t('deliver.doneTitle')}
        </AppText>
        <AppText size={15.5} color={colors.muted} style={styles.center}>
          {t('deliver.doneBody', { code: order.code, time: formatClock(order.updatedAt, language) ?? '' })}
        </AppText>
        <View style={styles.flex} />
        <View style={styles.stretch}>
          <Button testID="back-to-deliveries" icon="list" label={t('deliver.backToDeliveries')} onPress={() => router.dismissTo('/deliveries')} />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg, paddingTop: insets.top }]}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <ConnectionBanner />
      <View style={styles.header}>
        <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel={t('order.back')} hitSlop={10} testID="back">
          <Icon name="chevronLeft" color={colors.text} size={24} />
        </Pressable>
        <AppText weight="extrabold" size={20} style={styles.flex}>
          {t('deliver.title')}
        </AppText>
        <AppText weight="mono" size={14} color={colors.muted}>
          {order?.code}
        </AppText>
      </View>

      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 20 }]}>
        <AppText weight="extrabold" size={21} style={styles.center}>
          {t('deliver.heading')}
        </AppText>
        <AppText size={14.5} color={colors.muted} style={styles.center}>
          {t('deliver.help')}
        </AppText>

        <View style={styles.boxes} accessibilityLabel={t('deliver.heading')} testID="code-boxes">
          {Array.from({ length: CODE_LENGTH }, (_, i) => {
            const digit = code[i];
            const current = i === code.length && !locked;
            const border = wrong ? colors.danger : current ? colors.signal : colors.line;
            return (
              <View
                key={i}
                accessibilityLabel={t('deliver.digit', { n: i + 1 })}
                style={[styles.box, { borderColor: border, backgroundColor: wrong ? colors.dangerSoft : colors.surface }, (wrong || current) && styles.boxStrong]}
              >
                <AppText weight="monoBold" size={30} color={wrong ? colors.danger : colors.text}>
                  {digit ?? ''}
                </AppText>
              </View>
            );
          })}
        </View>

        <View style={styles.message}>
          {wrong && outcome.kind === 'wrong_code' && (
            <View style={styles.errorRow} accessibilityLiveRegion="assertive" testID="code-wrong">
              <Icon name="alert" color={colors.danger} size={17} />
              <AppText weight="semibold" size={14.5} color={colors.danger}>
                {t('deliver.wrong', { count: outcome.attemptsLeft })}
              </AppText>
            </View>
          )}
          {outcome?.kind === 'error' && (
            <View style={styles.errorRow} accessibilityLiveRegion="assertive" testID="code-error">
              <Icon name="alert" color={colors.danger} size={17} />
              <AppText weight="semibold" size={14.5} color={colors.danger} style={styles.shrink}>
                {t(errorKey(outcome.code))}
              </AppText>
            </View>
          )}
        </View>

        {locked ? (
          <View style={[styles.locked, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]} testID="code-locked" accessibilityLiveRegion="assertive">
            <Icon name="lock" color={colors.danger} size={22} />
            <View style={styles.flex}>
              <AppText weight="bold" size={15.5} color={colors.danger}>
                {t('deliver.lockedTitle')}
              </AppText>
              <AppText size={14} style={styles.mt4}>
                {t('deliver.locked')}
              </AppText>
            </View>
          </View>
        ) : (
          <View style={styles.keypad}>
            {KEYS.map((key, i) =>
              key === null ? (
                <View key={i} style={styles.keySlot} />
              ) : (
                <Pressable
                  key={i}
                  testID={`key-${key}`}
                  accessibilityRole="button"
                  accessibilityLabel={key === 'back' ? t('deliver.erase') : key}
                  onPress={() => press(key)}
                  style={({ pressed }) => [
                    styles.keySlot,
                    key !== 'back' && [styles.key, { backgroundColor: pressed ? colors.surface2 : colors.surface, borderColor: colors.line }],
                  ]}
                >
                  {key === 'back' ? (
                    <Icon name="backspace" color={colors.text} size={24} />
                  ) : (
                    <AppText weight="semibold" size={26}>
                      {key}
                    </AppText>
                  )}
                </Pressable>
              ),
            )}
          </View>
        )}

        {!locked && (
          <Button
            testID="deliver-confirm"
            icon="check"
            label={busy ? t('deliver.confirming') : t('deliver.confirm')}
            loading={busy}
            disabled={!isCompleteCode(code) || !!blockReason}
            onPress={() => void confirm()}
          />
        )}
        {blockReason && (
          <AppText weight="medium" size={13.5} color={colors.muted} style={styles.center} testID="action-blocked">
            {blockReason}
          </AppText>
        )}
        {order && (order.status === 'in_transit' || order.status === 'picked_up') && (
          <Button testID="fail-open" variant={locked ? 'danger' : 'link'} icon={locked ? 'alert' : undefined} label={t('actions.fail')} disabled={!!blockReason} onPress={() => setFailing(true)} />
        )}
      </ScrollView>

      {order && (
        <FailSheet
          order={order}
          visible={failing}
          onClose={() => setFailing(false)}
          onDone={() => {
            setFailing(false);
            goBack();
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  stretch: { alignSelf: 'stretch' },
  center: { textAlign: 'center' },
  mt4: { marginTop: 4 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 14 },
  body: { paddingHorizontal: 20, gap: 14 },
  boxes: { flexDirection: 'row', gap: 10, marginTop: 8 },
  box: { flex: 1, height: 70, borderRadius: radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  boxStrong: { borderWidth: 2 },
  message: { minHeight: 24, justifyContent: 'center' },
  errorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  keypad: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  keySlot: { width: '31.5%', height: 62, alignItems: 'center', justifyContent: 'center' },
  key: { borderRadius: radius.md, borderWidth: 1 },
  locked: { flexDirection: 'row', gap: 12, borderWidth: 1, borderRadius: radius.lg, padding: 16, alignItems: 'flex-start' },
  done: { alignItems: 'center', paddingHorizontal: 24, gap: 12 },
  doneIcon: { width: 140, height: 140, borderRadius: 70, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  doneInner: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center' },
});
