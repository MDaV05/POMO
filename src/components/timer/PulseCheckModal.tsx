import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ShieldCheck, X } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import { normalizeDigits } from '@/lib/dates';
import { PULSE_WINDOW_SECONDS } from '@/lib/timerEngine';
import { pulseCodeSchema } from '@/lib/validation';

export interface PulseCheckModalProps {
  open: boolean;
  pulseCode: string | null;
  expiresAtMs: number | null;
  submitting: boolean;
  error: string | null;
  subtitle?: string | null;
  onSubmit: (code: string) => void | Promise<void>;
  onExpire: () => void | Promise<void>;
  onClose?: () => void;
}

/** Picks a stable corner slot (0..3) per pulse window to discourage blind taps. */
function resolveCornerSlot(pulseCode: string | null, expiresAtMs: number | null): number {
  const seed = `${pulseCode ?? 'POMO'}:${expiresAtMs ?? 0}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 4;
}

export function PulseCheckModal({
  open,
  pulseCode,
  expiresAtMs,
  submitting,
  error,
  subtitle,
  onSubmit,
  onExpire,
  onClose,
}: PulseCheckModalProps) {
  const { t } = useSettings();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const expiredFiredRef = useRef(false);

  const [inputValue, setInputValue] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const cornerSlot = useMemo(
    () => resolveCornerSlot(pulseCode, expiresAtMs),
    [pulseCode, expiresAtMs]
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
      setNowMs(Date.now());
      setLocalError(null);
      setInputValue('');
      expiredFiredRef.current = false;
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    } else if (dialog.open && typeof dialog.close === 'function') {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (open) {
      expiredFiredRef.current = false;
    }
  }, [open, expiresAtMs]);

  useEffect(() => {
    if (!open || expiresAtMs === null) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 100);
    return () => window.clearInterval(id);
  }, [open, expiresAtMs]);

  const remainingMs =
    expiresAtMs !== null ? Math.max(0, expiresAtMs - nowMs) : PULSE_WINDOW_SECONDS * 1000;
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const isExpired = open && expiresAtMs !== null && remainingMs <= 0;
  const progressRatio = Math.min(1, remainingMs / (PULSE_WINDOW_SECONDS * 1000));
  const isUrgent = secondsLeft <= 20;

  useEffect(() => {
    if (!open || expiresAtMs === null) return;
    if (nowMs >= expiresAtMs && !expiredFiredRef.current) {
      expiredFiredRef.current = true;
      void onExpire();
    }
  }, [open, expiresAtMs, nowMs, onExpire]);

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || isExpired) return;

    const parsed = pulseCodeSchema.safeParse(inputValue);
    if (!parsed.success) {
      setLocalError(t.pulse.wrongCode);
      inputRef.current?.focus();
      return;
    }

    setLocalError(null);
    void onSubmit(parsed.data);
  }

  const displayedError = isExpired ? t.pulse.expiredNotice : error ?? localError;
  const codeChars = (pulseCode ?? '---').padEnd(3, '-').slice(0, 3).split('');

  return (
    <dialog
      ref={dialogRef}
      dir="rtl"
      aria-labelledby="pulse-check-title"
      aria-modal="true"
      onCancel={(e) => {
        e.preventDefault();
      }}
      className="m-auto w-[min(94vw,29rem)] max-w-none overflow-hidden rounded-2xl border border-desk-line-strong bg-desk-elevated/95 p-0 text-desk-ink opacity-100 open:flex open:flex-col"
    >
      {/* Header band */}
      <div className="flex items-start justify-between gap-3 border-b border-desk-line bg-desk-surface/70 px-5 py-4">
        <div className="flex items-start gap-3">
          <span
            className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"
            aria-hidden="true"
          >
            <AlertTriangle className="size-5" />
          </span>
          <div className="space-y-1">
            <h2
              id="pulse-check-title"
              className="font-display-tight text-xl font-bold text-desk-ink sm:text-2xl"
            >
              {t.pulse.title}
            </h2>
            <p className="text-xs text-desk-muted">
              {isExpired ? t.pulse.expiredNotice : subtitle ?? t.pulse.subtitle}
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t.app.close}
            className="pressable inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-full border border-desk-line bg-desk-bg/60 text-desk-ink transition-colors hover:border-desk-line-strong hover:bg-desk-elevated"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="space-y-5 p-5">
        {/* 90s countdown bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-desk-muted">{t.pulse.secondsLeft}</span>
            <span
              className={`font-telemetry rounded-full px-2.5 py-0.5 text-xs font-bold ${
                isUrgent
                  ? 'animate-pulse-soft bg-accent text-accent-ink'
                  : 'border border-desk-line bg-desk-bg/70 text-desk-ink'
              }`}
            >
              {String(secondsLeft).padStart(2, '0')}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-desk-line">
            <div
              className={`h-full rounded-full bg-accent transition-[width] duration-100 ${
                isUrgent ? 'animate-pulse-soft' : ''
              }`}
              style={{ width: `${progressRatio * 100}%` }}
            />
          </div>
        </div>

        {/* Fixed-width 3-character code plate */}
        <div className="rounded-2xl border border-accent/40 bg-desk-bg/70 px-4 py-5 text-center">
          <p className="text-xs text-desk-muted">{t.pulse.codePrompt}</p>
          <div
            dir="ltr"
            aria-label={pulseCode ? pulseCode.split('').join(' ') : '---'}
            className="font-display-timer mt-3.5 flex select-none items-center justify-center gap-3 text-5xl font-semibold text-accent sm:text-6xl"
          >
            {codeChars.map((ch, idx) => (
              <span
                key={idx}
                className="inline-flex h-16 w-14 items-center justify-center rounded-xl border border-accent/40 bg-desk-surface/90 sm:h-20 sm:w-16"
              >
                {ch}
              </span>
            ))}
          </div>
        </div>

        {/* Input & corner Confirm slot */}
        <form onSubmit={handleFormSubmit} className="space-y-4">
          <div className="space-y-2.5">
            <label htmlFor="pulse-code-input" className="sr-only">
              {t.pulse.codePrompt}
            </label>
            <input
              ref={inputRef}
              id="pulse-code-input"
              type="text"
              dir="ltr"
              autoCapitalize="characters"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              maxLength={3}
              disabled={submitting || isExpired}
              value={inputValue}
              placeholder="---"
              onChange={(e) => {
                const cleaned = normalizeDigits(e.target.value)
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, '')
                  .slice(0, 3);
                setInputValue(cleaned);
                if (localError) setLocalError(null);
              }}
              className="font-telemetry min-h-12 w-full rounded-xl border border-desk-line-strong bg-desk-bg/80 px-4 text-center text-2xl font-bold tracking-[0.35em] text-desk-ink placeholder:text-desk-muted/60 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/35 disabled:opacity-45"
            />

            {displayedError && (
              <p
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-accent/40 bg-accent-soft px-3.5 py-2.5 text-xs font-medium text-desk-ink"
              >
                <AlertTriangle
                  className="size-4 shrink-0 text-accent"
                  aria-hidden="true"
                />
                <span>{displayedError}</span>
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {[0, 1, 2, 3].map((slot) =>
              slot === cornerSlot ? (
                <button
                  key={slot}
                  type="submit"
                  disabled={submitting || isExpired || !pulseCode}
                  className="pressable inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
                  <span>{submitting ? t.app.loading : t.pulse.verifyButton}</span>
                </button>
              ) : (
                <div
                  key={slot}
                  aria-hidden="true"
                  className="min-h-11 rounded-xl border border-dashed border-desk-line bg-desk-bg/25"
                />
              )
            )}
          </div>
        </form>
      </div>
    </dialog>
  );
}
