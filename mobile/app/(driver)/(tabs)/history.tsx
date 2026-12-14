// History of the day: delivered and not delivered orders, the most recent first, each with the time it finished.
// Tapping one opens its detail with the timeline (and the reason of a failure).
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatClock, formatLongDate } from '../../../src/core/i18n';
import { useAppSelector } from '../../../src/core/store';
import { useTheme } from '../../../src/core/theme/ThemeProvider';
import { AppText } from '../../../src/core/ui/AppText';
import { Icon } from '../../../src/core/ui/Icon';
import { StreetHeader } from '../../../src/core/ui/StreetHeader';
import { loadDay } from '../../../src/features/deliveries/actions';
import { OrderCard } from '../../../src/features/deliveries/components/OrderCard';
import { useDayOrders } from '../../../src/features/deliveries/useDayOrders';

export default function HistoryScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const language = useAppSelector((s) => s.preferences.language);
  const { history, day } = useDayOrders();

  useFocusEffect(
    useCallback(() => {
      void loadDay();
    }, []),
  );

  const delivered = history.filter((o) => o.status === 'delivered').length;
  const failed = history.length - delivered;

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      <StreetHeader>
        <View style={styles.topRow}>
          <View style={styles.iconBox}>
            <Icon name="history" color="#FFFFFF" size={20} />
          </View>
          <AppText weight="extrabold" size={20} color="#FFFFFF" style={styles.flex}>
            {t('history.title')}
          </AppText>
        </View>
        <AppText weight="medium" size={14.5} color={colors.headerMuted} style={styles.sub}>
          {t('history.subtitle')} · {formatLongDate(new Date(), language)}
        </AppText>
        <View style={styles.chips}>
          <View style={styles.chip}>
            <Icon name="check" color="#5FD8A5" size={16} />
            <AppText weight="bold" size={14} color="#FFFFFF" testID="history-delivered">
              {t('history.delivered', { count: delivered })}
            </AppText>
          </View>
          <View style={styles.chip}>
            <Icon name="alert" color="#F19A9A" size={16} />
            <AppText weight="bold" size={14} color="#FFFFFF" testID="history-failed">
              {t('history.failed', { count: failed })}
            </AppText>
          </View>
        </View>
      </StreetHeader>
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={day.status === 'loading' && !!day.date} onRefresh={() => void loadDay()} colors={[colors.signal]} />}
      >
        {day.status === 'error' && (
          <AppText size={14} color={colors.danger}>
            {t('deliveries.loadError')}
          </AppText>
        )}
        {history.length ? (
          history.map((o) => (
            <OrderCard
              key={o.id}
              order={o}
              time={formatClock(o.updatedAt, language)}
              onPress={() => router.push({ pathname: '/order/[id]', params: { id: String(o.id) } })}
            />
          ))
        ) : (
          <View style={styles.empty} testID="history-empty">
            <View style={[styles.emptyIcon, { backgroundColor: colors.signalSoft }]}>
              <Icon name="history" color={colors.signalStrong} size={34} />
            </View>
            <AppText weight="extrabold" size={18} style={styles.center}>
              {t('history.emptyTitle')}
            </AppText>
            <AppText size={14.5} color={colors.muted} style={styles.center}>
              {t('history.emptyBody')}
            </AppText>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: { width: 42, height: 42, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  sub: { marginTop: 18 },
  chips: { flexDirection: 'row', gap: 10, marginTop: 14 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(255,255,255,0.10)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  body: { padding: 16, gap: 12, paddingBottom: 32 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 36, paddingHorizontal: 20 },
  emptyIcon: { width: 84, height: 84, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
});
