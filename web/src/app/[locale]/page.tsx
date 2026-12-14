import { setRequestLocale } from 'next-intl/server';
import { DispatchScreen } from '@/features/dispatch/DispatchScreen';

export default async function DispatchPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <DispatchScreen />;
}
