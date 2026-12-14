// Root of the app: providers (Redux, safe area, i18n, theme, location permission) and the splash. The native splash
// stays until the brand splash is drawn; the brand splash stays until fonts, preferences and session are loaded.
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Provider } from 'react-redux';
import { SPLASH_MIN_MS } from '../src/core/config';
import { i18n } from '../src/core/i18n';
import { LocationPermissionProvider } from '../src/core/permissions/LocationPermissionContext';
import { bootstrap } from '../src/core/runtime';
import { store } from '../src/core/store';
import { fontAssets } from '../src/core/theme/fonts';
import { ThemeProvider } from '../src/core/theme/ThemeProvider';
import { BrandSplash } from '../src/core/ui/BrandSplash';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  const [booted, setBooted] = useState(false);
  const [minElapsed, setMinElapsed] = useState(false);

  useEffect(() => {
    bootstrap()
      .catch((err: unknown) => console.warn('bootstrap failed', err))
      .finally(() => setBooted(true));
    const timer = setTimeout(() => setMinElapsed(true), SPLASH_MIN_MS);
    return () => clearTimeout(timer);
  }, []);

  const ready = (fontsLoaded || !!fontError) && booted && minElapsed;

  return (
    <Provider store={store}>
      <SafeAreaProvider>
        <I18nextProvider i18n={i18n}>
          <ThemeProvider>
            <LocationPermissionProvider>
              <StatusBar style="light" />
              <View style={styles.fill}>
                {ready && <Stack screenOptions={{ headerShown: false, animation: 'fade' }} />}
                {!ready && (
                  <View style={StyleSheet.absoluteFill}>
                    <BrandSplash onLayout={() => void SplashScreen.hideAsync().catch(() => undefined)} />
                  </View>
                )}
              </View>
            </LocationPermissionProvider>
          </ThemeProvider>
        </I18nextProvider>
      </SafeAreaProvider>
    </Provider>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1, backgroundColor: '#0F1A17' } });
