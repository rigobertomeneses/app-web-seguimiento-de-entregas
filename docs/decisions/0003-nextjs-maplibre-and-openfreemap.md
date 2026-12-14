# 0003. Next.js for the panel and the tracking page, maps with MapLibre GL and OpenFreeMap

- Status: accepted (implemented in the panel and the public tracking page with MapLibre GL 6 and OpenFreeMap `positron` and `dark` styles, checked in screenshots)
- Date: 2026-12-14

## Context

Two web surfaces share most of their pieces: the dispatcher's panel (a live map with drivers and orders, behind a
login) and the customer's public tracking page (one order, on a phone, without an account). Both need a map with real
streets and must run without paid keys, because the repository is public and has no billing account behind it.

## Decision

- **Next.js with the App Router** hosts both surfaces in `web/`: the panel under an authenticated segment and the
  tracking page under a public route that takes the tracking token.
- **MapLibre GL** draws the map with **OpenFreeMap** vector tiles (`liberty` style, `positron` as a lighter
  alternative), with the attribution always visible.
- MapLibre GL 6 is an ES module only: it is imported with `import * as maplibregl from 'maplibre-gl'` and loaded
  **only in the browser** (a client component loaded with `ssr: false`).
- **`next-intl`** for Spanish by default and English as an option; **Tailwind 4** for styles; light and dark themes.

Measured in a throwaway spike (maplibre-gl 6.22.0, `liberty` style): tiles of Buenos Aires loaded with streets and
names, a marker was drawn and the attribution «OpenFreeMap © OpenMapTiles Data from OpenStreetMap» was visible. The
worker is loaded from a URL relative to the module, with a query string the server must ignore; a first attempt failed
with «Worker failed to load» for that reason.

## Consequences

- No map key and no billing in the repository or in a clone.
- Server rendering is used for pages and data, never for the map itself.
- **It does not guarantee** that the public OpenFreeMap endpoint accepts heavy use: its usage policy has to be read
  before any load beyond a local demo, and the style URL is a configuration value so it can be replaced.
- **Not verified yet:** that the Next.js bundler resolves MapLibre's worker without extra configuration.
- The `liberty` style logs console warnings about `highway-shield-*` layers; they did not affect drawing.

## Alternatives considered

- **React with Vite:** lighter, but Next.js was requested and the tracking page benefits from server rendering.
- **Google Maps JavaScript API:** familiar, but needs a key and a billing account.
- **Leaflet with raster OpenStreetMap tiles:** simple, but the community tile servers have a strict usage policy and
  raster tiles blur when zoomed; MapLibre also allows the same style in the app's fallback
  ([ADR 0006](0006-driver-app-in-expo-go-foreground-location.md)).
