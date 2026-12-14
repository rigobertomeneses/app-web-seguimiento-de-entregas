import { describe, expect, it } from '@jest/globals';
import { buildFailureReason, deliverOutcome, isCompleteCode, pressKey, REASON_MAX } from './delivery';

describe('keypad', () => {
  it('adds digits up to four and ignores the fifth', () => {
    let code = '';
    for (const k of ['4', '8', '7', '1', '9'] as const) code = pressKey(code, k);
    expect(code).toBe('4871');
  });

  it('removes the last digit with back, and back on empty stays empty', () => {
    expect(pressKey('48', 'back')).toBe('4');
    expect(pressKey('', 'back')).toBe('');
  });

  it('accepts only four digits as a complete code', () => {
    expect(isCompleteCode('4871')).toBe(true);
    expect(isCompleteCode('487')).toBe(false);
    expect(isCompleteCode('48a1')).toBe(false);
    expect(isCompleteCode('48711')).toBe(false);
  });
});

describe('deliverOutcome', () => {
  it('reads the attempts left of a wrong code', () => {
    expect(deliverOutcome({ code: 'invalid_delivery_code', details: { attemptsLeft: 2 } })).toEqual({ kind: 'wrong_code', attemptsLeft: 2 });
  });

  it('treats no attempts left, or the lock, as locked', () => {
    expect(deliverOutcome({ code: 'invalid_delivery_code', details: { attemptsLeft: 0 } })).toEqual({ kind: 'locked' });
    expect(deliverOutcome({ code: 'delivery_code_locked' })).toEqual({ kind: 'locked' });
  });

  it('assumes one attempt when the server does not say how many', () => {
    expect(deliverOutcome({ code: 'invalid_delivery_code' })).toEqual({ kind: 'wrong_code', attemptsLeft: 1 });
  });

  it('passes any other failure through', () => {
    expect(deliverOutcome({ code: 'network_error' })).toEqual({ kind: 'error', code: 'network_error' });
    expect(deliverOutcome({ code: 'invalid_transition', details: { status: 'failed' } })).toEqual({ kind: 'error', code: 'invalid_transition' });
  });
});

describe('buildFailureReason', () => {
  it('needs a choice', () => {
    expect(buildFailureReason(null, '', 'algo')).toBeNull();
  });

  it('sends the preset label, with the description when there is one', () => {
    expect(buildFailureReason('nobodyHome', 'No había nadie en el domicilio', '')).toBe('No había nadie en el domicilio');
    expect(buildFailureReason('nobodyHome', 'No había nadie en el domicilio', '  Toqué   timbre ')).toBe('No había nadie en el domicilio · Toqué timbre');
  });

  it('requires a description for «other» and sends only that', () => {
    expect(buildFailureReason('other', 'Otro motivo', '   ')).toBeNull();
    expect(buildFailureReason('other', 'Otro motivo', 'El edificio estaba cerrado')).toBe('El edificio estaba cerrado');
  });

  it('never exceeds the contract limit', () => {
    expect(buildFailureReason('other', '', 'x'.repeat(300))?.length).toBe(REASON_MAX);
    expect(buildFailureReason('refused', 'Rechazado', 'y'.repeat(300))?.length).toBe(REASON_MAX);
  });
});
