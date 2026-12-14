// pg-boss queues: assign-order, driver-heartbeat, notify (ADR 0002). The handlers live in their own modules as plain
// functions over ctx, so tests call them without a queue.
import type { Ctx } from '../context.js';
import { recordAssignmentFailed, runAssignOrder, type AssignOrderData } from './assign-order.js';
import { runDriverHeartbeat } from './driver-heartbeat.js';
import { runNotify, type NotifyData } from './notify.js';
import { HEARTBEAT_CRON, QUEUES, queueSettings } from './queues.js';

export { recordAssignmentFailed, runAssignOrder } from './assign-order.js';
export { runDriverHeartbeat } from './driver-heartbeat.js';
export { enqueueNotification, runNotify } from './notify.js';
export { QUEUES } from './queues.js';

/** Creates the queues (idempotent), registers the workers and the heartbeat schedule. */
export async function startJobs(ctx: Ctx): Promise<void> {
  const boss = ctx.boss;
  if (!boss) return;

  for (const [name, settings] of Object.entries(queueSettings)) {
    const existing = await boss.getQueue(name);
    if (!existing) {
      await boss.createQueue(name, settings);
      continue;
    }
    // createQueue ignores a queue that exists; updateQueue applies changed retry settings. A policy cannot change.
    const { policy, ...rest } = settings;
    if (policy && existing.policy !== policy) {
      throw new Error(`queue ${name} has policy ${existing.policy}, expected ${policy}: delete it with pg-boss and restart`);
    }
    await boss.updateQueue(name, rest);
  }

  await boss.work<AssignOrderData, void, { includeMetadata: true }>(QUEUES.assignOrder, { includeMetadata: true }, async (jobs) => {
    for (const job of jobs) {
      try {
        await runAssignOrder(ctx, job.data.orderId);
      } catch (err) {
        if (job.retryCount >= job.retryLimit) await recordAssignmentFailed(ctx, job.data.orderId).catch(() => false);
        throw err;
      }
    }
  });
  await boss.work(QUEUES.driverHeartbeat, async () => {
    await runDriverHeartbeat(ctx);
  });
  await boss.work<NotifyData>(QUEUES.notify, async (jobs) => {
    for (const job of jobs) await runNotify(ctx, job.data);
  });

  await boss.schedule(QUEUES.driverHeartbeat, HEARTBEAT_CRON, null, { precision: 'second', tz: 'UTC' });
}
