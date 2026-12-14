/** Public configuration of the panel. Only NEXT_PUBLIC_* values reach the browser. */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4100').replace(/\/+$/, '');
export const API_BASE = `${API_URL}/api/v1`;

/** OpenFreeMap styles (no key). `dark` is an official OpenFreeMap style. */
export const MAP_STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;

/** Palermo, Villa Crespo and Almagro: where the demo data lives. */
export const MAP_CENTER: [number, number] = [-58.432, -34.594];
export const MAP_ZOOM = 13.6;

/** Clients show local time (docs/api.md § Conventions). */
export const TIME_ZONE = 'America/Argentina/Buenos_Aires';
