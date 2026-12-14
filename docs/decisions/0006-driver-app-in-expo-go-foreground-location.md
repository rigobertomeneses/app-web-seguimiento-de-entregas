# 0006. Driver app in React Native with Expo Go, location in the foreground during the shift

- Status: accepted (implemented; foreground location, shift and outbox measured on an Android emulator in Expo Go, SDK 58; not tried on a physical phone)
- Date: 2026-12-14

## Context

The driver needs an app that shows assigned orders, changes their status and shares the phone's position. On the
development machine a development build (a custom native build) fails in the native toolchain, so the app has to run
in **Expo Go**, which limits native modules and does not fully support location in the background.

Automatic assignment picks «the nearest available driver» ([ADR 0004](0004-postgresql-without-postgis.md)), which
requires positions from drivers who have no order yet.

## Decision

- **React Native with Expo and TypeScript**, running in Expo Go, with Expo Router, Redux Toolkit, axios with an
  interceptor (token and `401`), a context for the location permission, menus by role, AsyncStorage for the position
  queue and preferences, and secure storage for the token.
- **Location is shared during the shift, in the foreground.** The driver taps «Iniciar turno»; from then on the app
  watches the position with `expo-location` while it is open, with or without an active order. «Terminar turno» stops
  it, and is only allowed without an active order.
- **The map uses `react-native-maps`** with the platform's default provider.
- **Plan B, already measured: a WebView with MapLibre GL and OpenFreeMap**, moving the marker with `injectJavaScript`
  and reporting back with `postMessage`. It is used if the app ever leaves Expo Go.

Measured in a throwaway spike (Expo SDK 58.1.3, Expo Go 58.0.7, react-native 0.88.2, react-native-maps 1.29.11,
expo-location 58.0.24, react-native-webview 14.0.1, Android 16 emulator):

- `react-native-maps` drew complete Google tiles in Expo Go **without a key of our own**, because Expo Go ships its
  own Google Maps key.
- `requestForegroundPermissionsAsync` showed the system dialog («While using the app»), and `watchPositionAsync`
  delivered one update per second while the simulated GPS moved.
- The WebView alternative drew OpenFreeMap tiles and followed the position, using MapLibre GL 5.24.2 (UMD build)
  loaded from a CDN.

## Consequences

- No native build step: the app is opened from Expo Go.
- The list of available drivers is real because positions arrive during the whole shift.
- **It does not guarantee** positions while the app is in the background or the screen is off: the driver keeps the
  app open during the shift, and the documentation says so.
- **Risk: a custom build needs a Google Maps key.** A development build or a release APK would need an Android Maps
  key in `app.json` and a Google Cloud billing account. This was not tested. If it happens, the WebView plan B avoids
  the key, at the cost of a JavaScript bridge and of bundling MapLibre with the app instead of loading it from a CDN.
- In the WebView, the map attribution was partly hidden by the system navigation bar; the safe area must be respected.
- **Not verified yet:** battery use with one update per second during a full shift.

## Alternatives considered

- **Development build with background location:** the right product choice, but it does not build on the development
  machine and Expo Go does not support it fully.
- **Location only with an active order:** saves battery, but automatic assignment would have no candidates.
- **WebView with MapLibre as the first choice:** same look as the panel and no key in any build, but adds a bridge and
  a network dependency; it stays as the measured plan B.
- **Flutter or a native app:** would not reuse the TypeScript contract
  ([ADR 0005](0005-monorepo-with-shared-zod-contracts.md)).
