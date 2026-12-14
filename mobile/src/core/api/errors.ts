// Every failure the screens show is a code: an API code from the contract, or a client-side one. Screens translate
// the code, never the server's message (docs/api.md § Conventions).
import { errorCodes, type ErrorCode } from '@faro/contracts';
import { isAxiosError } from 'axios';

export type ClientErrorCode = ErrorCode | 'network_error' | 'timeout' | 'driver_only' | 'location_denied' | 'offline' | 'unknown_error';

export class AppFailure extends Error {
  constructor(
    readonly code: ClientErrorCode,
    readonly details?: Record<string, unknown>,
  ) {
    super(code);
  }
}

const isErrorCode = (v: unknown): v is ErrorCode => typeof v === 'string' && (errorCodes as readonly string[]).includes(v);

export function toFailure(err: unknown): AppFailure {
  if (err instanceof AppFailure) return err;
  if (isAxiosError(err)) {
    if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') return new AppFailure('timeout');
    if (!err.response) return new AppFailure('network_error');
    const body = err.response.data as { code?: unknown; details?: Record<string, unknown> } | undefined;
    if (isErrorCode(body?.code)) return new AppFailure(body.code, body.details);
    return new AppFailure(err.response.status >= 500 ? 'internal_error' : 'unknown_error');
  }
  return new AppFailure('unknown_error');
}
