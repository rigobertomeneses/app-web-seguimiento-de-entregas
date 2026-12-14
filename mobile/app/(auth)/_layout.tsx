import { Redirect, Stack } from 'expo-router';
import { useAppSelector } from '../../src/core/store';

export default function AuthLayout() {
  const status = useAppSelector((s) => s.session.status);
  if (status === 'signedIn') return <Redirect href="/deliveries" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}
