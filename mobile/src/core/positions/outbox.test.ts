import { describe, expect, it, jest } from '@jest/globals';
import { MAX_POSITIONS_PER_BATCH, OUTBOX_LIMIT } from '@faro/contracts';
import { MemoryKeyValueStore } from '../storage/keyValue';
import { acknowledge, addReading, emptyOutbox, parseOutbox, raiseNextSeq, takeBatch, type OutboxState, type Reading } from './outbox';
import { OutboxStore } from './outboxStore';

const reading = (i = 0): Reading => ({
  lat: -34.59 + i / 1e5,
  lng: -58.43,
  heading: null,
  speedMps: null,
  accuracyM: 5,
  recordedAt: new Date(Date.UTC(2026, 11, 14, 17, 0, i)).toISOString(),
});

function fill(n: number, limit = OUTBOX_LIMIT): OutboxState {
  let state = emptyOutbox;
  for (let i = 0; i < n; i++) state = addReading(state, reading(i), limit).state;
  return state;
}

describe('addReading', () => {
  it('numbers readings from 1, one more each time', () => {
    const state = fill(3);
    expect(state.queue.map((p) => p.seq)).toEqual([1, 2, 3]);
    expect(state.nextSeq).toBe(4);
  });

  it('drops the oldest positions past the cap and keeps numbering forward', () => {
    let state = fill(5, 5);
    const r = addReading(state, reading(9), 5);
    state = r.state;
    expect(r.dropped.map((p) => p.seq)).toEqual([1]);
    expect(state.queue.map((p) => p.seq)).toEqual([2, 3, 4, 5, 6]);
    expect(state.nextSeq).toBe(7);
  });

  it('caps at OUTBOX_LIMIT by default', () => {
    const state = fill(OUTBOX_LIMIT + 3);
    expect(state.queue).toHaveLength(OUTBOX_LIMIT);
    expect(state.queue[0].seq).toBe(4);
    expect(state.queue[state.queue.length - 1].seq).toBe(OUTBOX_LIMIT + 3);
  });
});

describe('acknowledge', () => {
  it('removes only up to lastSeq', () => {
    const { queue } = fill(10);
    expect(acknowledge(queue, 6).map((p) => p.seq)).toEqual([7, 8, 9, 10]);
  });

  it('keeps everything when lastSeq is older than the queue', () => {
    const { queue } = fill(3);
    expect(acknowledge(queue, 0)).toHaveLength(3);
  });
});

describe('takeBatch', () => {
  it('returns at most 500, oldest first', () => {
    const { queue } = fill(1_234);
    const batch = takeBatch(queue);
    expect(batch).toHaveLength(MAX_POSITIONS_PER_BATCH);
    expect(batch[0].seq).toBe(1);
    expect(batch[batch.length - 1].seq).toBe(500);
  });

  it('never goes over the contract limit even if asked to', () => {
    expect(takeBatch(fill(700).queue, 10_000)).toHaveLength(MAX_POSITIONS_PER_BATCH);
  });
});

describe('raiseNextSeq', () => {
  it('continues after the highest seq the API stored', () => {
    expect(raiseNextSeq({ nextSeq: 1, queue: [] }, 40).nextSeq).toBe(41);
  });

  it('never moves the counter back', () => {
    const state = { nextSeq: 90, queue: [] };
    expect(raiseNextSeq(state, 40)).toBe(state);
  });
});

describe('parseOutbox', () => {
  it('rebuilds the counter from the queue when the stored counter is missing or behind', () => {
    const { queue } = fill(4);
    expect(parseOutbox(null, JSON.stringify(queue)).nextSeq).toBe(5);
    expect(parseOutbox('2', JSON.stringify(queue)).nextSeq).toBe(5);
  });

  it('survives damaged storage', () => {
    expect(parseOutbox('abc', '{not json')).toEqual({ nextSeq: 1, queue: [] });
  });
});

describe('OutboxStore', () => {
  it('does not repeat a seq after a restart', async () => {
    const kv = new MemoryKeyValueStore();
    const first = new OutboxStore(kv, 7);
    await first.add(reading(1));
    await first.add(reading(2));
    await first.acknowledge(2); // both sent: the queue is empty, but the counter must not restart

    const afterRestart = new OutboxStore(new MemoryKeyValueStore(kv.snapshot()), 7);
    const { position } = await afterRestart.add(reading(3));
    expect(position.seq).toBe(3);
  });

  it('keeps the queue across a restart', async () => {
    const kv = new MemoryKeyValueStore();
    const first = new OutboxStore(kv, 7);
    for (let i = 0; i < 5; i++) await first.add(reading(i));
    await first.acknowledge(2);

    const afterRestart = new OutboxStore(new MemoryKeyValueStore(kv.snapshot()), 7);
    expect((await afterRestart.peekBatch()).map((p) => p.seq)).toEqual([3, 4, 5]);
  });

  it('keeps one counter per driver', async () => {
    const kv = new MemoryKeyValueStore();
    await new OutboxStore(kv, 1).add(reading());
    const other = await new OutboxStore(kv, 2).add(reading());
    expect(other.position.seq).toBe(1);
  });

  it('numbers concurrent readings without gaps or repeats', async () => {
    const store = new OutboxStore(new MemoryKeyValueStore(), 7);
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => store.add(reading(i))));
    expect(results.map((r) => r.position.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('does not consume a seq when the write fails', async () => {
    const kv = new MemoryKeyValueStore();
    const store = new OutboxStore(kv, 7);
    await store.add(reading(1));
    const setMany = jest.spyOn(kv, 'setMany').mockRejectedValueOnce(new Error('disk full'));
    await expect(store.add(reading(2))).rejects.toThrow('disk full');
    setMany.mockRestore();
    expect((await store.add(reading(3))).position.seq).toBe(2);
  });

  it('raises the counter after the API lastSeq', async () => {
    const store = new OutboxStore(new MemoryKeyValueStore(), 7);
    await store.raiseNextSeq(120);
    expect((await store.add(reading())).position.seq).toBe(121);
  });
});
