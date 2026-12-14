// Public tracking page (docs/flows.md § 7): no login and none of the panel. The token in the URL is the only secret:
// search engines must not index it, and the page sends no Referer to the map tiles or anyone else.
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { TrackingScreen } from '@/features/orders/TrackingScreen';

type Params = Promise<{ locale: string; token: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'tracking' });
  const app = await getTranslations({ locale, namespace: 'app' });
  return {
    title: `${t('metaTitle')} · ${app('company')}`,
    description: t('metaDescription'),
    robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
    referrer: 'no-referrer',
  };
}

export default async function TrackingPage({ params }: { params: Params }) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  return <TrackingScreen token={token} />;
}
