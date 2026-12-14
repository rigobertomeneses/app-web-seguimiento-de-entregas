// The action area of an active order: the one main action of its state and, in the detail, «Navegar» and «No pude
// entregar». Offline the buttons stay disabled and say why (D-20), as in faro-app-3.
import type { Order } from '@faro/contracts';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../../core/theme/ThemeProvider';
import { AppText } from '../../../core/ui/AppText';
import { Button } from '../../../core/ui/Button';
import { canFail, primaryActionFor } from '../logic';
import { openNavigation, useAdvance, useChangeBlock, type Notice } from '../useOrderActions';
import { FailSheet } from './FailSheet';
import { NoticeLine } from './NoticeLine';

const actionIcons = { pickup: 'box', start: 'navigation', deliver: 'check' } as const;

export function OrderActions({ order, full = false }: { order: Order; full?: boolean }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const { reason } = useChangeBlock();
  const advance = useAdvance();
  const [failing, setFailing] = useState(false);
  const [navNotice, setNavNotice] = useState<Notice>(null);
  const action = primaryActionFor(order.status);
  const blocked = reason !== null;

  const onPrimary = () => {
    if (!action) return;
    if (action === 'deliver') router.push({ pathname: '/order/[id]/deliver', params: { id: String(order.id) } });
    else void advance.run(order, action);
  };

  const notice = advance.notice ?? navNotice;

  return (
    <View style={styles.wrap}>
      {full && (
        <View style={styles.row}>
          <View style={styles.flex}>
            <Button
              testID="navigate"
              variant="ghost"
              icon="navigation"
              label={t('actions.navigate')}
              onPress={() => {
                setNavNotice(null);
                void openNavigation(order).then((ok) => !ok && setNavNotice({ tone: 'error', key: 'actions.navigateError' }));
              }}
            />
          </View>
          {canFail(order.status) && (
            <View style={styles.flex}>
              <Button testID="fail-open" variant="ghost" icon="alert" label={t('actions.fail')} disabled={blocked} onPress={() => setFailing(true)} />
            </View>
          )}
        </View>
      )}
      {action && (
        <Button
          testID={`action-${action}`}
          icon={actionIcons[action]}
          label={advance.busy ? t('actions.working') : t(`actions.${action}`)}
          loading={advance.busy}
          disabled={blocked}
          onPress={onPrimary}
        />
      )}
      {reason && (
        <AppText weight="medium" size={13.5} color={colors.muted} style={styles.center} testID="action-blocked">
          {reason}
        </AppText>
      )}
      <NoticeLine notice={notice} />
      {full && <FailSheet order={order} visible={failing} onClose={() => setFailing(false)} onDone={() => setFailing(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
});
