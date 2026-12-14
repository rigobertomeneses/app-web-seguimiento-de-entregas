// The panel keeps its token in sessionStorage: gone when the tab closes (docs/flows.md § 1).
import type { User } from '@faro/contracts';

export interface Session {
  accessToken: string;
  expiresAt: string;
  user: User;
}

const KEY = 'faro.session';

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readSession(now: number = Date.now()): Session | null {
  const raw = storage()?.getItem(KEY);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Session;
    if (!s.accessToken || !s.user || Date.parse(s.expiresAt) <= now) {
      clearSession();
      return null;
    }
    return s;
  } catch {
    clearSession();
    return null;
  }
}

export function saveSession(s: Session): void {
  storage()?.setItem(KEY, JSON.stringify(s));
}

export function clearSession(): void {
  storage()?.removeItem(KEY);
}

/** Only these roles may use the dispatch panel. */
export function canDispatch(user: Pick<User, 'role'>): boolean {
  return user.role === 'admin' || user.role === 'dispatcher';
}

const EXPIRED_KEY = 'faro.expired';

/** Leaves a note for the login screen: «the session expired». */
export function markExpired(): void {
  clearSession();
  storage()?.setItem(EXPIRED_KEY, '1');
}

/** Reads and clears the note left by markExpired(). */
export function takeExpiredNotice(): boolean {
  const s = storage();
  const had = s?.getItem(EXPIRED_KEY) === '1';
  s?.removeItem(EXPIRED_KEY);
  return had;
}
