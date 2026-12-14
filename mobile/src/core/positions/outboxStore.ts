// The outbox persisted through a KeyValueStore. One store per driver: seq is per driver in the API, and a queue
// never travels with another account's token. Every operation runs in order (a small promise chain), so a reading
// and an ack never overwrite each other's write.
import type { Position } from '@faro/contracts';
import { OUTBOX_LIMIT } from '@faro/contracts';
import type { KeyValueStore } from '../storage/keyValue';
import {
  acknowledge,
  addReading,
  parseOutbox,
  raiseNextSeq,
  serializeOutbox,
  takeBatch,
  type AddResult,
  type OutboxState,
  type Reading,
} from './outbox';

export function outboxKeys(driverId: number) {
  return { nextSeq: `faro.outbox.${driverId}.nextSeq`, queue: `faro.outbox.${driverId}.queue` };
}

export class OutboxStore {
  private state: OutboxState | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private readonly keys: { nextSeq: string; queue: string };

  constructor(
    private readonly kv: KeyValueStore,
    readonly driverId: number,
    private readonly limit: number = OUTBOX_LIMIT,
  ) {
    this.keys = outboxKeys(driverId);
  }

  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.chain.then(task);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async current(): Promise<OutboxState> {
    if (!this.state) {
      const raw = await this.kv.getMany([this.keys.nextSeq, this.keys.queue]);
      this.state = parseOutbox(raw[this.keys.nextSeq] ?? null, raw[this.keys.queue] ?? null);
    }
    return this.state;
  }

  /** Persists first and only then takes the new state as current: a failed write never consumes a number twice. */
  private async commit(next: OutboxState): Promise<void> {
    const s = serializeOutbox(next);
    await this.kv.setMany({ [this.keys.nextSeq]: s.nextSeq, [this.keys.queue]: s.queue });
    this.state = next;
  }

  load(): Promise<OutboxState> {
    return this.run(() => this.current());
  }

  /** Numbers the reading, queues it and returns the position and whatever the cap discarded. */
  add(reading: Reading): Promise<AddResult> {
    return this.run(async () => {
      const result = addReading(await this.current(), reading, this.limit);
      await this.commit(result.state);
      return result;
    });
  }

  peekBatch(max?: number): Promise<Position[]> {
    return this.run(async () => takeBatch((await this.current()).queue, max));
  }

  /** Removes everything up to lastSeq; returns how many positions left the queue. */
  acknowledge(lastSeq: number): Promise<number> {
    return this.run(async () => {
      const state = await this.current();
      const queue = acknowledge(state.queue, lastSeq);
      const removed = state.queue.length - queue.length;
      if (removed > 0) await this.commit({ ...state, queue });
      return removed;
    });
  }

  raiseNextSeq(serverLastSeq: number): Promise<number> {
    return this.run(async () => {
      const state = await this.current();
      const next = raiseNextSeq(state, serverLastSeq);
      if (next !== state) await this.commit(next);
      return next.nextSeq;
    });
  }

  size(): Promise<number> {
    return this.run(async () => (await this.current()).queue.length);
  }
}
