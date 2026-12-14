// Redux state of the app core. Screens of later tasks add their own slices next to these.
import type { Driver, Order, User } from '@faro/contracts';
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { ClientErrorCode } from '../api/errors';
import { defaultPreferences, type Preferences } from '../storage/preferences';

// ---- session ------------------------------------------------------------------------------------------------
export type SessionStatus = 'loading' | 'signedOut' | 'signedIn';
interface SessionState {
  status: SessionStatus;
  user: User | null;
  /** Why the last session ended, shown once on the login screen. */
  notice: 'session_expired' | null;
}
const sessionInitial: SessionState = { status: 'loading', user: null, notice: null };

export const sessionSlice = createSlice({
  name: 'session',
  initialState: sessionInitial,
  reducers: {
    signedIn(state, action: PayloadAction<User>) {
      state.status = 'signedIn';
      state.user = action.payload;
      state.notice = null;
    },
    signedOut(state, action: PayloadAction<'session_expired' | null>) {
      state.status = 'signedOut';
      state.user = null;
      state.notice = action.payload;
    },
    noticeSeen(state) {
      state.notice = null;
    },
  },
});

// ---- driver (profile and orders as the API last reported them) -------------------------------------------------
interface DriverState {
  driver: Driver | null;
  orders: Order[];
}
const driverInitial: DriverState = { driver: null, orders: [] };

export const driverSlice = createSlice({
  name: 'driver',
  initialState: driverInitial,
  reducers: {
    driverLoaded(state, action: PayloadAction<Driver | null>) {
      state.driver = action.payload;
    },
    /** state:sync replaces the state; it is never merged with what the app had (ADR 0007). */
    synced(state, action: PayloadAction<{ driver: Driver; orders: Order[] }>) {
      state.driver = action.payload.driver;
      state.orders = action.payload.orders;
    },
    orderChanged(state, action: PayloadAction<Order>) {
      const i = state.orders.findIndex((o) => o.id === action.payload.id);
      if (i >= 0) state.orders[i] = action.payload;
      else state.orders.push(action.payload);
    },
    orderRemoved(state, action: PayloadAction<number>) {
      state.orders = state.orders.filter((o) => o.id !== action.payload);
    },
    cleared() {
      return driverInitial;
    },
  },
});

// ---- connection ---------------------------------------------------------------------------------------------
export type SocketStatus = 'idle' | 'connecting' | 'online' | 'offline';
interface ConnectionState {
  socket: SocketStatus;
  /** True once state:sync answered on the current connection. */
  synced: boolean;
  lastSyncAt: string | null;
  /** Highest seq the API had stored for this driver at the last sync. */
  serverLastSeq: number | null;
}
const connectionInitial: ConnectionState = { socket: 'idle', synced: false, lastSyncAt: null, serverLastSeq: null };

export const connectionSlice = createSlice({
  name: 'connection',
  initialState: connectionInitial,
  reducers: {
    socketStatus(state, action: PayloadAction<SocketStatus>) {
      state.socket = action.payload;
      if (action.payload !== 'online') state.synced = false;
    },
    syncDone(state, action: PayloadAction<{ at: string; lastSeq: number }>) {
      state.synced = true;
      state.lastSyncAt = action.payload.at;
      state.serverLastSeq = action.payload.lastSeq;
    },
    reset() {
      return connectionInitial;
    },
  },
});

// ---- shift and outbox ---------------------------------------------------------------------------------------
interface ShiftState {
  pending: 'start' | 'end' | null;
  error: { code: ClientErrorCode; details?: Record<string, unknown> } | null;
  tracking: boolean;
  queued: number;
  lastQueuedSeq: number | null;
  /** Highest seq confirmed by an ack in this session. */
  lastAckSeq: number | null;
  /** Positions the cap discarded (offline too long) and the API refused for good, in this session. */
  droppedByCap: number;
  discarded: number;
  /** Set when a backlog left the queue after an outage: «Se enviaron N posiciones, sin duplicados». */
  recovered: { sent: number; duplicates: number; at: string } | null;
}
const shiftInitial: ShiftState = {
  pending: null,
  error: null,
  tracking: false,
  queued: 0,
  lastQueuedSeq: null,
  lastAckSeq: null,
  droppedByCap: 0,
  discarded: 0,
  recovered: null,
};

export const shiftSlice = createSlice({
  name: 'shift',
  initialState: shiftInitial,
  reducers: {
    pending(state, action: PayloadAction<'start' | 'end' | null>) {
      state.pending = action.payload;
      if (action.payload) state.error = null;
    },
    failed(state, action: PayloadAction<ShiftState['error']>) {
      state.pending = null;
      state.error = action.payload;
    },
    errorSeen(state) {
      state.error = null;
    },
    tracking(state, action: PayloadAction<boolean>) {
      state.tracking = action.payload;
    },
    queued(state, action: PayloadAction<{ seq: number; size: number; dropped: number }>) {
      state.lastQueuedSeq = action.payload.seq;
      state.queued = action.payload.size;
      state.droppedByCap += action.payload.dropped;
    },
    flushed(state, action: PayloadAction<{ remaining: number; accepted: number; duplicates: number; discarded: number; lastAckSeq: number | null; backlog: boolean }>) {
      const p = action.payload;
      state.queued = p.remaining;
      state.discarded += p.discarded;
      if (p.lastAckSeq !== null) state.lastAckSeq = Math.max(state.lastAckSeq ?? 0, p.lastAckSeq);
      if (p.backlog && p.remaining === 0) {
        state.recovered = { sent: p.accepted + p.duplicates, duplicates: p.duplicates, at: new Date().toISOString() };
      }
    },
    recoveredSeen(state) {
      state.recovered = null;
    },
    reset() {
      return shiftInitial;
    },
  },
});

// ---- preferences --------------------------------------------------------------------------------------------
export const preferencesSlice = createSlice({
  name: 'preferences',
  initialState: defaultPreferences as Preferences,
  reducers: {
    preferencesLoaded(_state, action: PayloadAction<Preferences>) {
      return action.payload;
    },
  },
});

export const actions = {
  session: sessionSlice.actions,
  driver: driverSlice.actions,
  connection: connectionSlice.actions,
  shift: shiftSlice.actions,
  preferences: preferencesSlice.actions,
};
