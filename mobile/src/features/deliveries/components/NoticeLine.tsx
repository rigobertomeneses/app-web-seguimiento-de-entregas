import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../../core/theme/ThemeProvider';
import { AppText } from '../../../core/ui/AppText';
import { Icon } from '../../../core/ui/Icon';
import type { Notice } from '../useOrderActions';

/** Result of the last call, under the buttons: green when it worked, red with the reason when it did not. */
export function NoticeLine({ notice }: { notice: Notice }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  if (!notice) return null;
  const ok = notice.tone === 'ok';
  return (
    <View
      style={[styles.box, { backgroundColor: ok ? colors.signalSoft : colors.dangerSoft }]}
      accessibilityLiveRegion="polite"
      testID={ok ? 'notice-ok' : 'notice-error'}
    >
      <Icon name={ok ? 'check' : 'alert'} color={ok ? colors.signalStrong : colors.danger} size={18} />
      <AppText weight="semibold" size={13.5} color={ok ? colors.signalStrong : colors.danger} style={styles.text}>
        {t(notice.key, notice.params ?? {})}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  text: { flex: 1 },
});
