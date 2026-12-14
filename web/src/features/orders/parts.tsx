'use client';
// Small pieces shared by the new order form, the order detail and the public tracking page.
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { OrderIcon } from './icons';
import type { ProgressStep } from './tracking';

/** Five segments with their labels (sketches panel-4 and seguimiento-publico). */
export function Progress({ steps, compact = false }: { steps: ProgressStep[]; compact?: boolean }) {
  const t = useTranslations('status');
  const tOrder = useTranslations('detail');
  const reached = steps.filter((s) => s.done).length;
  return (
    <div role="group" aria-label={tOrder('progressLabel', { done: reached, total: steps.length })}>
      <ol className="grid grid-cols-5 gap-1.5">
        {steps.map((s, i) => (
          <li key={`${s.status}-${i}`} className="flex min-w-0 flex-col gap-1.5">
            <span
              aria-hidden="true"
              className="h-[5px] rounded-full"
              style={{ background: s.bad ? 'var(--st-failed)' : s.done ? 'var(--signal)' : 'var(--line)' }}
            />
            <span
              className={`leading-tight font-bold break-words ${compact ? 'text-[11.5px]' : 'text-[12px]'} ${
                s.bad ? 'text-[var(--st-failed)]' : s.done ? 'text-[var(--signal-text)]' : 'text-[var(--faint)]'
              }`}
            >
              <span className="sr-only">{s.done ? tOrder('stepDone') : tOrder('stepPending')}: </span>
              {t(s.status)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The tracking link, shown once, with «Copiar». */
export function CopyLink({ url }: { url: string }) {
  const t = useTranslations('link');
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const inputId = useId();
  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(null), 3_000);
    return () => window.clearTimeout(id);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied('yes');
    } catch {
      // Clipboard blocked (permissions, insecure origin): the text stays selected for a manual copy.
      const input = document.getElementById(inputId) as HTMLInputElement | null;
      input?.select();
      setCopied('no');
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-[12.5px] font-bold text-[var(--muted)]">
        {t('label')}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={inputId}
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          className="mono h-[40px] min-w-0 flex-1 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] px-3 text-[12px] text-[var(--ink)] outline-none focus:border-[var(--signal)]"
        />
        <button type="button" className="btn btn-primary" onClick={() => void copy()}>
          <OrderIcon name="copy" />
          {t('copy')}
        </button>
      </div>
      <p role="status" className="min-h-[18px] text-[12px] font-semibold text-[var(--signal-text)]">
        {copied === 'yes' ? t('copied') : copied === 'no' ? t('copyManual') : ''}
      </p>
    </div>
  );
}

/** Modal dialog on the native <dialog>: focus stays inside, Escape closes it. */
export function Dialog({
  open,
  title,
  onClose,
  children,
  labelledBy,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  labelledBy?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const fallbackId = useId();
  const titleId = labelledBy ?? fallbackId;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-[min(440px,calc(100%-32px))] rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] p-0 text-[var(--ink)] shadow-[var(--shadow)] backdrop:bg-[rgb(15_26_23/45%)]"
    >
      {open && (
        <div className="flex flex-col gap-3.5 p-5">
          <h2 id={titleId} className="text-[17px] font-extrabold tracking-tight">
            {title}
          </h2>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function Avatar({ text, color, dot, size = 34 }: { text: string; color: string; dot?: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="relative grid flex-none place-items-center rounded-full font-extrabold text-white"
      style={{ width: size, height: size, background: color, fontSize: size * 0.36 }}
    >
      {text}
      {dot && (
        <span
          className="absolute -right-0.5 -bottom-0.5 size-[11px] rounded-full border-2 border-[var(--surface)]"
          style={{ background: dot }}
        />
      )}
    </span>
  );
}

/** Field wrapper: label, control, and the error linked with aria-describedby. */
export function Field({
  id,
  label,
  error,
  hint,
  children,
  className = '',
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-[13px] font-bold">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="flex items-center gap-1 text-[12px] font-semibold text-[var(--st-failed)]">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[12px] text-[var(--faint)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export const inputClass = (invalid: boolean) =>
  `h-[42px] w-full min-w-0 rounded-[10px] border bg-[var(--surface)] px-3 text-[14px] text-[var(--ink)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--signal)] focus:shadow-[0_0_0_3px_rgb(15_164_108/15%)] ${
    invalid ? 'border-[var(--st-failed)]' : 'border-[var(--line)]'
  }`;
