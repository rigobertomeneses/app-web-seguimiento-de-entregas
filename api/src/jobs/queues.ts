// Queue names and settings (ADR 0002). pg-boss 12 needs every queue created before send() or work().
import type { Queue } from 'pg-boss';

export const QUEUES = {
  assignOrder: 'assign-order',
  driverHeartbeat: 'driver-heartbeat',
  notify: 'notify',
} as const;

export type QueueSettings = Omit<Queue, 'name'>;

export const queueSettings: Record<(typeof QUEUES)[keyof typeof QUEUES], QueueSettings> = {
  // `exclusive`: one queued-or-active job per singletonKey (the order id), so two clicks start one search.
  'assign-order': { policy: 'exclusive', retryLimit: 3, retryDelay: 2, retryBackoff: true, expireInSeconds: 60 },
  // `stately`: at most one waiting and one running; a slow pass makes the next ticks collapse instead of piling up.
  // No retries: the next tick, 15 s later, is the retry. Ticks are kept one hour (5 760 a day otherwise).
  'driver-heartbeat': {
    policy: 'stately', retryLimit: 0, expireInSeconds: 30, retentionSeconds: 60, deleteAfterSeconds: 3_600,
  },
  notify: { policy: 'standard', retryLimit: 5, retryDelay: 5, retryBackoff: true, expireInSeconds: 60 },
};

/** Every 15 s; pg-boss 12.40+ sends one job per occurrence of a cron with a seconds field when precision is `second`. */
export const HEARTBEAT_CRON = '*/15 * * * * *';
