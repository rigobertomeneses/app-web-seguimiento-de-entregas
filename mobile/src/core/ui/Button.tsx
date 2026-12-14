import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { radius } from '../theme/tokens';
import { useTheme } from '../theme/ThemeProvider';
import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

interface Props {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'ghost' | 'danger' | 'link';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
}

export function Button({ label, onPress, variant = 'primary', icon, loading, disabled, testID }: Props) {
  const { colors } = useTheme();
  const inactive = disabled || loading;
  const look = {
    primary: { bg: colors.signal, fg: colors.onSignal, border: colors.signal },
    ghost: { bg: colors.surface, fg: colors.text, border: colors.line },
    danger: { bg: colors.surface, fg: colors.danger, border: colors.line },
    link: { bg: 'transparent', fg: colors.muted, border: 'transparent' },
  }[variant];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: look.bg, borderColor: look.border, opacity: inactive ? 0.6 : pressed ? 0.85 : 1 },
      ]}
    >
      <View style={styles.row}>
        {loading ? <ActivityIndicator color={look.fg} size="small" /> : icon ? <Icon name={icon} color={look.fg} size={18} /> : null}
        <AppText weight="bold" size={16} color={look.fg}>
          {label}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { height: 52, borderRadius: radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
