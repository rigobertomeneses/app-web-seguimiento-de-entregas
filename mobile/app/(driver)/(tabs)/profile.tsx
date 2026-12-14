// Profile (faro-app-2, «Menú según el rol»): name and vehicle, language and theme, the connection state of the
// outbox, and sign out.
import { StyleSheet, Pressable, ScrollView, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatTime } from '../../../src/core/i18n';
import { applyPreferences, signOut } from '../../../src/core/runtime';
import { useAppSelector } from '../../../src/core/store';
import type { Language, ThemePreference } from '../../../src/core/storage/preferences';
import { radius } from '../../../src/core/theme/tokens';
import { useTheme } from '../../../src/core/theme/ThemeProvider';
import { AppText } from '../../../src/core/ui/AppText';
import { Button } from '../../../src/core/ui/Button';
import { Icon, type IconName } from '../../../src/core/ui/Icon';
import { StreetHeader } from '../../../src/core/ui/StreetHeader';
import { initials } from '../../../src/features/deliveries/logic';

export default function ProfileScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const user = useAppSelector((s) => s.session.user);
  const driver = useAppSelector((s) => s.driver.driver);
  const connection = useAppSelector((s) => s.connection);
  const shift = useAppSelector((s) => s.shift);
  const prefs = useAppSelector((s) => s.preferences);

  const socketLabel = connection.socket === 'online' && !connection.synced ? 'connecting' : connection.socket;
  const dotColor = socketLabel === 'online' ? colors.signal : socketLabel === 'connecting' ? colors.warning : colors.offline;
  const setPrefs = (next: Partial<{ language: Language; theme: ThemePreference }>) => void applyPreferences({ ...prefs, ...next });
  const vehicle = driver ? t(`vehicle.${driver.vehicle}`) : '—';

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      <StreetHeader>
        <View style={[styles.avatar, { backgroundColor: colors.signal }]}>
          <AppText weight="extrabold" size={24} color="#FFFFFF">
            {initials(user?.name ?? '')}
          </AppText>
        </View>
        <AppText weight="extrabold" size={24} color="#FFFFFF" style={styles.name} testID="profile-name">
          {user?.name}
        </AppText>
        <AppText weight="medium" size={14.5} color={colors.headerMuted}>
          {t('profile.driver')} · {vehicle}
        </AppText>
      </StreetHeader>

      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Row icon="mail" label={t('profile.email')} value={user?.email ?? '—'} />
          <Row icon="navigation" label={t('profile.vehicle')} value={vehicle} />
          <Row icon="clock" label={t('profile.shift')} value={driver?.onShift ? t('profile.onShift') : t('profile.offShift')} last />
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <AppText weight="bold" size={16}>
            {t('preferences.title')}
          </AppText>
          <Choice
            icon="globe"
            label={t('preferences.language')}
            options={[['es', t('languageNames.es')], ['en', t('languageNames.en')]]}
            value={prefs.language}
            onChange={(language) => setPrefs({ language: language as Language })}
          />
          <Choice
            icon="moon"
            label={t('preferences.theme')}
            options={[['system', t('preferences.themeSystem')], ['light', t('preferences.themeLight')], ['dark', t('preferences.themeDark')]]}
            value={prefs.theme}
            onChange={(theme) => setPrefs({ theme: theme as ThemePreference })}
          />
        </View>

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
          <Stat label={t('connection.queueLabel')} value={String(shift.queued)} />
          <Stat label={t('connection.lastSeq')} value={shift.lastQueuedSeq ? `#${shift.lastQueuedSeq}` : t('connection.none')} />
          <Stat label={t('connection.lastAck')} value={shift.lastAckSeq ? `#${shift.lastAckSeq}` : t('connection.none')} />
          <Stat label={t('connection.lastSync')} value={formatTime(connection.lastSyncAt, prefs.language) ?? t('connection.none')} />
          {shift.droppedByCap > 0 && (
            <AppText size={13} color={colors.warning} style={styles.mt8}>
              {t('connection.droppedByCap', { count: shift.droppedByCap })}
            </AppText>
          )}
        </View>

        <Button testID="sign-out" variant="danger" icon="logout" label={t('home.signOut')} onPress={() => void signOut()} />
      </ScrollView>
    </View>
  );
}

function Row({ icon, label, value, last }: { icon: IconName; label: string; value: string; last?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.infoRow, !last && { borderBottomColor: colors.line, borderBottomWidth: StyleSheet.hairlineWidth }]}>
      <Icon name={icon} color={colors.muted} size={19} />
      <AppText weight="medium" size={14} color={colors.muted} style={styles.flex}>
        {label}
      </AppText>
      <AppText weight="bold" size={14.5}>
        {value}
      </AppText>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.stat, { borderTopColor: colors.line }]}>
      <AppText weight="medium" size={14} color={colors.muted} style={styles.flex}>
        {label}
      </AppText>
      <AppText weight="monoBold" size={14}>
        {value}
      </AppText>
    </View>
  );
}

function Choice({ icon, label, options, value, onChange }: { icon: IconName; label: string; options: Array<[string, string]>; value: string; onChange: (v: string) => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.choice}>
      <View style={styles.choiceHead}>
        <Icon name={icon} color={colors.muted} size={17} />
        <AppText weight="medium" size={14} color={colors.muted}>
          {label}
        </AppText>
      </View>
      <View style={styles.chips}>
        {options.map(([key, text]) => {
          const on = key === value;
          return (
            <Pressable
              key={key}
              testID={`pref-${key}`}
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
  mt8: { marginTop: 8 },
  avatar: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginTop: 8, borderWidth: 3, borderColor: 'rgba(255,255,255,0.25)' },
  name: { marginTop: 14, letterSpacing: -0.3 },
  body: { padding: 16, gap: 14, paddingBottom: 32 },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: 16 },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  cardHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  stat: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  choice: { marginTop: 14, gap: 8 },
  choiceHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
});
