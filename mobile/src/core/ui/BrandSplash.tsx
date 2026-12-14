// Brand splash drawn in React, shown while the session, preferences and fonts load (the native splash of
// expo-splash-screen hands over to it as soon as it is laid out). It uses the system font: Manrope is still loading.
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Logo } from './Brand';

export function BrandSplash({ onLayout }: { onLayout?: () => void }) {
  const { t } = useTranslation();
  return (
    <LinearGradient colors={['#12B877', '#0E8E63', '#0B6B55']} locations={[0, 0.55, 1]} style={styles.fill} onLayout={onLayout}>
      <View style={styles.center}>
        <View style={[styles.ring, styles.ringOuter]}>
          <View style={[styles.ring, styles.ringInner]}>
            <Logo size={96} background="#FFFFFF" color="#0FA46C" />
          </View>
        </View>
        <Text style={styles.name}>{t('brand.name')}</Text>
        <Text style={styles.role}>{t('brand.role')}</Text>
      </View>
      <Text style={styles.foot}>{t('brand.demo')}</Text>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center' },
  ring: { alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  ringOuter: { width: 236, height: 236 },
  ringInner: { width: 172, height: 172 },
  name: { color: '#FFFFFF', fontSize: 40, fontWeight: '800', marginTop: 6, letterSpacing: -0.5 },
  role: { color: '#E3F7EE', fontSize: 18, fontWeight: '600', marginTop: 2 },
  foot: { position: 'absolute', bottom: 48, color: '#E3F7EE', fontSize: 14, fontWeight: '500' },
});
