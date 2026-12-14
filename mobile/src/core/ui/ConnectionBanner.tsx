// Top banner of the mock-ups (faro-app-3): «Sin señal» with the queue while offline on shift, and «Conexión
// recuperada» with how many positions left the queue once the backlog was sent.
import { useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import { actions, useAppDispatch, useAppSelector } from '../store';
import { AppText } from './AppText';
import { Icon } from './Icon';

const RECOVERED_VISIBLE_MS = 8_000;

export function ConnectionBanner({ style }: { style?: StyleProp<ViewStyle> }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const socket = useAppSelector((s) => s.connection.socket);
  const synced = useAppSelector((s) => s.connection.synced);
  const { tracking, queued, recovered } = useAppSelector((s) => s.shift);

  useEffect(() => {
    if (!recovered) return;
    const timer = setTimeout(() => dispatch(actions.shift.recoveredSeen()), RECOVERED_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [recovered, dispatch]);

  const offline = tracking && !(socket === 'online' && synced);
  if (offline) {
    return (
      <View style={[styles.bar, { backgroundColor: '#2A3532' }, style]} testID="banner-offline" accessibilityLiveRegion="polite">
        <Icon name="wifiOff" color="#FFFFFF" size={20} />
        <View style={styles.text}>
          <AppText weight="bold" size={14} color="#FFFFFF">
            {t('connection.offlineTitle')}
          </AppText>
          <AppText weight="medium" size={13} color="#D5E0DC">
            {t('connection.offlineBody')}
          </AppText>
        </View>
        <View style={styles.pill}>
          <AppText weight="monoBold" size={12.5} color="#FFFFFF">
            {t('connection.queued', { count: queued })}
          </AppText>
        </View>
      </View>
    );
  }
  if (recovered) {
    return (
      <View style={[styles.bar, { backgroundColor: '#0FA46C' }, style]} testID="banner-recovered" accessibilityLiveRegion="polite">
        <Icon name="wifi" color="#FFFFFF" size={20} />
        <View style={styles.text}>
          <AppText weight="bold" size={14} color="#FFFFFF">
            {t('connection.recoveredTitle')}
          </AppText>
          <AppText weight="medium" size={13} color="#E9FAF2">
            {t('connection.recoveredBody', { count: recovered.sent })}
          </AppText>
        </View>
        <View style={styles.pill}>
          <AppText weight="monoBold" size={12.5} color="#FFFFFF">
            {t('connection.queued', { count: queued })}
          </AppText>
        </View>
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 12 },
  text: { flex: 1 },
  pill: { backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 8, paddingHorizontal: 9, paddingVertical: 4 },
});
