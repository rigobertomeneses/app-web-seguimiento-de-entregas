'use client';
// New order (sketch faro-panel-3): drawer on the right of the dispatch screen. The destination is a point chosen on
// the drawer's map (click) or typed as coordinates: there is no external geocoder. After creating, the tracking link is
// shown once with «Copiar» (the API keeps only its hash).
import type { Candidate, LatLng, Order } from '@faro/contracts';
import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Icon } from '@/components/Icon';
import { StatusPill } from '@/components/StatusPill';
import { api, ApiFailure } from '@/lib/api';
import { useErrorText } from '@/lib/useErrorText';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/lib/useTheme';
import { initials, LOOK_COLORS } from '../live/selectors';
import type { LiveState } from '../live/state';
import { localCandidates } from './candidates';
import { CandidateList } from './CandidateList';
import {
  emptyForm,
  formatCoordinates,
  LIMITS,
  parseCoordinates,
  round6,
  serverFieldErrors,
  validateOrderForm,
  type AssignmentMode,
  type FormErrors,
  type OrderField,
  type OrderFormValues,
} from './form';
import { OrderIcon } from './icons';
import { CopyLink, Field, inputClass } from './parts';

const OrderMap = dynamic(() => import('./OrderMap'), { ssr: false });

/** Demo areas (fictitious data lives in these neighbourhoods); free text is accepted too. */
const AREAS = ['Palermo', 'Villa Crespo', 'Almagro', 'Colegiales', 'Chacarita', 'Recoleta'];
const MODES: { id: AssignmentMode; icon: 'none' | 'bolt' | 'user' }[] = [
  { id: 'none', icon: 'none' },
  { id: 'auto', icon: 'bolt' },
  { id: 'manual', icon: 'user' },
];

interface Props {
  open: boolean;
  live: LiveState;
  onClose: () => void;
  onCreated: (order: Order) => void;
}

export function NewOrderDrawer({ open, live, onClose, onCreated }: Props) {
  if (!open) return null;
  return <NewOrderPanel live={live} onClose={onClose} onCreated={onCreated} />;
}

type Created = Order & { trackingUrl: string };

function NewOrderPanel({ live, onClose, onCreated }: Omit<Props, 'open'>) {
  const t = useTranslations('newOrder');
  const errorText = useErrorText();
  const locale = useLocale();
  const [theme] = useTheme();
  const now = useNow(5_000);
  const [values, setValues] = useState<OrderFormValues>(() => emptyForm(new Date()));
  const [coordsText, setCoordsText] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    firstField.current?.focus();
  }, []);

  // Escape closes (after creation it also opens the new order, as «Ver pedido» does).
  const close = () => (created ? onCreated(created) : onClose());
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const set = <K extends keyof OrderFormValues>(key: K, value: OrderFormValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    const field = key === 'mode' ? 'driverId' : (key as OrderField);
    if (errors[field]) setErrors((e) => ({ ...e, [field]: undefined }));
  };

  const setPoint = (p: LatLng) => {
    const point = { lat: round6(p.lat), lng: round6(p.lng) };
    set('point', point);
    setCoordsText(formatCoordinates(point));
  };

  const drivers = useMemo(() => Object.values(live.drivers), [live.drivers]);
  const candidates: Candidate[] = useMemo(
    () => (values.point ? localCandidates(drivers, values.point, now) : []),
    [drivers, values.point, now],
  );
  // A chosen driver who stops being eligible (took another order, lost signal) is unselected.
  useEffect(() => {
    if (values.driverId == null) return;
    const c = candidates.find((x) => x.driver.id === values.driverId);
    if (c && !c.eligible) setValues((v) => ({ ...v, driverId: null }));
  }, [candidates, values.driverId]);

  const chosen = values.mode === 'manual' ? candidates.find((c) => c.driver.id === values.driverId) : undefined;
  const mapOthers = useMemo(
    () =>
      candidates
        .filter((c) => c.driver.position && c.driver.onShift)
        .map((c) => ({
          id: c.driver.id,
          lat: c.driver.position!.lat,
          lng: c.driver.position!.lng,
          heading: null,
          initials: initials(c.driver.name),
          color: c.eligible ? LOOK_COLORS.free : c.reason === 'busy' ? LOOK_COLORS.picked_up : LOOK_COLORS.offline,
          label: c.driver.name,
          dim: !c.eligible,
        })),
    [candidates],
  );
  const pending = useMemo(
    () =>
      chosen?.driver.position && values.point
        ? ([
            [chosen.driver.position.lng, chosen.driver.position.lat],
            [values.point.lng, values.point.lat],
          ] as [number, number][])
        : [],
    [chosen, values.point],
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const r = validateOrderForm(values);
    if (!r.ok) {
      setErrors(r.errors);
      focusFirstError(panel.current, r.errors);
      return;
    }
    setSubmitting(true);
    try {
      const order = await api.createOrder(r.body, locale);
      setCreated(order);
    } catch (err) {
      const f = err instanceof ApiFailure ? err : new ApiFailure(0, 'network_error');
      if (f.code === 'validation_failed') {
        const mapped = serverFieldErrors(f.fieldErrors);
        setErrors(mapped.fields);
        setFormError(errorText('validation_failed'));
        focusFirstError(panel.current, mapped.fields);
      } else if (f.code === 'driver_not_available') {
        const reason = typeof f.details?.reason === 'string' ? f.details.reason : null;
        setErrors((x) => ({ ...x, driverId: 'invalid' }));
        setFormError(reason && t.has(`unavailable.${reason}`) ? t(`unavailable.${reason}`) : errorText(f.code));
      } else if (f.status !== 401) {
        setFormError(errorText(f.code));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const err = (field: OrderField) => (errors[field] ? t(`errors.${errors[field]}`) : undefined);
  const aria = (field: OrderField) => ({
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? `no-${field}-error` : undefined,
  });

  return (
    <aside
      ref={panel}
      aria-labelledby="new-order-title"
      className="float absolute top-[90px] right-5 bottom-5 z-[7] flex w-[min(470px,calc(100%-112px))] flex-col overflow-hidden"
    >
      <header className="flex items-center gap-2.5 border-b border-[var(--line)] px-5 py-4">
        <h2 id="new-order-title" className="text-[19px] font-extrabold tracking-tight">
          {created ? t('createdTitle') : t('title')}
        </h2>
        {created && (
          <span className="mono rounded-md border border-[var(--line)] bg-[var(--surface-2)] px-1.5 py-0.5 text-xs font-bold text-[var(--muted)]">
            {created.code}
          </span>
        )}
        <button
          type="button"
          onClick={close}
          aria-label={t('close')}
          title={t('close')}
          className="focus-ring ml-auto grid size-9 cursor-pointer place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-2)]"
        >
          <Icon name="x" />
        </button>
      </header>

      {created ? (
        <CreatedView order={created} onOpen={() => onCreated(created)} />
      ) : (
        <form noValidate onSubmit={(e) => void submit(e)} className="flex min-h-0 flex-1 flex-col">
          <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            <Field id="no-recipientName" label={t('recipient')} error={err('recipientName')}>
              <input
                ref={firstField}
                id="no-recipientName"
                autoComplete="off"
                maxLength={LIMITS.recipientName}
                value={values.recipientName}
                onChange={(e) => set('recipientName', e.target.value)}
                placeholder={t('recipientPlaceholder')}
                className={inputClass(!!errors.recipientName)}
                {...aria('recipientName')}
              />
            </Field>

            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-[13px] font-bold">{t('window')}</legend>
              <div className="grid grid-cols-[1.3fr_1fr_1fr] gap-2">
                <Field id="no-date" label={t('date')} error={err('date')}>
                  <input id="no-date" type="date" value={values.date} onChange={(e) => set('date', e.target.value)} className={`mono ${inputClass(!!errors.date)}`} {...aria('date')} />
                </Field>
                <Field id="no-windowStart" label={t('from')} error={err('windowStart')}>
                  <input
                    id="no-windowStart"
                    type="time"
                    value={values.windowStart}
                    onChange={(e) => set('windowStart', e.target.value)}
                    className={`mono ${inputClass(!!errors.windowStart)}`}
                    {...aria('windowStart')}
                  />
                </Field>
                <Field id="no-windowEnd" label={t('to')} error={err('windowEnd')}>
                  <input
                    id="no-windowEnd"
                    type="time"
                    value={values.windowEnd}
                    onChange={(e) => set('windowEnd', e.target.value)}
                    className={`mono ${inputClass(!!errors.windowEnd)}`}
                    {...aria('windowEnd')}
                  />
                </Field>
              </div>
              <p className="text-[12px] text-[var(--faint)]">{t('windowHint')}</p>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-[13px] font-bold">{t('address')}</legend>
              <div className="grid grid-cols-[1fr_110px] gap-2">
                <Field id="no-street" label={t('street')} error={err('street')}>
                  <input id="no-street" autoComplete="off" maxLength={LIMITS.street} value={values.street} onChange={(e) => set('street', e.target.value)} placeholder={t('streetPlaceholder')} className={inputClass(!!errors.street)} {...aria('street')} />
                </Field>
                <Field id="no-number" label={t('number')} error={err('number')}>
                  <input id="no-number" autoComplete="off" inputMode="numeric" maxLength={LIMITS.number} value={values.number} onChange={(e) => set('number', e.target.value)} placeholder="4420" className={`mono ${inputClass(!!errors.number)}`} {...aria('number')} />
                </Field>
              </div>
              <Field id="no-area" label={t('area')} error={err('area')}>
                <input id="no-area" list="no-areas" autoComplete="off" maxLength={LIMITS.area} value={values.area} onChange={(e) => set('area', e.target.value)} placeholder="Palermo" className={inputClass(!!errors.area)} {...aria('area')} />
                <datalist id="no-areas">
                  {AREAS.map((a) => (
                    <option key={a} value={a} />
                  ))}
                </datalist>
              </Field>

              <Field
                id="no-point"
                label={t('point')}
                error={err('point')}
                hint={values.point ? undefined : t('pointHint')}
              >
                <div
                  className={`relative h-[200px] overflow-hidden rounded-xl border ${errors.point ? 'border-[var(--st-failed)]' : 'border-[var(--line)]'}`}
                >
                  <OrderMap
                    theme={theme}
                    destination={values.point}
                    destinationNew
                    destinationLabel={t('pointMarker')}
                    others={mapOthers}
                    pending={pending}
                    onPick={setPoint}
                    padding={{ top: 30, bottom: 30, left: 30, right: 30 }}
                    ariaLabel={t('pointMap')}
                  />
                  <span className="pointer-events-none absolute top-2 left-2 flex items-center gap-1.5 rounded-lg bg-[var(--surface)] px-2 py-1 text-[11.5px] font-bold text-[var(--muted)] shadow-[var(--shadow)]">
                    <OrderIcon name="crosshair" small />
                    {t('pointClick')}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="no-point"
                    inputMode="decimal"
                    autoComplete="off"
                    value={coordsText}
                    onChange={(e) => {
                      setCoordsText(e.target.value);
                      const p = parseCoordinates(e.target.value);
                      set('point', p);
                    }}
                    placeholder="-34.588000, -58.429000"
                    className={`mono flex-1 ${inputClass(!!errors.point)}`}
                    {...aria('point')}
                  />
                  {values.point && (
                    <span className="flex flex-none items-center gap-1 rounded-full bg-[var(--signal-soft)] px-2.5 py-1 text-[12px] font-bold text-[var(--signal-text)]">
                      <Icon name="check" small />
                      {t('located')}
                    </span>
                  )}
                </div>
              </Field>

              <Field id="no-notes" label={t('notes')} error={err('notes')}>
                <input id="no-notes" autoComplete="off" maxLength={LIMITS.notes} value={values.notes} onChange={(e) => set('notes', e.target.value)} placeholder={t('notesPlaceholder')} className={inputClass(!!errors.notes)} {...aria('notes')} />
              </Field>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-[13px] font-bold">{t('assignment')}</legend>
              <div role="radiogroup" aria-label={t('assignment')} className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-1">
                {MODES.map((m) => {
                  const on = values.mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => set('mode', m.id)}
                      className={`focus-ring flex h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-lg text-[13px] font-bold ${
                        on ? 'bg-[var(--surface)] text-[var(--ink)] shadow-[0_1px_3px_rgb(15_26_23/12%)]' : 'text-[var(--muted)]'
                      }`}
                    >
                      {m.icon === 'bolt' ? <Icon name="bolt" small /> : m.icon === 'user' ? <OrderIcon name="user" small /> : <Icon name="clock" small />}
                      {t(`mode.${m.id}`)}
                    </button>
                  );
                })}
              </div>
              <p id="no-mode-help" className="text-[12.5px] leading-snug text-[var(--muted)]">
                {t(`modeHelp.${values.mode}`)}
              </p>
              {values.mode === 'manual' &&
                (values.point ? (
                  <>
                    <CandidateList
                      name="no-driver"
                      candidates={candidates}
                      selectedId={values.driverId}
                      onSelect={(id) => set('driverId', id)}
                      orders={live.orders}
                      describedBy="no-mode-help"
                    />
                    {errors.driverId && (
                      <p id="no-driverId-error" className="text-[12px] font-semibold text-[var(--st-failed)]">
                        {err('driverId')}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="rounded-xl border border-dashed border-[var(--line)] px-3 py-3 text-[12.5px] text-[var(--muted)]">{t('candidatesNeedPoint')}</p>
                ))}
            </fieldset>
          </div>

          <footer className="flex flex-col gap-2 border-t border-[var(--line)] px-5 py-3.5">
            {formError && (
              <p role="alert" className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--st-failed)]">
                <Icon name="warning" small />
                {formError}
              </p>
            )}
            <div className="flex items-center gap-2.5">
              <p className="flex-1 text-[12px] leading-snug text-[var(--muted)]">{t('footerHint')}</p>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                {t('cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting} aria-busy={submitting}>
                {submitting ? t('submitting') : t(`submit.${values.mode}`)}
              </button>
            </div>
          </footer>
        </form>
      )}
    </aside>
  );
}

function CreatedView({ order, onOpen }: { order: Created; onOpen: () => void }) {
  const t = useTranslations('newOrder');
  const open = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    open.current?.focus();
  }, []);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="scroll-thin flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
        <div className="flex items-start gap-3">
          <span className="grid size-11 flex-none place-items-center rounded-full bg-[var(--signal-soft)] text-[var(--signal-text)]">
            <Icon name="check" />
          </span>
          <div className="flex flex-col gap-1">
            <p className="text-[15px] font-extrabold">{t('createdBody', { code: order.code, name: order.recipientName })}</p>
            <div className="flex items-center gap-2 text-[12.5px] text-[var(--muted)]">
              <StatusPill status={order.status} />
              {order.status === 'created' && t('createdUnassigned')}
            </div>
          </div>
        </div>
        <CopyLink url={order.trackingUrl} />
        <div className="flex gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-3 text-[12.5px] leading-snug text-[var(--muted)]">
          <Icon name="lock" small />
          <p>{t('linkOnce')}</p>
        </div>
      </div>
      <footer className="flex justify-end gap-2.5 border-t border-[var(--line)] px-5 py-3.5">
        <button ref={open} type="button" className="btn btn-primary" onClick={onOpen}>
          {t('openOrder')}
          <Icon name="arrowRight" small />
        </button>
      </footer>
    </div>
  );
}

const FIELD_ORDER: OrderField[] = ['recipientName', 'date', 'windowStart', 'windowEnd', 'street', 'number', 'area', 'point', 'notes', 'driverId'];

function focusFirstError(root: HTMLElement | null, errors: FormErrors) {
  const first = FIELD_ORDER.find((f) => errors[f]);
  if (!first || !root) return;
  const el = first === 'driverId' ? root.querySelector<HTMLElement>('input[name="no-driver"]:not(:disabled)') : root.querySelector<HTMLElement>(`#no-${first}`);
  el?.focus();
}
