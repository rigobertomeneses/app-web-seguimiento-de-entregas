// The access token lives in the device's secure storage (flows §1); the user shown offline lives in AsyncStorage,
// because it is not a secret and secure storage is meant for small values.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Driver, User } from '@faro/contracts';
import * as SecureStore from 'expo-secure-store';

const TOKEN_KEY = 'faro.session.token';
const PROFILE_KEY = 'faro.session.profile';

export interface StoredToken {
  accessToken: string;
  expiresAt: string;
}

export interface StoredProfile {
  user: User;
  driver: Driver | null;
}

export async function saveSession(token: StoredToken, profile: StoredProfile): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, JSON.stringify(token));
  await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

export async function saveProfile(profile: StoredProfile): Promise<void> {
  await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

export async function loadSession(): Promise<{ token: StoredToken; profile: StoredProfile } | null> {
  try {
    const [rawToken, rawProfile] = await Promise.all([SecureStore.getItemAsync(TOKEN_KEY), AsyncStorage.getItem(PROFILE_KEY)]);
    if (!rawToken || !rawProfile) return null;
    return { token: JSON.parse(rawToken) as StoredToken, profile: JSON.parse(rawProfile) as StoredProfile };
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  await Promise.allSettled([SecureStore.deleteItemAsync(TOKEN_KEY), AsyncStorage.removeItem(PROFILE_KEY)]);
}

/** A token past its expiry (with a minute of margin for the clock) is not worth trying. */
export function isExpired(token: StoredToken, now = Date.now()): boolean {
  const at = Date.parse(token.expiresAt);
  return Number.isNaN(at) || at - 60_000 <= now;
}
