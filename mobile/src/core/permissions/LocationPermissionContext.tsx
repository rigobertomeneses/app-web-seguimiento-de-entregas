// Foreground location permission as a context (ADR 0006): screens read the status and ask for it; nothing here
// asks for background location. The status is read again when the app comes back from the system settings.
import * as Location from 'expo-location';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Linking } from 'react-native';

export type PermissionStatus = 'unknown' | 'granted' | 'denied' | 'undetermined';

interface LocationPermission {
  status: PermissionStatus;
  /** False once the system will not show its dialog again: only the settings can change it. */
  canAskAgain: boolean;
  request: () => Promise<boolean>;
  refresh: () => Promise<PermissionStatus>;
  openSettings: () => Promise<void>;
}

const LocationPermissionContext = createContext<LocationPermission | null>(null);

function toStatus(r: Location.LocationPermissionResponse): PermissionStatus {
  if (r.granted) return 'granted';
  return r.status === Location.PermissionStatus.UNDETERMINED ? 'undetermined' : 'denied';
}

export function LocationPermissionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<PermissionStatus>('unknown');
  const [canAskAgain, setCanAskAgain] = useState(true);

  const apply = useCallback((r: Location.LocationPermissionResponse) => {
    const next = toStatus(r);
    setStatus(next);
    setCanAskAgain(r.canAskAgain);
    return next;
  }, []);

  const refresh = useCallback(async () => apply(await Location.getForegroundPermissionsAsync()), [apply]);

  const request = useCallback(async () => apply(await Location.requestForegroundPermissionsAsync()) === 'granted', [apply]);

  const openSettings = useCallback(() => Linking.openSettings(), []);

  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const value = useMemo(() => ({ status, canAskAgain, request, refresh, openSettings }), [status, canAskAgain, request, refresh, openSettings]);
  return <LocationPermissionContext.Provider value={value}>{children}</LocationPermissionContext.Provider>;
}

export function useLocationPermission(): LocationPermission {
  const ctx = useContext(LocationPermissionContext);
  if (!ctx) throw new Error('useLocationPermission must be used inside LocationPermissionProvider');
  return ctx;
}
