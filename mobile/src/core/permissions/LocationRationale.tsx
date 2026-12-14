// Explains why the app needs the location before the system dialog shows (faro-app-1, third screen). If the
// permission was denied for good, it explains how to enable it in the settings instead.
import { StatusBar } from 'expo-status-bar';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { radius } from '../theme/tokens';
import { useTheme } from '../theme/ThemeProvider';
import { AppText } from '../ui/AppText';
import { Button } from '../ui/Button';
import { Icon, type IconName } from '../ui/Icon';
import { useLocationPermission } from './LocationPermissionContext';

interface Props {
  visible: boolean;
  onGranted: () => void;
  /** The system dialog was answered with «deny»: the shift does not start. */
  onDenied: () => void;
  onClose: () => void;
}

export function LocationRationale({ visible, onGranted, onDenied, onClose }: Props) {
  const { t } = useTranslation();
  const { colors, dark } = useTheme();
  const insets = useSafeAreaInsets();
  const permission = useLocationPermission();
  const blocked = permission.status === 'denied' && !permission.canAskAgain;

  const allow = async () => {
    if (await permission.request()) onGranted();
    else onDenied();
  };

  const points: Array<[IconName, string]> = [
    ['clock', t('permission.onlyOnShift')],
    ['shield', t('permission.neverBackground')],
    ['x', t('permission.ifDenied')],
  ];

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View style={[styles.screen, { backgroundColor: colors.bg, paddingTop: insets.top + 40, paddingBottom: insets.bottom + 16 }]}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={[styles.badge, { backgroundColor: blocked ? colors.dangerSoft : colors.signalSoft }]}>
            <Icon name={blocked ? 'alert' : 'navigation'} size={52} color={blocked ? colors.danger : colors.signalStrong} strokeWidth={1.7} />
          </View>
          <AppText weight="extrabold" size={26} style={styles.center}>
            {blocked ? t('permission.deniedTitle') : t('permission.title')}
          </AppText>
          <AppText size={15.5} color={colors.muted} style={[styles.center, styles.body]}>
            {blocked ? t('permission.deniedBody') : t('permission.body')}
          </AppText>
          {!blocked && (
            <View style={styles.points}>
              {points.map(([icon, text]) => (
                <View key={icon} style={[styles.point, { backgroundColor: colors.surface, borderColor: colors.line }]}>
                  <Icon name={icon} color={colors.signal} size={20} />
                  <AppText weight="semibold" size={15} style={styles.pointText}>
                    {text}
                  </AppText>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
        <View style={styles.actions}>
          {blocked ? (
            <>
              <Button label={t('permission.openSettings')} onPress={() => void permission.openSettings()} testID="permission-settings" />
              <Button label={t('permission.tryAgain')} variant="link" onPress={() => void permission.refresh().then((s) => s === 'granted' && onGranted())} />
            </>
          ) : (
            <>
              <Button label={t('permission.allow')} onPress={() => void allow()} testID="permission-allow" />
              <Button label={t('permission.notNow')} variant="link" onPress={onClose} testID="permission-not-now" />
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 24 },
  content: { alignItems: 'center', paddingBottom: 24 },
  badge: { width: 128, height: 128, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 28 },
  center: { textAlign: 'center' },
  body: { marginTop: 14, lineHeight: 23 },
  points: { alignSelf: 'stretch', gap: 10, marginTop: 26 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 16, paddingVertical: 14 },
  pointText: { flex: 1 },
  actions: { gap: 6 },
});
