// Driver area: only for a signed-in driver. The tabs live in (tabs); the delivery detail and the code screen open
// on top of them.
import { Redirect, Stack } from 'expo-router';
import { useAppSelector } from '../../src/core/store';
import { useTheme } from '../../src/core/theme/ThemeProvider';

export default function DriverLayout() {
  const status = useAppSelector((s) => s.session.status);
  const { colors } = useTheme();
  if (status !== 'signedIn') return <Redirect href="/login" />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />;
}
