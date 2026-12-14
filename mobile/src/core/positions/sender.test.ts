import { describe, expect, it } from '@jest/globals';
import type { Position, PositionsAck } from '@faro/contracts';
import { MemoryKeyValueStore } from '../storage/keyValue';
import type { Reading } from './outbox';
import { OutboxStore } from './outboxStore';
import { BatchRejected, Flusher, flushOutbox, TransportNotReady, type PositionsTransport } from './sender';

const reading = (i: number): Reading => ({
  lat: -34.59,
  lng: -58.43 + i / 1e5,
  heading: 90,
  speedMps: 4,
  accuracyM: 5,
  recordedAt: new Date(Date.UTC(2026, 11, 14, 17, 0, 0, i)).toISOString(),
});

async function storeWith(n: number): Promise<OutboxStore> {
  const store = new OutboxStore(new MemoryKeyValueStore(), 3);
  for (let i = 0; i < n; i++) await store.add(reading(i));
  return store;
}

/** Behaves like the API: stores each seq once, counts repeats as duplicates, acks the highest seq of the batch. */
class FakeApi implements PositionsTransport {
  stored = new Map<number, Position>();
  batches: number[][] = [];

  async send(batch: Position[]): Promise<PositionsAck> {
    this.batches.push(batch.map((p) => p.seq));
    let accepted = 0;
    for (const p of batch) {
      if (!this.stored.has(p.seq)) {
        this.stored.set(p.seq, p);
        accepted += 1;
      }
    }
    return { accepted, duplicates: batch.length - accepted, lastSeq: Math.max(...batch.map((p) => p.seq)) };
  }
}

describe('flushOutbox', () => {
  it('sends a backlog in batches of up to 500, in seq order', async () => {
    const store = await storeWith(1_201);
    const api = new FakeApi();
    const r = await flushOutbox(store, api);
    expect(api.batches.map((b) => b.length)).toEqual([500, 500, 201]);
    expect(api.batches[0][0]).toBe(1);
    expect(api.batches[2][200]).toBe(1_201);
    expect(r).toMatchObject({ accepted: 1_201, duplicates: 0, batches: 3, remaining: 0, error: null });
  });

  it('removes only up to the lastSeq of the ack', async () => {
    const store = await storeWith(10);
    const partial: PositionsTransport = { send: async () => ({ accepted: 6, duplicates: 0, lastSeq: 6 }) };
    // The first pass removes 1..6; the second sees 7..10 again, the same ack confirms nothing and the loop stops.
    const r = await flushOutbox(store, partial);
    expect(r.error).toBe('no_progress');
    expect((await store.peekBatch()).map((p) => p.seq)).toEqual([7, 8, 9, 10]);
  });

  it('keeps the queue when the send fails, and resending is idempotent', async () => {
    const store = await storeWith(5);
    const api = new FakeApi();
    // The API stored the batch but the ack was lost (timeout): the app cannot know, so it keeps the queue.
    const lostAck: PositionsTransport = {
      send: async (b) => {
        await api.send(b);
        throw new Error('ack timeout');
      },
    };
    const first = await flushOutbox(store, lostAck);
    expect(first).toMatchObject({ error: 'send_failed', remaining: 5 });

    const second = await flushOutbox(store, api);
    expect(second).toMatchObject({ accepted: 0, duplicates: 5, remaining: 0 });
    expect([...api.stored.keys()]).toEqual([1, 2, 3, 4, 5]);
  });

  it('keeps the queue when the transport is not ready', async () => {
    const store = await storeWith(2);
    const r = await flushOutbox(store, { send: async () => { throw new TransportNotReady(); } });
    expect(r).toMatchObject({ error: 'transport_not_ready', remaining: 2 });
  });

  it('keeps the queue on a retryable API error', async () => {
    const store = await storeWith(2);
    const r = await flushOutbox(store, { send: async () => { throw new BatchRejected('service_unavailable'); } });
    expect(r).toMatchObject({ error: 'service_unavailable', remaining: 2 });
  });

  it('discards a batch the API can never accept and goes on with the rest', async () => {
    const store = await storeWith(3);
    let calls = 0;
    const r = await flushOutbox(store, {
      send: async () => {
        calls += 1;
        throw new BatchRejected('driver_off_shift');
      },
    }, 2);
    expect(calls).toBe(2);
    expect(r).toMatchObject({ discarded: 3, remaining: 0, error: null });
  });
});

describe('Flusher', () => {
  it('runs one flush at a time and does one more pass when asked during a flush', async () => {
    const store = await storeWith(2);
    const api = new FakeApi();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const slow: PositionsTransport = { send: async (b) => { await gate; return api.send(b); } };
    const flusher = new Flusher(() => store, slow);

    const a = flusher.flush();
    await store.add(reading(9));
    const b = flusher.flush();
    expect(b).toBe(a);
    release();
    await a;
    expect(api.batches).toEqual([[1, 2], [3]]);
    expect(await store.size()).toBe(0);
  });
});
