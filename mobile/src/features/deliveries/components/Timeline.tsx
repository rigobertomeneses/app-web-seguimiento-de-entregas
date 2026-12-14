// Timeline of an order (GET /orders/{id}): each event with its time, who did it and, for a failure, the reason.
import type { OrderEvent } from '@faro/contracts';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatClock } from '../../../core/i18n';
import { useAppSelector } from '../../../core/store';
import { statusColors } from '../../../core/theme/tokens';
import { useTheme } from '../../../core/theme/ThemeProvider';
import { AppText } from '../../../core/ui/AppText';

const knownTypes = new Set([
  'created', 'assigned', 'unassigned', 'picked_up', 'in_transit', 'delivered', 'cancelled', 'failed',
  'delivery_code_rejected', 'tracking_link_regenerated', 'assignment_failed',
]);

export function Timeline({ events }: { events: OrderEvent[] }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const language = useAppSelector((s) => s.preferences.language);
  if (!events.length) {
    return (
      <AppText size={14} color={colors.muted}>
        {t('order.timelineEmpty')}
      </AppText>
    );
  }
  return (
    <View testID="timeline">
      {events.map((e, i) => {
        const last = i === events.length - 1;
        const color = e.type === 'delivery_code_rejected' ? colors.danger : e.to ? statusColors[e.to] : colors.faint;
        const who = e.actor === 'system' ? t('timeline.actorSystem') : e.actor === 'driver' ? t('timeline.actorDriver', { name: e.actorName ?? '' }) : t('timeline.actorDispatcher', { name: e.actorName ?? '' });
        return (
          <View key={`${e.at}-${i}`} style={styles.row}>
            <View style={styles.rail}>
              <View style={[styles.dot, { backgroundColor: color }]} />
              {!last && <View style={[styles.line, { backgroundColor: colors.line }]} />}
            </View>
            <View style={[styles.body, !last && styles.gap]}>
              <View style={styles.head}>
                <AppText weight="bold" size={14.5} style={styles.flex}>
                  {t(`timeline.${knownTypes.has(e.type) ? e.type : 'other'}`)}
                </AppText>
                <AppText weight="mono" size={13} color={colors.muted}>
                  {formatClock(e.at, language)}
                </AppText>
              </View>
              <AppText size={13} color={colors.muted}>
                {who}
              </AppText>
              {e.note && (
                <AppText weight="medium" size={13.5} style={styles.note}>
                  {t('timeline.reason', { note: e.note })}
                </AppText>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  rail: { width: 14, alignItems: 'center' },
  dot: { width: 12, height: 12, borderRadius: 6, marginTop: 4 },
  line: { width: 2, flex: 1, marginTop: 4 },
  body: { flex: 1 },
  gap: { paddingBottom: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  note: { marginTop: 4 },
});
