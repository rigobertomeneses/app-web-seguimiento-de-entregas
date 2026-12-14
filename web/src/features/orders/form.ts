// New order form: values as typed, validation with one error code per field, and the CreateOrder body.
// No React here, so the rules are tested without a screen. Limits mirror CreateOrder of @faro/contracts; the API
// validates again and its 422 `errors` are mapped back onto the same fields (serverFieldErrors).
import type { CreateOrder, LatLng } from '@faro/contracts';

/** Buenos Aires has no daylight saving time: the window typed in local time is always UTC−03:00 (as in the API). */
export const LOCAL_OFFSET = '-03:00';

export type AssignmentMode = 'none' | 'manual' | 'auto';

export interface OrderFormValues {
  recipientName: string;
  street: string;
  number: string;
  area: string;
  notes: string;
  point: LatLng | null;
  /** yyyy-mm-dd, local date. */
  date: string;
  /** HH:MM, local time. */
  windowStart: string;
  windowEnd: string;
  mode: AssignmentMode;
  driverId: number | null;
}

export type OrderField =
  | 'recipientName'
  | 'street'
  | 'number'
  | 'area'
  | 'notes'
  | 'point'
  | 'date'
  | 'windowStart'
  | 'windowEnd'
  | 'driverId';

/** Translated under `newOrder.errors.*`. */
export type FieldError = 'required' | 'tooLong' | 'invalid' | 'endBeforeStart' | 'chooseDriver';
export type FormErrors = Partial<Record<OrderField, FieldError>>;

export const LIMITS = { recipientName: 80, street: 120, number: 10, area: 60, notes: 200 } as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Local date (yyyy-mm-dd) of an instant in Buenos Aires. */
export function localDate(now: Date): string {
  const shifted = new Date(now.getTime() - 3 * 3_600_000);
  return shifted.toISOString().slice(0, 10);
}

/** Local HH:MM of an instant in Buenos Aires. */
export function localTime(now: Date): string {
  const shifted = new Date(now.getTime() - 3 * 3_600_000);
  return shifted.toISOString().slice(11, 16);
}

/** Next half hour, and a 90-minute window from there; stays on the same day (ends at 23:59 at the latest). */
export function defaultWindow(now: Date): { date: string; windowStart: string; windowEnd: string } {
  const step = 30 * 60_000;
  const start = new Date(Math.ceil(now.getTime() / step) * step);
  const date = localDate(start);
  const end = new Date(start.getTime() + 90 * 60_000);
  return { date, windowStart: localTime(start), windowEnd: localDate(end) === date ? localTime(end) : '23:59' };
}

export function emptyForm(now: Date): OrderFormValues {
  return {
    recipientName: '',
    street: '',
    number: '',
    area: '',
    notes: '',
    point: null,
    ...defaultWindow(now),
    mode: 'auto',
    driverId: null,
  };
}

/** ISO instant of a local date and time, or null if either is malformed. */
export function toIso(date: string, time: string): string | null {
  if (!DATE_RE.test(date) || !TIME_RE.test(time)) return null;
  const d = new Date(`${date}T${time}:00${LOCAL_OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** «-34.5880, -58.4290» → LatLng; null when it is not a pair of valid degrees. */
export function parseCoordinates(text: string): LatLng | null {
  const m = text.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: round6(lat), lng: round6(lng) };
}

/** Six decimals: the precision of the contract. */
export function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

export function formatCoordinates(p: LatLng): string {
  return `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
}

function text(value: string, max: number, required: boolean): FieldError | undefined {
  const v = value.trim();
  if (!v) return required ? 'required' : undefined;
  if (v.length > max) return 'tooLong';
  return undefined;
}

export type ValidationResult = { ok: true; body: CreateOrder } | { ok: false; errors: FormErrors };

/** Checks every field at once (all errors shown together) and builds the body when there are none. */
export function validateOrderForm(v: OrderFormValues): ValidationResult {
  const errors: FormErrors = {};
  const put = (field: OrderField, e: FieldError | undefined) => {
    if (e) errors[field] = e;
  };
  put('recipientName', text(v.recipientName, LIMITS.recipientName, true));
  put('street', text(v.street, LIMITS.street, true));
  put('number', text(v.number, LIMITS.number, true));
  put('area', text(v.area, LIMITS.area, true));
  put('notes', text(v.notes, LIMITS.notes, false));
  if (!v.point) errors.point = 'required';

  if (!v.date) errors.date = 'required';
  else if (!DATE_RE.test(v.date)) errors.date = 'invalid';
  const start = v.windowStart ? toIso(v.date, v.windowStart) : null;
  const end = v.windowEnd ? toIso(v.date, v.windowEnd) : null;
  if (!v.windowStart) errors.windowStart = 'required';
  else if (!TIME_RE.test(v.windowStart)) errors.windowStart = 'invalid';
  if (!v.windowEnd) errors.windowEnd = 'required';
  else if (!TIME_RE.test(v.windowEnd)) errors.windowEnd = 'invalid';
  else if (start && end && Date.parse(end) <= Date.parse(start)) errors.windowEnd = 'endBeforeStart';

  if (v.mode === 'manual' && v.driverId == null) errors.driverId = 'chooseDriver';

  if (Object.keys(errors).length > 0 || !start || !end || !v.point) return { ok: false, errors };

  const notes = v.notes.trim();
  return {
    ok: true,
    body: {
      recipientName: v.recipientName.trim(),
      address: {
        street: v.street.trim(),
        number: v.number.trim(),
        area: v.area.trim(),
        lat: round6(v.point.lat),
        lng: round6(v.point.lng),
        ...(notes ? { notes } : {}),
      },
      windowStart: start,
      windowEnd: end,
      assignment:
        v.mode === 'manual' && v.driverId != null ? { mode: 'manual', driverId: v.driverId } : v.mode === 'auto' ? { mode: 'auto' } : { mode: 'none' },
    },
  };
}

const SERVER_FIELDS: Record<string, OrderField> = {
  recipientName: 'recipientName',
  'address.street': 'street',
  'address.number': 'number',
  'address.area': 'area',
  'address.notes': 'notes',
  'address.lat': 'point',
  'address.lng': 'point',
  address: 'point',
  windowStart: 'windowStart',
  windowEnd: 'windowEnd',
  assignment: 'driverId',
  'assignment.driverId': 'driverId',
  'assignment.mode': 'driverId',
};

/**
 * 422 `errors` (field path → messages) onto the form's fields. Server messages are not shown (clients translate codes,
 * never messages): each field gets a generic «invalid», except the window rule, whose message is a stable code.
 * Paths the form does not know are returned apart, so the screen can still say something.
 */
export function serverFieldErrors(errors: Record<string, string[]> | undefined): { fields: FormErrors; unknown: string[] } {
  const fields: FormErrors = {};
  const unknown: string[] = [];
  for (const [path, messages] of Object.entries(errors ?? {})) {
    const field = SERVER_FIELDS[path];
    if (!field) {
      unknown.push(path);
      continue;
    }
    fields[field] = field === 'windowEnd' && messages.includes('window_end_before_start') ? 'endBeforeStart' : 'invalid';
  }
  return { fields, unknown };
}
