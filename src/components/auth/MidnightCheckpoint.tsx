import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Eye, EyeOff, KeyRound, Terminal } from 'lucide-react';
import { PomoLogo } from '@/components/layout/PomoLogo';
import { useAuth } from '@/contexts/AuthContext';
import { SCENE_IDS, useSettings, type SceneId } from '@/contexts/SettingsContext';
import { formatDurationMinutes, formatLocaleNumber, normalizeDigits } from '@/lib/dates';
import { formatSupabaseError, getSupabaseClient } from '@/lib/supabase';
import { isThreeThirtyThree } from '@/lib/timeAtmosphere';
import { INVITE_CODE_MAX_LENGTH, signInSchema, signUpSchema } from '@/lib/validation';
import type { LobbyTickerResult } from '@/types/database';

const CIPHER_CELL_COUNT = 8;

const SCENE_SWATCH: Record<SceneId, string> = {
  dusk: '#e5b567',
  starlit: '#a79cf7',
  noir: '#edeae0',
};

function SegmentedCipherInput({
  value,
  onChange,
  disabled,
  idPrefix,
  ariaLabel,
  placeholderHint,
  longerLabel,
  gridLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  idPrefix: string;
  ariaLabel: string;
  placeholderHint: string;
  longerLabel: string;
  gridLabel: string;
}) {
  const [focused, setFocused] = useState(false);
  const [rawMode, setRawMode] = useState<boolean>(value.length > CIPHER_CELL_COUNT);
  const [caretIndex, setCaretIndex] = useState<number>(value.length);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (value.length > CIPHER_CELL_COUNT && !rawMode) {
      setRawMode(true);
    }
  }, [value, rawMode]);

  const syncCaret = (el: HTMLInputElement | null) => {
    if (!el) return;
    setCaretIndex(el.selectionStart ?? el.value.length);
  };

  const handleTextChange = (raw: string, nextCursor?: number | null) => {
    const normalized = normalizeDigits(raw)
      .toUpperCase()
      .replace(/\s+/g, '')
      .slice(0, INVITE_CODE_MAX_LENGTH);
    if (normalized.length > CIPHER_CELL_COUNT) {
      setRawMode(true);
    }
    onChange(normalized);
    if (typeof nextCursor === 'number') {
      setCaretIndex(Math.min(nextCursor, normalized.length));
    } else {
      setCaretIndex(normalized.length);
    }
  };

  if (rawMode) {
    return (
      <div className="space-y-1.5">
        <input
          id={`${idPrefix}-raw`}
          ref={inputRef}
          type="text"
          dir="ltr"
          disabled={disabled}
          value={value}
          onChange={(e) => handleTextChange(e.target.value, e.target.selectionStart)}
          maxLength={INVITE_CODE_MAX_LENGTH}
          autoComplete="one-time-code"
          spellCheck={false}
          aria-label={ariaLabel}
          placeholder="····-···"
          className="w-full min-h-11 rounded-xl border border-desk-line bg-desk-bg/60 px-3.5 font-telemetry text-sm tracking-[0.14em] text-desk-ink placeholder:text-desk-muted outline-none transition-colors focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-soft disabled:opacity-50"
        />
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => {
              setRawMode(false);
              if (value.length > CIPHER_CELL_COUNT) {
                onChange(value.slice(0, CIPHER_CELL_COUNT));
              }
              requestAnimationFrame(() => inputRef.current?.focus());
            }}
            className="min-h-8 inline-flex items-center text-xs text-desk-muted hover:text-desk-ink underline underline-offset-4 focus-visible:outline-none focus-visible:text-accent"
          >
            {gridLabel}
          </button>
        </div>
      </div>
    );
  }

  const activeSlot = Math.min(caretIndex, CIPHER_CELL_COUNT - 1);

  return (
    <div className="space-y-1.5">
      <div
        dir="ltr"
        className="relative"
        onClick={() => {
          inputRef.current?.focus();
          syncCaret(inputRef.current);
        }}
      >
        {/* Single real input prevents focus-jump races, stale overwrites, and mobile backspace glitches */}
        <input
          id={`${idPrefix}-0`}
          ref={inputRef}
          type="text"
          inputMode="text"
          dir="ltr"
          disabled={disabled}
          value={value}
          maxLength={INVITE_CODE_MAX_LENGTH}
          autoComplete="one-time-code"
          spellCheck={false}
          aria-label={ariaLabel}
          onChange={(e) => handleTextChange(e.target.value, e.target.selectionStart)}
          onFocus={(e) => {
            setFocused(true);
            syncCaret(e.target);
          }}
          onBlur={() => setFocused(false)}
          onKeyUp={(e) => syncCaret(e.currentTarget)}
          onSelect={(e) => syncCaret(e.currentTarget)}
          onPaste={(e) => {
            e.preventDefault();
            const pasted = normalizeDigits(e.clipboardData.getData('text'))
              .toUpperCase()
              .replace(/\s+/g, '')
              .slice(0, INVITE_CODE_MAX_LENGTH);
            if (!pasted) return;
            handleTextChange(pasted, pasted.length);
          }}
          className="absolute inset-0 z-10 h-11 w-full cursor-text opacity-0 disabled:cursor-not-allowed"
        />
        <div aria-hidden="true" className="pointer-events-none grid grid-cols-8 gap-1.5">
          {Array.from({ length: CIPHER_CELL_COUNT }, (_, idx) => {
            const ch = value[idx] ?? '';
            const isActive = focused && idx === activeSlot && !disabled;
            return (
              <div
                key={`${idPrefix}-${idx}`}
                className={`flex h-11 w-full items-center justify-center rounded-xl border font-telemetry text-base font-semibold transition-colors ${
                  isActive
                    ? 'border-accent bg-accent-soft text-desk-ink ring-2 ring-accent-soft'
                    : ch
                      ? 'border-desk-line-strong bg-desk-bg/80 text-desk-ink'
                      : 'border-desk-line bg-desk-bg/50 text-desk-muted'
                }`}
              >
                {ch || placeholderHint[idx] || '·'}
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={() => {
            setRawMode(true);
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
          className="min-h-8 inline-flex items-center text-xs text-desk-muted hover:text-desk-ink underline underline-offset-4 focus-visible:outline-none focus-visible:text-accent"
        >
          {longerLabel}
        </button>
      </div>
    </div>
  );
}

export function MidnightCheckpoint({
  onAuthenticated,
}: {
  onAuthenticated?: () => void;
}) {
  const { t, now, scene, setScene } = useSettings();
  const { configured, signIn, signUp } = useAuth();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [ticker, setTicker] = useState<LobbyTickerResult | null>(null);
  const [tickerError, setTickerError] = useState<string | null>(null);

  const deadHourWhisper = isThreeThirtyThree(now);

  useEffect(() => {
    if (!configured) return;
    const client = getSupabaseClient();
    if (!client) return;

    let cancelled = false;
    const loadTicker = async () => {
      const { data, error } = await client.rpc('get_lobby_ticker');
      if (cancelled) return;
      if (error) {
        setTickerError(formatSupabaseError(error));
        return;
      }
      setTicker(data ?? null);
      setTickerError(null);
    };

    void loadTicker();
    const intervalId = window.setInterval(() => {
      void loadTicker();
    }, 30_000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [configured]);

  const localizeAuthError = (code: string): string => {
    const upper = code.toUpperCase();
    if (upper.includes('INVALID_INVITE_CODE')) return t.auth.invalidInvite;
    if (upper.includes('INVALID_CREDENTIALS')) return t.auth.invalidCredentials;
    if (upper.includes('USERNAME_TAKEN')) return t.auth.usernameTaken;
    if (upper.includes('INVALID_USERNAME')) return t.auth.usernameHint;
    if (upper.includes('INVALID_INPUT')) {
      return 'اطلاعات واردشده معتبر نیست. نام کاربری، نام نمایشی، رمز عبور و کد دعوت را بررسی کنید.';
    }
    if (upper.includes('SIGNUP_UNAVAILABLE')) {
      return 'سرویس ثبت‌نام موقتاً در دسترس نیست. چند لحظه دیگر دوباره تلاش کنید.';
    }
    if (code.toLowerCase().includes('database error saving new user')) {
      return `ثبت‌نام انجام نشد. کد دعوت و نام کاربری را بررسی کنید. (\u2066${code}\u2069)`;
    }
    return code;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!configured || submitting) return;
    setFormError(null);

    if (mode === 'signin') {
      const parsed = signInSchema.safeParse({ username, password });
      if (!parsed.success) {
        setFormError(parsed.error.issues[0]?.message ?? t.auth.invalidCredentials);
        return;
      }

      setSubmitting(true);
      const { error } = await signIn(parsed.data.username, parsed.data.password);
      setSubmitting(false);

      if (error) {
        setFormError(localizeAuthError(error));
        return;
      }
      onAuthenticated?.();
      return;
    }

    const parsed = signUpSchema.safeParse({
      username,
      displayName,
      password,
      inviteCode,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? t.auth.invalidInvite);
      return;
    }

    setSubmitting(true);
    const { error } = await signUp(parsed.data);
    setSubmitting(false);

    if (error) {
      setFormError(localizeAuthError(error));
      return;
    }
    onAuthenticated?.();
  };

  const switchMode = (next: 'signin' | 'signup') => {
    setMode(next);
    setFormError(null);
  };

  const activeCountText = ticker
    ? formatLocaleNumber(ticker.active_count, 'fa')
    : configured
      ? '—'
      : formatLocaleNumber(0, 'fa');

  const tonightDurationText = ticker
    ? formatDurationMinutes(ticker.tonight_minutes)
    : configured
      ? '—'
      : formatDurationMinutes(0);

  return (
    <div className="relative min-h-dvh w-full overflow-x-clip bg-desk-bg text-desk-ink">
      <div className="scene-backdrop" aria-hidden="true" />
      <div className="overlay-grain" aria-hidden="true" />

      {/* Top slim bar: brand wordmark + 1-click scene switcher */}
      <header className="safe-top relative z-20 flex min-h-[60px] w-full items-center justify-between gap-3 border-b border-desk-line bg-desk-bg/45 px-4 backdrop-blur-md sm:px-6">
        <div className="flex shrink-0 items-center" aria-label={t.app.name}>
          <PomoLogo size={30} />
        </div>

        <div
          role="group"
          aria-label={t.scene.label}
          className="flex shrink-0 items-center gap-1 rounded-full border border-desk-line bg-desk-surface/70 p-1 backdrop-blur-md"
        >
          {SCENE_IDS.map((sceneId) => {
            const isActive = scene === sceneId;
            return (
              <button
                key={sceneId}
                type="button"
                aria-pressed={isActive}
                aria-label={t.scene[sceneId]}
                title={t.scene[sceneId]}
                onClick={() => setScene(sceneId)}
                className={`pressable inline-flex min-h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:px-3 ${
                  isActive
                    ? 'bg-accent-soft text-accent'
                    : 'text-desk-muted hover:text-desk-ink'
                }`}
              >
                <span
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-desk-line-strong"
                  style={{ backgroundColor: SCENE_SWATCH[sceneId] }}
                  aria-hidden="true"
                />
                <span className={isActive ? 'inline' : 'hidden sm:inline'}>
                  {t.scene[sceneId]}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Centered atmospheric hero + auth card */}
      <main className="relative z-10 flex min-h-[calc(100dvh-64px)] w-full flex-col items-center justify-center gap-6 px-4 py-8 safe-bottom">
        {/* Hero heading & brand logo mark */}
        <div className="flex flex-col items-center gap-2.5 text-center">
          <PomoLogo size={88} className="mb-1" />
          <h1 className="sr-only">{t.auth.checkpointTitle}</h1>
          <p className="max-w-sm text-sm text-desk-muted">
            {t.auth.checkpointSubtitle}
          </p>
        </div>

        {/* Elevated glass auth card */}
        <section
          aria-label={t.auth.checkpointSubtitle}
          className="glass-panel w-full max-w-[440px] rounded-2xl p-6 sm:p-8"
        >
          {!configured ? (
            <div
              role="alert"
              className="space-y-4 rounded-xl border border-desk-line-strong bg-desk-bg/60 p-4 sm:p-5"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
                <div className="min-w-0 space-y-1.5">
                  <h2 className="text-sm font-semibold text-desk-ink">
                    {t.app.supabaseMissingTitle}
                  </h2>
                  <p className="text-xs text-desk-muted leading-relaxed">
                    {t.app.supabaseMissingBody}
                  </p>
                </div>
              </div>
              <div
                dir="ltr"
                className="flex items-start gap-2.5 overflow-x-auto rounded-xl border border-desk-line bg-desk-surface/80 p-3 font-telemetry text-xs text-desk-ink"
              >
                <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-desk-muted" />
                <pre className="whitespace-pre">
                  {'VITE_SUPABASE_URL=https://...\nVITE_SUPABASE_ANON_KEY=eyJ...'}
                </pre>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Rounded pill segmented toggle */}
              <div
                role="tablist"
                aria-label={`${t.auth.signInTab} / ${t.auth.signUpTab}`}
                className="grid grid-cols-2 gap-1 rounded-full border border-desk-line bg-desk-bg/60 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signin'}
                  onClick={() => switchMode('signin')}
                  className={`pressable min-h-10 rounded-full text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    mode === 'signin'
                      ? 'bg-desk-elevated text-desk-ink border border-desk-line-strong'
                      : 'text-desk-muted hover:text-desk-ink border border-transparent'
                  }`}
                >
                  {t.auth.signInTab}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => switchMode('signup')}
                  className={`pressable min-h-10 rounded-full text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    mode === 'signup'
                      ? 'bg-desk-elevated text-desk-ink border border-desk-line-strong'
                      : 'text-desk-muted hover:text-desk-ink border border-transparent'
                  }`}
                >
                  {t.auth.signUpTab}
                </button>
              </div>

              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-username"
                    className="block text-xs font-medium text-desk-muted"
                  >
                    {t.auth.username}
                  </label>
                  <input
                    id="auth-username"
                    type="text"
                    dir="ltr"
                    required
                    disabled={submitting}
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => {
                      setUsername(normalizeDigits(e.target.value));
                      if (formError) setFormError(null);
                    }}
                    placeholder="ali_24"
                    className="w-full min-h-11 rounded-xl border border-desk-line bg-desk-bg/60 px-3.5 font-telemetry text-sm text-desk-ink placeholder:text-desk-muted/70 outline-none transition-colors focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-soft disabled:opacity-50"
                  />
                  {mode === 'signup' && (
                    <p className="text-xs text-desk-muted">{t.auth.usernameHint}</p>
                  )}
                </div>

                {mode === 'signup' && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-display-name"
                      className="block text-xs font-medium text-desk-muted"
                    >
                      {t.auth.displayName}
                    </label>
                    <input
                      id="auth-display-name"
                      type="text"
                      dir="auto"
                      required
                      disabled={submitting}
                      autoComplete="name"
                      value={displayName}
                      onChange={(e) => {
                        setDisplayName(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      maxLength={40}
                      className="w-full min-h-11 rounded-xl border border-desk-line bg-desk-bg/60 px-3.5 text-sm text-desk-ink placeholder:text-desk-muted/70 outline-none transition-colors focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-soft disabled:opacity-50"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-desk-muted"
                  >
                    {t.auth.password}
                  </label>
                  <div dir="ltr" className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      required
                      disabled={submitting}
                      autoComplete={
                        mode === 'signin' ? 'current-password' : 'new-password'
                      }
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      minLength={6}
                      className="w-full min-h-11 rounded-xl border border-desk-line bg-desk-bg/60 ps-3.5 pe-11 font-telemetry text-sm text-desk-ink outline-none transition-colors focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-soft disabled:opacity-50"
                    />
                    <button
                      type="button"
                      disabled={submitting}
                      aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="pressable absolute inset-y-0 end-1 my-auto flex h-9 w-9 items-center justify-center rounded-lg text-desk-muted transition-colors hover:text-desk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {mode === 'signin' && (
                    <p className="text-xs text-desk-muted">{t.auth.forgotPasswordHint}</p>
                  )}
                </div>

                {mode === 'signup' && (
                  <div className="space-y-1.5 pt-1">
                    <label
                      htmlFor="auth-cipher-0"
                      className="flex items-center gap-1.5 text-xs font-medium text-desk-muted"
                    >
                      <KeyRound className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      <span>{t.auth.inviteCode}</span>
                    </label>
                    <SegmentedCipherInput
                      value={inviteCode}
                      onChange={(next) => {
                        setInviteCode(next);
                        if (formError) setFormError(null);
                      }}
                      disabled={submitting}
                      idPrefix="auth-cipher"
                      ariaLabel={t.auth.inviteCode}
                      placeholderHint="····-···"
                      longerLabel={t.auth.longerCode}
                      gridLabel={t.auth.gridCode}
                    />
                    <p className="text-xs text-desk-muted">{t.auth.inviteCodeHint}</p>
                  </div>
                )}

                {formError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-accent bg-accent-soft px-3.5 py-2.5 text-xs text-desk-ink break-words"
                  >
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                      aria-hidden="true"
                    />
                    <p className="min-w-0 leading-relaxed">{formError}</p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="pressable min-h-12 w-full rounded-xl bg-accent text-sm font-bold text-accent-ink transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-ink disabled:opacity-50"
                >
                  {submitting
                    ? t.app.loading
                    : mode === 'signin'
                      ? t.auth.signInSubmit
                      : t.auth.signUpSubmit}
                </button>
              </form>
            </div>
          )}
        </section>

        {/* Quiet live group status pill & subtle footnotes */}
        <div className="flex w-full max-w-[440px] flex-col items-center gap-3 text-center">
          <div className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 rounded-full border border-desk-line bg-desk-surface/65 px-4 py-2 text-xs text-desk-muted backdrop-blur-md">
            <span className="inline-flex items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  configured && ticker && ticker.active_count > 0
                    ? 'bg-accent'
                    : 'bg-desk-muted'
                }`}
                aria-hidden="true"
              />
              <span>
                <strong
                  dir="ltr"
                  className="inline-block font-semibold text-desk-ink tabular-nums"
                >
                  {activeCountText}
                </strong>{' '}
                {t.telemetry.friendsAwake}
              </span>
            </span>
            <span className="text-desk-line-strong" aria-hidden="true">
              •
            </span>
            <span>
              {t.nightShift.today}:{' '}
              <strong className="font-semibold text-desk-ink tabular-nums">
                {tonightDurationText}
              </strong>
            </span>
          </div>

          {tickerError && (
            <div
              role="alert"
              className="w-full rounded-xl border border-accent bg-accent-soft px-3.5 py-2 text-xs text-desk-ink break-words"
            >
              {tickerError}
            </div>
          )}

          {deadHourWhisper && (
            <p className="text-xs text-desk-ink">{t.telemetry.whisper333}</p>
          )}

          <p className="text-xs text-desk-muted">
            {t.auth.noPublicIndex} · {t.auth.gateTag}
          </p>
        </div>
      </main>
    </div>
  );
}
