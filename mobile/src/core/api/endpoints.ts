// REST calls of the driver app that T8 needs (docs/api.md § Endpoints). Bodies are typed by @faro/contracts.
import type { Driver, LoginRequest, LoginResponse, Position, PositionsAck, PositionsBatch, User } from '@faro/contracts';
import { http } from './client';
import { toFailure } from './errors';

async function call<T>(run: () => Promise<{ data: T }>): Promise<T> {
  try {
    return (await run()).data;
  } catch (err) {
    throw toFailure(err);
  }
}

export const api = {
  login: (body: LoginRequest) => call(() => http.post<LoginResponse>('/auth/login', body)),
  me: () => call(() => http.get<{ user: User; driver: Driver | null }>('/auth/me')),
  setShift: (onShift: boolean) => call(() => http.post<Driver>('/me/shift', { onShift })),
  postPositions: (positions: Position[]) =>
    call(() => http.post<PositionsAck>('/me/positions', { positions } satisfies PositionsBatch)),
};
