// The simulator's local queue, the same contract as the app's outbox (docs/flows.md §3, §5; ADR 0007): positions are
// numbered once, kept in seq order, sent in batches and removed only when an ack confirms them.
import { MAX_POSITIONS_PER_BATCH, type Position } from '@faro/contracts';

export class Outbox {
  private items: Position[] = [];
  private next: number;

  constructor(lastSeq = 0) {
    this.next = lastSeq + 1;
  }

  /** After a state:sync: never reuse a seq the server already has. */
  syncLastSeq(lastSeq: number): void {
    if (lastSeq + 1 > this.next) this.next = lastSeq + 1;
  }

  /** Numbers the reading with the next seq and queues it. */
  push(p: Omit<Position, 'seq'>): Position {
    const position = { ...p, seq: this.next++ };
    this.items.push(position);
    return position;
  }

  /** The oldest positions first, at most one batch. */
  batch(max = MAX_POSITIONS_PER_BATCH): Position[] {
    return this.items.slice(0, max);
  }

  /** Everything up to lastSeq is stored on the server. */
  confirm(lastSeq: number): number {
    const before = this.items.length;
    this.items = this.items.filter((p) => p.seq > lastSeq);
    return before - this.items.length;
  }

  get size(): number {
    return this.items.length;
  }

  get nextSeq(): number {
    return this.next;
  }
}
