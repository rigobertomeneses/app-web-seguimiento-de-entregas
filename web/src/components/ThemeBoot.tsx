'use client';
// Theme without a flash: the first HTML carries a blocking script that sets <html data-theme> before paint
// (inserted once, on the server only, so React never renders a <script> on the client). When the root layout
// mounts again on the client (switching /es ↔ /en), React resets <html>'s attributes: the layout effect puts the
// saved theme back before paint.
import { useServerInsertedHTML } from 'next/navigation';
import { useLayoutEffect, useRef } from 'react';
import { currentTheme, preferredTheme, themeBootScript, type Theme } from '@/lib/theme';

export function ThemeBoot() {
  const inserted = useRef(false);
  useServerInsertedHTML(() => {
    if (inserted.current) return null;
    inserted.current = true;
    return <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />;
  });

  useLayoutEffect(() => {
    const t = preferredTheme();
    if (currentTheme() !== t || !document.documentElement.hasAttribute('data-theme')) {
      document.documentElement.setAttribute('data-theme', t);
      window.dispatchEvent(new CustomEvent<Theme>('faro:theme', { detail: t }));
    }
  }, []);

  return null;
}
