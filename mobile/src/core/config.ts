// Where the API lives. EXPO_PUBLIC_API_URL is inlined by Metro at build time; without it the app points at the
// default API port of the development machine (10.0.2.2 is the host as seen from the Android emulator).
import { Platform } from 'react-native';

const DEFAULT_PORT = 4100;

function defaultOrigin(): string {
  return Platform.OS === 'android' ? `http://10.0.2.2:${DEFAULT_PORT}` : `http://localhost:${DEFAULT_PORT}`;
}

/** Origin of the API server, without a trailing slash: used by Socket.IO. */
export const API_ORIGIN = (process.env.EXPO_PUBLIC_API_URL || defaultOrigin()).replace(/\/+$/, '');
/** Base of every REST call. */
export const API_BASE_URL = `${API_ORIGIN}/api/v1`;

/** How long a REST call or a socket acknowledgement may take before it counts as failed. */
export const REQUEST_TIMEOUT_MS = 10_000;
/**
 * Positions travel through the socket. If the socket has been down this long, the app tries the REST fallback
 * (`POST /me/positions`) instead of waiting; right after a reconnection the socket goes first (state:sync, then queue).
 */
export const REST_FALLBACK_AFTER_MS = 15_000;
/** Shortest time the brand splash stays on screen, so it does not flash. */
export const SPLASH_MIN_MS = 600;
