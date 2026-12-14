// Wires the pieces that live outside React: session, socket, outbox, tracker. Screens call the functions exported
// here; state they need to show goes through Redux.
import { errorCodes, type ErrorCode, type LoginRequest, type Position } from '@faro/contracts';
import * as Location from 'expo-location';
import { setAccessToken, setRequestLanguage, setUnauthorizedHandler } from './api/client';
import { api } from './api/endpoints';
import { AppFailure, toFailure } from './api/errors';
import { i18n } from './i18n';
import { OutboxStore } from './positions/outboxStore';
import { BatchRejected, Flusher, type FlushResult } from './positions/sender';
import { PositionTracker } from './positions/tracker';
import { RealtimeClient } from './realtime/realtime';
import { asyncKeyValueStore } from './storage/asyncStorage';
import { loadPreferences, savePreferences, type Preferences } from './storage/preferences';
import { clearSession, isExpired, loadSession, saveProfile, saveSession } from './storage/secureSession';
import { actions, store } from './store';
import { loadDay } from '../features/deliveries/actions';

let outbox: OutboxStore | null = null;
/** Set when the queue had positions waiting while the socket was down: the next empty flush reports a recovery. */
let backlogPending = false;

const isApiCode = (c: string): c is ErrorCode => (errorCodes as readonly string[]).includes(c);

async function restPositions(positions: Position[]) {
  try {
    return await api.postPositions(positions);
  } catch (err) {
    const failure = toFailure(err);
    if (isApiCode(failure.code)) throw new BatchRejected(failure.code);
    throw failure;
  }
}

const realtime = new RealtimeClient({
  onStatus: (status) => {
    store.dispatch(actions.connection.socketStatus(status));
    if (status !== 'online' && store.getState().shift.queued > 0) backlogPending = true;
  },
  onSynced: (answer) => {
    store.dispatch(actions.driver.synced({ driver: answer.driver, orders: answer.orders }));
    store.dispatch(actions.connection.syncDone({ at: new Date().toISOString(), lastSeq: answer.lastSeq }));
    void afterSync(answer.lastSeq, answer.driver.onShift);
    void loadDay(); // what changed while the socket was away (a delivery finished, a new assignment)
  },
  onOrder: (order) => store.dispatch(actions.driver.orderChanged(order)),
  onOrderRemoved: (order) => {
    store.dispatch(actions.driver.orderRemoved(order.id));
    void loadDay(); // the day list must forget it too
  },
  onUnauthenticated: () => void signOut('session_expired'),
});

const flusher = new Flusher(
  () => outbox,
  { send: (batch) => realtime.sendPositions(batch, restPositions) },
  (r: FlushResult) => {
    if (r.remaining > 0 && r.error) backlogPending = true;
    const sentSomething = r.batches > 0;
    store.dispatch(actions.shift.flushed({
      remaining: r.remaining,
      accepted: r.accepted,
      duplicates: r.duplicates,
      discarded: r.discarded,
      lastAckSeq: r.lastAckSeq,
      backlog: backlogPending && sentSomething && r.remaining === 0,
    }));
    if (r.remaining === 0 && sentSomething) backlogPending = false;
  },
);

const tracker = new PositionTracker({
  getStore: () => outbox,
  onQueued: (result, size) => {
    store.dispatch(actions.shift.queued({ seq: result.position.seq, size, dropped: result.dropped.length }));
    const { lat, lng, heading } = result.position;
    store.dispatch(actions.shift.positionRead({ lat, lng, heading }));
    if (result.dropped.length) console.warn(`outbox full: dropped ${result.dropped.length} oldest position(s)`);
    if (!store.getState().connection.synced) backlogPending = true;
  },
  onError: (reason) => console.warn(`location: ${reason}`),
  flush: () => void flusher.flush(),
});

/** On every sync: continue the numbering after the API's lastSeq, resume tracking if on shift, then send the queue. */
async function afterSync(serverLastSeq: number, onShift: boolean): Promise<void> {
  if (outbox) {
    await outbox.raiseNextSeq(serverLastSeq);
    store.dispatch(actions.shift.queued({ seq: store.getState().shift.lastQueuedSeq ?? 0, size: await outbox.size(), dropped: 0 }));
  }
  if (onShift && !tracker.running) {
    const permission = await Location.getForegroundPermissionsAsync();
    if (permission.granted) await startTracking();
  } else if (!onShift && tracker.running) {
    stopTracking();
  }
  void flusher.flush();
}

async function startTracking(): Promise<void> {
  await tracker.start();
  store.dispatch(actions.shift.tracking(true));
}

function stopTracking(): void {
  tracker.stop();
  store.dispatch(actions.shift.tracking(false));
}

function openSession(token: string, driverId: number | null): void {
  setAccessToken(token);
  outbox = driverId ? new OutboxStore(asyncKeyValueStore, driverId) : null;
  if (outbox) {
    void outbox.size().then((size) => store.dispatch(actions.shift.queued({ seq: 0, size, dropped: 0 })));
  }
  realtime.connect(token);
}

// ---- public API -------------------------------------------------------------------------------------------

/** Loads preferences and the stored session. Runs while the splash is on screen. */
export async function bootstrap(): Promise<void> {
  setUnauthorizedHandler(() => void signOut('session_expired'));
  const prefs = await loadPreferences(asyncKeyValueStore).catch(() => store.getState().preferences);
  await applyPreferences(prefs, false);

  const saved = await loadSession();
  if (!saved || isExpired(saved.token) || saved.profile.user.role !== 'driver') {
    if (saved) await clearSession();
    store.dispatch(actions.session.signedOut(saved ? 'session_expired' : null));
    return;
  }
  store.dispatch(actions.driver.driverLoaded(saved.profile.driver));
  store.dispatch(actions.session.signedIn(saved.profile.user));
  openSession(saved.token.accessToken, saved.profile.driver?.id ?? null);
  // Refresh the profile in the background; a 401 here ends the session through the interceptor.
  api.me()
    .then((me) => {
      store.dispatch(actions.driver.driverLoaded(me.driver));
      return saveProfile(me);
    })
    .catch(() => undefined);
}

export async function signIn(body: LoginRequest): Promise<void> {
  const res = await api.login(body);
  if (res.user.role !== 'driver' || !res.driver) throw new AppFailure('driver_only');
  await saveSession({ accessToken: res.accessToken, expiresAt: res.expiresAt }, { user: res.user, driver: res.driver });
  store.dispatch(actions.shift.reset());
  store.dispatch(actions.driver.driverLoaded(res.driver));
  store.dispatch(actions.session.signedIn(res.user));
  openSession(res.accessToken, res.driver.id);
}

/** Ends the session on this device. The outbox stays stored for the driver's next login. */
export async function signOut(reason: 'session_expired' | null = null): Promise<void> {
  if (store.getState().session.status === 'signedOut') return;
  stopTracking();
  realtime.disconnect();
  setAccessToken(null);
  outbox = null;
  backlogPending = false;
  await clearSession();
  store.dispatch(actions.shift.reset());
  store.dispatch(actions.connection.reset());
  store.dispatch(actions.driver.cleared());
  store.dispatch(actions.day.cleared());
  store.dispatch(actions.session.signedOut(reason));
}

/** «Iniciar turno». The permission was already granted through the permission context. */
export async function startShift(): Promise<void> {
  store.dispatch(actions.shift.pending('start'));
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) throw new AppFailure('location_denied');
    const driver = await api.setShift(true);
    store.dispatch(actions.driver.driverLoaded(driver));
    await startTracking();
    store.dispatch(actions.shift.pending(null));
  } catch (err) {
    const f = toFailure(err);
    store.dispatch(actions.shift.failed({ code: f.code, details: f.details }));
  }
}

/**
 * «Terminar turno». The queue is sent first (best effort), because the API refuses positions once the shift is
 * over. With an active order the API answers 409 invalid_transition and the shift goes on.
 */
export async function endShift(): Promise<void> {
  store.dispatch(actions.shift.pending('end'));
  const wasTracking = tracker.running;
  stopTracking(); // no new readings between the last flush and the end of the shift
  try {
    await flusher.flush();
    const driver = await api.setShift(false);
    store.dispatch(actions.driver.driverLoaded(driver));
    store.dispatch(actions.shift.pending(null));
  } catch (err) {
    const f = toFailure(err);
    store.dispatch(actions.shift.failed({ code: f.code, details: f.details }));
    if (wasTracking) await startTracking().catch(() => undefined); // still on shift: keep sharing the location
  }
}

export async function applyPreferences(prefs: Preferences, persist = true): Promise<void> {
  store.dispatch(actions.preferences.preferencesLoaded(prefs));
  setRequestLanguage(prefs.language);
  if (i18n.language !== prefs.language) await i18n.changeLanguage(prefs.language);
  if (persist) await savePreferences(asyncKeyValueStore, prefs);
}
