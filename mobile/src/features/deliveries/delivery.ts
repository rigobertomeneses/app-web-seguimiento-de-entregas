// The delivery step without React: the 4-digit keypad, what a failed `deliver` means for the screen, and the reason
// sent with «No entregado» (docs/api.md § Error codes, flows §4).
import { MAX_DELIVERY_ATTEMPTS } from '@faro/contracts';

export const CODE_LENGTH = 4;
export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'back';

/** Applies a key of the keypad: digits up to four, «back» removes the last one; anything else is ignored. */
export function pressKey(code: string, key: KeypadKey): string {
  if (key === 'back') return code.slice(0, -1);
  if (!/^\d$/.test(key) || code.length >= CODE_LENGTH) return code;
  return code + key;
}

/** Same rule as DeliverRequest in @faro/contracts: exactly four digits. */
export const isCompleteCode = (code: string) => /^\d{4}$/.test(code);

/** What the code screen shows after a failed `POST /orders/{id}/deliver`. */
export type DeliverOutcome =
  | { kind: 'wrong_code'; attemptsLeft: number }
  | { kind: 'locked' }
  | { kind: 'error'; code: string };

export function deliverOutcome(failure: { code: string; details?: Record<string, unknown> }): DeliverOutcome {
  if (failure.code === 'delivery_code_locked') return { kind: 'locked' };
  if (failure.code === 'invalid_delivery_code') {
    const raw = failure.details?.attemptsLeft;
    const left = typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.min(MAX_DELIVERY_ATTEMPTS, Math.trunc(raw))) : null;
    if (left === 0) return { kind: 'locked' };
    return { kind: 'wrong_code', attemptsLeft: left ?? 1 };
  }
  return { kind: 'error', code: failure.code };
}

/** Reasons offered by «No entregado»; «other» needs a description. The panel offers the same first three. */
export const failureReasons = ['nobodyHome', 'wrongAddress', 'refused', 'other'] as const;
export type FailureReason = (typeof failureReasons)[number];

/** ReasonRequest in @faro/contracts: 1 to 200 characters after trimming. */
export const REASON_MAX = 200;

/**
 * Text sent as `reason`: the chosen reason in the driver's language, plus the description if any
 * («No había nadie en el domicilio · Toqué timbre dos veces»). «Other» uses only the description.
 * Returns null while the choice is incomplete.
 */
export function buildFailureReason(reason: FailureReason | null, label: string, details: string): string | null {
  if (!reason) return null;
  const extra = details.trim().replace(/\s+/g, ' ');
  if (reason === 'other') return extra ? extra.slice(0, REASON_MAX) : null;
  const text = extra ? `${label} · ${extra}` : label;
  return text.trim().slice(0, REASON_MAX) || null;
}
