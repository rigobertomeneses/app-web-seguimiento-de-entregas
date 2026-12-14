'use client';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';

/** Translates an error `code` (contract or client); unknown codes show a generic text with the code. */
export function useErrorText() {
  const t = useTranslations('errors');
  return useCallback((code: string) => (t.has(code) ? t(code) : t('unknown', { code })), [t]);
}
