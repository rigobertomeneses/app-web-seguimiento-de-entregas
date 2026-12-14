// Small storage port so the outbox and the preferences are plain logic that tests run against memory.
export interface KeyValueStore {
  getMany(keys: string[]): Promise<Record<string, string | null>>;
  /** Writes every entry together: AsyncStorage's multiSet runs them in one transaction. */
  setMany(entries: Record<string, string>): Promise<void>;
  removeMany(keys: string[]): Promise<void>;
}

/** In-memory store for tests; `snapshot` survives a «restart» by building a new store from it. */
export class MemoryKeyValueStore implements KeyValueStore {
  private data: Map<string, string>;

  constructor(initial: Record<string, string> = {}) {
    this.data = new Map(Object.entries(initial));
  }

  async getMany(keys: string[]): Promise<Record<string, string | null>> {
    return Object.fromEntries(keys.map((k) => [k, this.data.get(k) ?? null]));
  }

  async setMany(entries: Record<string, string>): Promise<void> {
    for (const [k, v] of Object.entries(entries)) this.data.set(k, v);
  }

  async removeMany(keys: string[]): Promise<void> {
    for (const k of keys) this.data.delete(k);
  }

  snapshot(): Record<string, string> {
    return Object.fromEntries(this.data);
  }
}
