import { describe, expect, it } from 'vitest';
import { defaultWindow, emptyForm, parseCoordinates, serverFieldErrors, toIso, validateOrderForm, type OrderFormValues } from './form';

const NOW = new Date('2026-12-14T16:10:00Z'); // 13:10 in Buenos Aires

function valid(over: Partial<OrderFormValues> = {}): OrderFormValues {
  return {
    ...emptyForm(NOW),
    recipientName: '  Marina Paz ',
    street: 'Paraguay',
    number: '4420',
    area: 'Palermo',
    point: { lat: -34.5880001, lng: -58.4290004 },
    date: '2026-12-14',
    windowStart: '14:30',
    windowEnd: '16:00',
    mode: 'none',
    ...over,
  };
}

describe('validateOrderForm', () => {
  it('builds the CreateOrder body with trimmed text, local window in UTC and 6-decimal coordinates', () => {
    const r = validateOrderForm(valid());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body).toEqual({
      recipientName: 'Marina Paz',
      address: { street: 'Paraguay', number: '4420', area: 'Palermo', lat: -34.588, lng: -58.429 },
      windowStart: '2026-12-14T17:30:00.000Z',
      windowEnd: '2026-12-14T19:00:00.000Z',
      assignment: { mode: 'none' },
    });
  });

  it('reports every missing field at once', () => {
    const r = validateOrderForm({ ...emptyForm(NOW), windowStart: '', windowEnd: '' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toEqual({
      recipientName: 'required',
      street: 'required',
      number: 'required',
      area: 'required',
      point: 'required',
      windowStart: 'required',
      windowEnd: 'required',
    });
  });

  it('rejects a window that ends before it starts, or at the same time', () => {
    for (const windowEnd of ['14:00', '14:30']) {
      const r = validateOrderForm(valid({ windowEnd }));
      expect(r.ok ? null : r.errors.windowEnd).toBe('endBeforeStart');
    }
  });

  it('checks lengths and optional notes', () => {
    const r = validateOrderForm(valid({ number: '12345678901', notes: 'x'.repeat(201) }));
    expect(r.ok ? null : r.errors).toEqual({ number: 'tooLong', notes: 'tooLong' });
    const withNotes = validateOrderForm(valid({ notes: ' Timbre 3B ' }));
    expect(withNotes.ok && withNotes.body.address.notes).toBe('Timbre 3B');
  });

  it('manual assignment needs a driver; automatic needs nothing else', () => {
    const r = validateOrderForm(valid({ mode: 'manual', driverId: null }));
    expect(r.ok ? null : r.errors).toEqual({ driverId: 'chooseDriver' });
    const manual = validateOrderForm(valid({ mode: 'manual', driverId: 7 }));
    expect(manual.ok && manual.body.assignment).toEqual({ mode: 'manual', driverId: 7 });
    const auto = validateOrderForm(valid({ mode: 'auto', driverId: 7 }));
    expect(auto.ok && auto.body.assignment).toEqual({ mode: 'auto' });
  });
});

describe('helpers', () => {
  it('local time to ISO, rejecting malformed values', () => {
    expect(toIso('2026-12-14', '23:59')).toBe('2026-12-15T02:59:00.000Z');
    expect(toIso('2026-12-14', '24:00')).toBeNull();
    expect(toIso('14/12/2026', '10:00')).toBeNull();
  });

  it('default window: next half hour, 90 minutes, same day', () => {
    expect(defaultWindow(NOW)).toEqual({ date: '2026-12-14', windowStart: '13:30', windowEnd: '15:00' });
    expect(defaultWindow(new Date('2026-12-15T02:10:00Z'))).toEqual({ date: '2026-12-14', windowStart: '23:30', windowEnd: '23:59' });
  });

  it('parses typed coordinates', () => {
    expect(parseCoordinates('-34.588, -58.429')).toEqual({ lat: -34.588, lng: -58.429 });
    expect(parseCoordinates('-34.5880004 -58.4290004')).toEqual({ lat: -34.588, lng: -58.429 });
    expect(parseCoordinates('-95, 10')).toBeNull();
    expect(parseCoordinates('Paraguay 4420')).toBeNull();
    expect(parseCoordinates('')).toBeNull();
  });

  it('maps 422 errors onto the form fields without showing server messages', () => {
    const r = serverFieldErrors({
      'address.lat': ['Too small'],
      windowEnd: ['window_end_before_start'],
      recipientName: ['Too big'],
      'assignment.driverId': ['Invalid'],
      somethingElse: ['?'],
    });
    expect(r.fields).toEqual({ point: 'invalid', windowEnd: 'endBeforeStart', recipientName: 'invalid', driverId: 'invalid' });
    expect(r.unknown).toEqual(['somethingElse']);
    expect(serverFieldErrors(undefined)).toEqual({ fields: {}, unknown: [] });
  });
});
