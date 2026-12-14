// Reads the location while the app is open and the driver is on shift (ADR 0006: foreground only). The GPS is
// watched continuously and sampled every POSITION_INTERVAL_MS: a driver standing still still sends a position per
// interval, which keeps them «online» for the dispatcher.
import { POSITION_INTERVAL_MS } from '@faro/contracts';
import * as Location from 'expo-location';
import type { AddResult } from './outbox';
import type { OutboxStore } from './outboxStore';
import { toReading, type Fix } from './reading';

export interface TrackerHooks {
  getStore: () => OutboxStore | null;
  onQueued: (result: AddResult, size: number) => void;
  onError: (reason: string) => void;
  flush: () => void;
}

export class PositionTracker {
  private subscription: Location.LocationSubscription | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private latest: Fix | null = null;

  constructor(private readonly hooks: TrackerHooks) {}

  get running(): boolean {
    return this.timer !== null;
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.timer = setInterval(() => void this.tick(), POSITION_INTERVAL_MS);
    try {
      this.subscription = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 1_000, distanceInterval: 0 },
        (fix) => {
          this.latest = fix;
        },
        (reason) => this.hooks.onError(reason),
      );
      if (!this.running) this.stopWatching(); // stop() ran while the watch was starting
    } catch (err) {
      this.stop();
      throw err;
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stopWatching();
    this.latest = null;
  }

  private stopWatching(): void {
    this.subscription?.remove();
    this.subscription = null;
  }

  private async tick(): Promise<void> {
    const store = this.hooks.getStore();
    if (!this.latest || !store) return;
    const reading = toReading(this.latest, new Date());
    if (!reading) return;
    try {
      const result = await store.add(reading);
      this.hooks.onQueued(result, await store.size());
      this.hooks.flush();
    } catch {
      this.hooks.onError('storage_failed');
    }
  }
}
