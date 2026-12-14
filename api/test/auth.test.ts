import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertDatabaseName } from '../src/config.js';
import { startTestApp, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => { t = await startTestApp(); });
afterAll(async () => { await t.close(); });

describe('auth', () => {
  it('logs in a driver and returns the driver', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'driver1@example.com', password: t.password } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ user: { role: 'driver' }, driver: { id: 1, onShift: false } });
  });

  it('answers the same for an unknown email and a wrong password', async () => {
    const a = await t.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'nobody@example.com', password: 'x' } });
    const b = await t.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'admin@example.com', password: 'x' } });
    expect([a.statusCode, b.statusCode]).toEqual([401, 401]);
    expect(a.json()).toEqual(b.json());
    expect(a.json().code).toBe('invalid_credentials');
  });

  it('rejects a malformed body with 422 and the fields', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'bad' } });
    expect(r.statusCode).toBe(422);
    expect(Object.keys(r.json().errors)).toEqual(expect.arrayContaining(['email', 'password']));
  });

  it('requires a token on /auth/me and translates the message', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { 'accept-language': 'en' } });
    expect(r.statusCode).toBe(401);
    expect(r.json()).toEqual({ code: 'unauthenticated', message: 'Please sign in again.' });
  });

  it('rejects a socket without a valid token', async () => {
    await expect(t.socket({ token: 'x' })).rejects.toThrow('unauthenticated');
    await expect(t.socket({ trackingToken: 'A'.repeat(43) })).rejects.toThrow('tracking_not_found');
  });

  it('refuses a database whose name is not seguimiento_entregas*', () => {
    expect(() => assertDatabaseName('postgres://u:p@localhost:5440/other_project')).toThrow(/Refusing/);
    expect(() => assertDatabaseName('postgres://u:p@localhost:5440/seguimiento_entregas_w2')).not.toThrow();
  });
});
