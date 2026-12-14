// Sends the outbox in batches, oldest first, one batch at a time (ADR 0007). Resending is safe: the API stores each
// (driver, seq) once and counts repeats as duplicates. The queue only shrinks by what an ack confirmed.
import { MAX_POSITIONS_PER_BATCH, type ErrorCode, type Position, type PositionsAck } from '@faro/contracts';
import type { OutboxStore } from './outboxStore';

export interface PositionsTransport {
  /** Resolves with the ack; throws BatchRejected when the API answered with an error code, anything else otherwise. */
  send(batch: Position[]): Promise<PositionsAck>;
}

/** The API answered the batch with { ok: false, code }. */
export class BatchRejected extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

/** The transport cannot send now (no socket synced yet, no fallback allowed): nothing was attempted. */
export class TransportNotReady extends Error {
  constructor() {
    super('transport_not_ready');
  }
}

/**
 * Codes after which the batch can never be accepted as it is. Keeping it would block every later position, so it is
 * discarded and counted: `driver_off_shift` (positions from a shift that already ended) and `validation_failed`
 * (readings are validated before entering the queue, so this means a damaged entry).
 */
const DISCARD_ON: readonly ErrorCode[] = ['driver_off_shift', 'validation_failed'];

export interface FlushResult {
  accepted: number;
  duplicates: number;
  /** Positions discarded because the API can never accept them. */
  discarded: number;
  batches: number;
  remaining: number;
  /** Highest seq an ack confirmed during this flush. */
  lastAckSeq: number | null;
  /** Why the flush stopped before emptying the queue, if it did. */
  error: string | null;
}

export async function flushOutbox(
  store: OutboxStore,
  transport: PositionsTransport,
  max: number = MAX_POSITIONS_PER_BATCH,
): Promise<FlushResult> {
  const result: FlushResult = { accepted: 0, duplicates: 0, discarded: 0, batches: 0, remaining: 0, lastAckSeq: null, error: null };
  for (;;) {
    const batch = await store.peekBatch(max);
    if (batch.length === 0) break;
    const lastInBatch = batch[batch.length - 1].seq;
    try {
      const ack = await transport.send(batch);
      result.batches += 1;
      result.accepted += ack.accepted;
      result.duplicates += ack.duplicates;
      result.lastAckSeq = Math.max(result.lastAckSeq ?? 0, ack.lastSeq);
      const removed = await store.acknowledge(ack.lastSeq);
      if (removed === 0) {
        // An ack that confirms nothing would make this loop resend the same batch forever.
        result.error = 'no_progress';
        break;
      }
    } catch (err) {
      if (err instanceof BatchRejected && DISCARD_ON.includes(err.code)) {
        result.discarded += await store.acknowledge(lastInBatch);
        continue;
      }
      result.error = err instanceof BatchRejected ? err.code : err instanceof TransportNotReady ? err.message : 'send_failed';
      break;
    }
  }
  result.remaining = await store.size();
  return result;
}

/**
 * Keeps a single flush running. A call while one runs asks for one more pass afterwards, so a reading queued during
 * a flush is not left waiting for the next tick.
 */
export class Flusher {
  private running: Promise<FlushResult> | null = null;
  private again = false;

  constructor(
    private readonly getStore: () => OutboxStore | null,
    private readonly transport: PositionsTransport,
    private readonly onResult: (r: FlushResult) => void = () => undefined,
  ) {}

  flush(): Promise<FlushResult | null> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    const store = this.getStore();
    if (!store) return Promise.resolve(null);
    this.running = (async () => {
      let last: FlushResult;
      do {
        this.again = false;
        last = await flushOutbox(store, this.transport);
        this.onResult(last);
      } while (this.again && last.error === null);
      return last;
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }
}
