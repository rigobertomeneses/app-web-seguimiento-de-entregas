// State of an order: its colour, an icon and the label, never the colour alone (docs/design).
import type { OrderStatus } from '@faro/contracts';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { statusColors } from '../../../core/theme/tokens';
import { AppText } from '../../../core/ui/AppText';
import { Icon, type IconName } from '../../../core/ui/Icon';

const statusIcons: Record<OrderStatus, IconName> = {
  created: 'box',
  assigned: 'user',
  picked_up: 'box',
  in_transit: 'arrowRight',
  delivered: 'check',
  cancelled: 'x',
  failed: 'alert',
};

export function StatusPill({ status }: { status: OrderStatus }) {
  const { t } = useTranslation();
  const color = statusColors[status];
  return (
    <View style={[styles.pill, { backgroundColor: `${color}1F` }]} testID={`status-${status}`}>
      <Icon name={statusIcons[status]} color={color} size={14} strokeWidth={2.2} />
      <AppText weight="bold" size={13} color={color}>
        {t(`status.${status}`)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, alignSelf: 'flex-start' },
});
