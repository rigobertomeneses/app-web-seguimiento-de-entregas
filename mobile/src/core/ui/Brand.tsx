import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppText } from './AppText';
import { Icon } from './Icon';

/** Green square with the signal mark. */
export function Logo({ size = 40, background = '#0FA46C', color = '#FFFFFF' }: { size?: number; background?: string; color?: string }) {
  return (
    <View style={[styles.logo, { width: size, height: size, borderRadius: size * 0.29, backgroundColor: background }]}>
      <Icon name="signal" size={size * 0.62} color={color} strokeWidth={2.2} />
    </View>
  );
}

/** Logo, «Faro» and «Repartidor · Jacarandá Envíos», for dark headers. */
export function BrandRow() {
  const { t } = useTranslation();
  return (
    <View style={styles.row}>
      <Logo />
      <View>
        <AppText weight="extrabold" size={18} color="#FFFFFF">
          {t('brand.name')}
        </AppText>
        <AppText weight="semibold" size={12.5} color="#B6C9C2">
          {t('brand.role')} · {t('brand.company')}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  logo: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
