// Latency from a position being recorded on the phone to the panel receiving it (RQ-9), as a rolling p95.

export class LatencyWindow {
  private samples: number[] = [];

  constructor(private readonly size = 200) {}

  /** Adds one sample in ms; negative values (clock skew) and non-numbers are ignored. */
  add(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    this.samples.push(ms);
    if (this.samples.length > this.size) this.samples.shift();
  }

  get count(): number {
    return this.samples.length;
  }

  /** Nearest-rank p95 in whole ms; null without samples. */
  p95(): number | null {
    return percentile(this.samples, 95);
  }
}

export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return Math.round(sorted[Math.min(sorted.length, Math.max(1, rank)) - 1]!);
}
