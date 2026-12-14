// Public tracking links (ADR 0009). The link carries 32 random bytes; only their SHA-256 is stored, so the link is
// returned once (on creation or when regenerated) and cannot be rebuilt from the database.
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import type { Ctx } from '../context.js';
import { trackingTokens } from '../db/schema.js';

type Tx = Pick<Ctx['db'], 'insert' | 'delete'>;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** Creates (or replaces) the order's link and returns the raw token. */
export async function issueToken(tx: Tx, orderId: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await tx.delete(trackingTokens).where(eq(trackingTokens.orderId, orderId));
  await tx.insert(trackingTokens).values({ orderId, tokenHash: hashToken(token) });
  return token;
}

export const trackingUrl = (ctx: Ctx, token: string) => `${ctx.config.TRACKING_BASE_URL.replace(/\/$/, '')}/${token}`;

/** orderId for a valid, unexpired token; null otherwise (malformed, unknown and expired look the same). */
export async function resolveToken(ctx: Ctx, token: string): Promise<number | null> {
  if (!TOKEN_RE.test(token)) return null;
  const [row] = await ctx.db.select({ orderId: trackingTokens.orderId }).from(trackingTokens)
    .where(and(eq(trackingTokens.tokenHash, hashToken(token)), or(isNull(trackingTokens.expiresAt), gt(trackingTokens.expiresAt, ctx.now()))));
  return row?.orderId ?? null;
}
