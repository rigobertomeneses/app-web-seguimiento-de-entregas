// OWNER: T5. Builds the TrackingView of docs/api.md (what the public page may see, by state).
import type { TrackingView } from '@faro/contracts';
import type { Ctx } from '../context.js';

export async function buildTrackingView(_ctx: Ctx, _orderId: number): Promise<TrackingView | null> {
  throw new Error('not implemented yet (T5)');
}
