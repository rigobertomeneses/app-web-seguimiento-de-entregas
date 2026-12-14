// Driver area: only for a signed-in driver; the tabs come from the menu of the role.
import { Redirect, Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { menuForRole } from '../../src/core/navigation/menu';
import { useAppSelector } from '../../src/core/store';
import { fonts } from '../../src/core/theme/fonts';
import { useTheme } from '../../src/core/theme/ThemeProvider';
import { Icon } from '../../src/core/ui/Icon';

export default function DriverLayout() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { status, user } = useAppSelector((s) => s.session);
  if (status !== 'signedIn') return <Redirect href="/login" />;
  const menu = menuForRole(user?.role);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.signal,
        tabBarInactiveTintColor: colors.faint,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.line, height: 62 + insets.bottom, paddingTop: 6 },
        tabBarLabelStyle: { fontFamily: fonts.semibold, fontSize: 12 },
      }}
    >
      {menu.map((item) => (
        <Tabs.Screen
          key={item.route}
          name={item.route}
          options={{ title: t(item.labelKey), tabBarIcon: ({ color }) => <Icon name={item.icon} color={color} size={22} /> }}
        />
      ))}
    </Tabs>
  );
}
