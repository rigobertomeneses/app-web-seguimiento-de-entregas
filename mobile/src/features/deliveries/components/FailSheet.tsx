// «No pude entregar»: a bottom sheet with the reasons (the same three the panel offers, plus «Otro motivo» with a
// required description). The reason travels in the driver's language and the dispatcher reads it in the timeline.
import type { Order } from '@faro/contracts';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { toFailure } from '../../../core/api/errors';
import { fonts } from '../../../core/theme/fonts';
import { radius } from '../../../core/theme/tokens';
import { useTheme } from '../../../core/theme/ThemeProvider';
import { AppText } from '../../../core/ui/AppText';
import { Button } from '../../../core/ui/Button';
import { failOrder } from '../actions';
import { buildFailureReason, failureReasons, REASON_MAX, type FailureReason } from '../delivery';
import { useChangeBlock, useOrderErrorKey, type Notice } from '../useOrderActions';
import { NoticeLine } from './NoticeLine';

interface Props {
  order: Order;
  visible: boolean;
  onClose: () => void;
  onDone: (order: Order) => void;
}

export function FailSheet({ order, visible, onClose, onDone }: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const errorKey = useOrderErrorKey();
  const { reason: blockReason } = useChangeBlock();
  const [choice, setChoice] = useState<FailureReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [showErrors, setShowErrors] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setChoice(null);
    setDetails('');
    setNotice(null);
    setShowErrors(false);
  }, [visible]);

  const text = buildFailureReason(choice, choice ? t(`fail.reasons.${choice}`) : '', details);
  const fieldError = showErrors && !text ? (choice ? t('fail.detailsRequired') : t('fail.chooseReason')) : null;

  const submit = async () => {
    if (!text) {
      setShowErrors(true);
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      onDone(await failOrder(order.id, text));
    } catch (err) {
      setNotice({ tone: 'error', key: errorKey(toFailure(err).code) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.backdrop}>
        <Pressable style={styles.fill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('fail.cancel')} />
        <View style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 16 }]} testID="fail-sheet">
          <View style={[styles.grip, { backgroundColor: colors.line }]} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <AppText weight="extrabold" size={20}>
              {t('fail.title')} · {order.code}
            </AppText>
            <AppText size={14} color={colors.muted}>
              {t('fail.body')}
            </AppText>
            <View style={styles.options} accessibilityRole="radiogroup">
              {failureReasons.map((r) => {
                const on = r === choice;
                return (
                  <Pressable
                    key={r}
                    testID={`fail-reason-${r}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    onPress={() => setChoice(r)}
                    style={[styles.option, { borderColor: on ? colors.danger : colors.line, backgroundColor: on ? colors.dangerSoft : colors.surface }]}
                  >
                    <View style={[styles.radio, { borderColor: on ? colors.danger : colors.faint }]}>{on && <View style={[styles.dot, { backgroundColor: colors.danger }]} />}</View>
                    <AppText weight={on ? 'bold' : 'medium'} size={15} style={styles.flex}>
                      {t(`fail.reasons.${r}`)}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
            <AppText weight="semibold" size={14}>
              {choice === 'other' ? t('fail.details') : t('fail.detailsOptional')}
            </AppText>
            <TextInput
              testID="fail-details"
              value={details}
              onChangeText={setDetails}
              placeholder={t('fail.detailsPlaceholder')}
              placeholderTextColor={colors.faint}
              multiline
              maxLength={REASON_MAX}
              accessibilityLabel={t('fail.details')}
              style={[styles.input, { borderColor: fieldError ? colors.danger : colors.line, color: colors.text, backgroundColor: colors.surface2 }]}
            />
            {fieldError && (
              <AppText weight="semibold" size={13.5} color={colors.danger} testID="fail-field-error">
                {fieldError}
              </AppText>
            )}
            <NoticeLine notice={notice} />
            <Button testID="fail-confirm" variant="danger" icon="alert" label={busy ? t('fail.sending') : t('fail.confirm')} loading={busy} disabled={!!blockReason} onPress={() => void submit()} />
            {blockReason && (
              <AppText weight="medium" size={13.5} color={colors.muted} style={styles.center}>
                {blockReason}
              </AppText>
            )}
            <Button variant="link" label={t('fail.cancel')} onPress={onClose} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(7,12,11,0.55)', justifyContent: 'flex-end' },
  fill: { flex: 1 },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '88%' },
  grip: { width: 44, height: 5, borderRadius: 3, alignSelf: 'center', marginTop: 10 },
  content: { padding: 20, gap: 12 },
  options: { gap: 8, marginVertical: 4 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 13 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  flex: { flex: 1 },
  input: { minHeight: 84, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10, fontFamily: fonts.medium, fontSize: 15, textAlignVertical: 'top' },
  center: { textAlign: 'center' },
});
