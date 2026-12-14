// Outbox of positions (ADR 0007, flows §3 and §5). Pure functions over { nextSeq, queue }: no screen, no storage.
// - Every reading gets the next seq; the counter only moves forward and is kept with the queue.
// - The queue is ordered by seq (positions are appended in order) and capped: past the cap the oldest go.
// - An ack removes only what it confirmed: everything up to its lastSeq.
import { MAX_POSITIONS_PER_BATCH, OUTBOX_LIMIT, type Position } from '@faro/contracts';

export type Reading = Omit<Position, 'seq'>;

export interface OutboxState {
  /** The seq the next reading will get. Never goes back. */
  nextSeq: number;
  /** Positions not yet confirmed by the API, in seq order. */
  queue: Position[];
}

export const emptyOutbox: OutboxState = { nextSeq: 1, queue: [] };

export interface AddResult {
  state: OutboxState;
  position: Position;
  /** Oldest positions discarded to keep the queue under the cap. */
  dropped: Position[];
}

export function addReading(state: OutboxState, reading: Reading, limit: number = OUTBOX_LIMIT): AddResult {
  const position: Position = { ...reading, seq: state.nextSeq };
  const queue = [...state.queue, position];
  const excess = Math.max(0, queue.length - Math.max(1, limit));
  return {
    state: { nextSeq: state.nextSeq + 1, queue: excess ? queue.slice(excess) : queue },
    position,
    dropped: excess ? queue.slice(0, excess) : [],
  };
}

/** The next batch to send: the oldest positions, at most `max` (the contract allows 1 to 500). */
export function takeBatch(queue: readonly Position[], max: number = MAX_POSITIONS_PER_BATCH): Position[] {
  return queue.slice(0, Math.min(Math.max(1, max), MAX_POSITIONS_PER_BATCH));
}

/** Removes what the ack confirmed: every position with seq up to lastSeq. Later ones stay. */
export function acknowledge(queue: readonly Position[], lastSeq: number): Position[] {
  return queue.filter((p) => p.seq > lastSeq);
}

/**
 * The API knows the highest seq it stored for this driver (state:sync's lastSeq). If the app lost its counter
 * (reinstalled, data cleared), it continues after that number instead of repeating numbers the API already has.
 */
export function raiseNextSeq(state: OutboxState, serverLastSeq: number): OutboxState {
  return serverLastSeq >= state.nextSeq ? { ...state, nextSeq: serverLastSeq + 1 } : state;
}

/**
 * Rebuilds the state from what storage returned. Damaged or missing values never make the counter go back: it
 * is at least one more than the highest seq in the queue.
 */
export function parseOutbox(rawNextSeq: string | null, rawQueue: string | null): OutboxState {
  let queue: Position[] = [];
  if (rawQueue) {
    try {
      const parsed: unknown = JSON.parse(rawQueue);
      if (Array.isArray(parsed)) {
        queue = parsed
          .filter((p): p is Position => typeof p === 'object' && p !== null && Number.isInteger((p as Position).seq) && (p as Position).seq > 0)
          .sort((a, b) => a.seq - b.seq);
      }
    } catch {
      queue = [];
    }
  }
  const stored = Number(rawNextSeq);
  const fromQueue = queue.length ? queue[queue.length - 1].seq + 1 : 1;
  const nextSeq = Number.isInteger(stored) && stored > 0 ? Math.max(stored, fromQueue) : fromQueue;
  return { nextSeq, queue };
}

export function serializeOutbox(state: OutboxState): { nextSeq: string; queue: string } {
  return { nextSeq: String(state.nextSeq), queue: JSON.stringify(state.queue) };
}
