import type { ActiveSessionRow, SessionMode } from '@/types/database';

export const PULSE_WINDOW_SECONDS = 90;
export const PULSE_EARLY_OPEN_MS = 5_000;
export const STOPWATCH_CAP_MINUTES = 240;
export const STOPWATCH_CONFIRM_MINUTES = 120;
export const TIMER_STORAGE_KEY = 'pomo.timerState.v1';

/** Returns a user-scoped localStorage key so accounts on one browser never collide. */
export function getTimerStorageKey(userId: string | null): string {
  return userId ? `${TIMER_STORAGE_KEY}.${userId}` : TIMER_STORAGE_KEY;
}

export type TimerPhase =
  | 'idle'
  | 'focusing'
  | 'pulse_window'
  | 'settling'
  | 'settled';

export type TimerOutcome = 'verified' | 'signal_lost' | 'discarded' | null;

export interface TimerPreset {
  id: string;
  label: string;
  focusMinutes: number;
  breakMinutes: number;
}

export const TIMER_PRESETS: readonly TimerPreset[] = [
  { id: '25-5', label: '25 / 5', focusMinutes: 25, breakMinutes: 5 },
  { id: '50-10', label: '50 / 10', focusMinutes: 50, breakMinutes: 10 },
  { id: '45-15', label: '45 / 15', focusMinutes: 45, breakMinutes: 15 },
];

export interface TimerSnapshot {
  phase: TimerPhase;
  sessionId: string | null;
  mode: SessionMode;
  lessonId: string | null;
  subjectId: string | null;
  eventId: string | null;
  targetMinutes: number | null;
  startedAtMs: number | null;
  targetEndsAtMs: number | null;
  pulseExpiresAtMs: number | null;
  outcome: TimerOutcome;
  settledDurationMinutes: number | null;
}

export const INITIAL_TIMER_SNAPSHOT: TimerSnapshot = {
  phase: 'idle',
  sessionId: null,
  mode: 'pomodoro',
  lessonId: null,
  subjectId: null,
  eventId: null,
  targetMinutes: 25,
  startedAtMs: null,
  targetEndsAtMs: null,
  pulseExpiresAtMs: null,
  outcome: null,
  settledDurationMinutes: null,
};

export interface TimerTickReadout {
  phase: TimerPhase;
  remainingMs: number;
  elapsedMs: number;
  pulseRemainingMs: number;
  elapsedMinutes: number;
  cappedMinutes: number;
  progress: number; // 0..1
  needsPulseRequest: boolean;
  isPulseExpired: boolean;
  needsStopwatchConfirm: boolean;
  isAtStopwatchCap: boolean;
  displayMs: number;
}

export type TimerAction =
  | {
      type: 'SYNC_ACTIVE_SESSION';
      session: ActiveSessionRow;
      nowMs: number;
    }
  | {
      type: 'OPEN_PULSE_WINDOW';
      expiresAtMs: number;
    }
  | {
      type: 'REOPEN_PULSE_WINDOW';
    }
  | {
      type: 'BEGIN_SETTLING';
    }
  | {
      type: 'SETTLE';
      outcome: Exclude<TimerOutcome, null>;
      durationMinutes: number;
    }
  | {
      type: 'TICK';
      nowMs: number;
    }
  | {
      type: 'RESET';
    };

/** Creates a fresh `TimerSnapshot` from a server `active_sessions` row. */
export function snapshotFromActiveSession(
  session: ActiveSessionRow,
  nowMs: number
): TimerSnapshot {
  const startedAtMs = new Date(session.started_at).getTime();
  const targetEndsAtMs = session.target_ends_at
    ? new Date(session.target_ends_at).getTime()
    : null;
  const pulseExpiresAtMs = session.pulse_expires_at
    ? new Date(session.pulse_expires_at).getTime()
    : null;

  let phase: TimerPhase = 'focusing';
  if (pulseExpiresAtMs !== null) {
    phase = nowMs <= pulseExpiresAtMs ? 'pulse_window' : 'settling';
  } else if (
    session.mode === 'pomodoro' &&
    targetEndsAtMs !== null &&
    nowMs >= targetEndsAtMs
  ) {
    const deadline = targetEndsAtMs + PULSE_WINDOW_SECONDS * 1000;
    phase = nowMs <= deadline ? 'pulse_window' : 'settling';
  }

  return {
    phase,
    sessionId: session.id,
    mode: session.mode,
    lessonId: session.lesson_id,
    subjectId: session.subject_id,
    eventId: session.event_id ?? null,
    targetMinutes: session.target_minutes,
    startedAtMs,
    targetEndsAtMs,
    pulseExpiresAtMs,
    outcome: null,
    settledDurationMinutes: null,
  };
}

/** Pure state reducer for Pomodoro + Stopwatch + Pulse Check lifecycle. */
export function timerReducer(
  state: TimerSnapshot,
  action: TimerAction
): TimerSnapshot {
  switch (action.type) {
    case 'SYNC_ACTIVE_SESSION':
      return snapshotFromActiveSession(action.session, action.nowMs);

    case 'OPEN_PULSE_WINDOW': {
      if (!state.sessionId) return state;
      if (state.phase === 'settling' || state.phase === 'settled') return state;
      return {
        ...state,
        phase: 'pulse_window',
        pulseExpiresAtMs: state.pulseExpiresAtMs ?? action.expiresAtMs,
      };
    }

    case 'REOPEN_PULSE_WINDOW': {
      if (!state.sessionId || state.phase !== 'settling') return state;
      return {
        ...state,
        phase: 'pulse_window',
      };
    }

    case 'BEGIN_SETTLING': {
      if (state.phase === 'idle' || state.phase === 'settled') return state;
      return {
        ...state,
        phase: 'settling',
      };
    }

    case 'SETTLE':
      return {
        ...state,
        phase: 'settled',
        outcome: action.outcome,
        settledDurationMinutes: Math.max(0, Math.min(STOPWATCH_CAP_MINUTES, action.durationMinutes)),
      };

    case 'TICK': {
      if (
        state.phase === 'pulse_window' &&
        state.pulseExpiresAtMs !== null &&
        action.nowMs > state.pulseExpiresAtMs
      ) {
        return {
          ...state,
          phase: 'settling',
        };
      }
      if (state.mode !== 'pomodoro' || state.targetEndsAtMs === null) {
        return state;
      }
      if (state.phase === 'focusing' && action.nowMs >= state.targetEndsAtMs) {
        const deadline =
          state.pulseExpiresAtMs ??
          state.targetEndsAtMs + PULSE_WINDOW_SECONDS * 1000;
        return {
          ...state,
          phase: action.nowMs <= deadline ? 'pulse_window' : 'settling',
          pulseExpiresAtMs: state.pulseExpiresAtMs ?? deadline,
        };
      }
      return state;
    }

    case 'RESET':
      return { ...INITIAL_TIMER_SNAPSHOT };
  }
}

/**
 * Computes exact live countdown/elapsed metrics from timestamps so tab switches,
 * throttling, or full browser refreshes never drift the clock.
 */
export function computeTimerReadout(
  state: TimerSnapshot,
  nowMs: number
): TimerTickReadout {
  if (state.phase === 'idle' || state.startedAtMs === null) {
    const presetMs = (state.targetMinutes ?? 25) * 60_000;
    return {
      phase: state.phase,
      remainingMs: state.mode === 'pomodoro' ? presetMs : 0,
      elapsedMs: 0,
      pulseRemainingMs: 0,
      elapsedMinutes: 0,
      cappedMinutes: 0,
      progress: 0,
      needsPulseRequest: false,
      isPulseExpired: false,
      needsStopwatchConfirm: false,
      isAtStopwatchCap: false,
      displayMs: state.mode === 'pomodoro' ? presetMs : 0,
    };
  }

  const elapsedMs = Math.max(0, nowMs - state.startedAtMs);
  const elapsedMinutes = Math.floor(elapsedMs / 60_000);
  const cappedMinutes = Math.min(STOPWATCH_CAP_MINUTES, elapsedMinutes);

  if (state.mode === 'stopwatch') {
    const capMs = STOPWATCH_CAP_MINUTES * 60_000;
    const pulseRemainingMs =
      state.phase === 'pulse_window' && state.pulseExpiresAtMs !== null
        ? Math.max(0, state.pulseExpiresAtMs - nowMs)
        : 0;
    const isPulseExpired =
      state.pulseExpiresAtMs !== null &&
      (state.phase === 'pulse_window' || state.phase === 'settling') &&
      nowMs > state.pulseExpiresAtMs;
    return {
      phase: state.phase,
      remainingMs: 0,
      elapsedMs,
      pulseRemainingMs,
      elapsedMinutes,
      cappedMinutes,
      progress: Math.min(1, elapsedMs / capMs),
      needsPulseRequest: false,
      isPulseExpired,
      needsStopwatchConfirm: elapsedMinutes >= STOPWATCH_CONFIRM_MINUTES,
      isAtStopwatchCap: elapsedMinutes >= STOPWATCH_CAP_MINUTES,
      displayMs:
        state.phase === 'pulse_window' && state.pulseExpiresAtMs !== null
          ? pulseRemainingMs
          : Math.min(elapsedMs, capMs),
    };
  }

  // Pomodoro mode
  const targetEndsAtMs =
    state.targetEndsAtMs ??
    state.startedAtMs + (state.targetMinutes ?? 25) * 60_000;
  const totalMs = Math.max(1, targetEndsAtMs - state.startedAtMs);
  const remainingMs = Math.max(0, targetEndsAtMs - nowMs);
  const progress = Math.min(1, Math.max(0, elapsedMs / totalMs));

  const pulseDeadline =
    state.pulseExpiresAtMs ?? targetEndsAtMs + PULSE_WINDOW_SECONDS * 1000;
  const pulseRemainingMs =
    state.phase === 'pulse_window' || nowMs >= targetEndsAtMs
      ? Math.max(0, pulseDeadline - nowMs)
      : PULSE_WINDOW_SECONDS * 1000;

  const needsPulseRequest =
    state.phase === 'focusing' && nowMs >= targetEndsAtMs - PULSE_EARLY_OPEN_MS;
  const isPulseExpired =
    (state.phase === 'pulse_window' ||
      state.phase === 'focusing' ||
      state.phase === 'settling') &&
    nowMs > pulseDeadline;

  return {
    phase: state.phase,
    remainingMs,
    elapsedMs,
    pulseRemainingMs,
    elapsedMinutes,
    cappedMinutes,
    progress,
    needsPulseRequest,
    isPulseExpired,
    needsStopwatchConfirm: false,
    isAtStopwatchCap: false,
    displayMs: state.phase === 'pulse_window' ? pulseRemainingMs : remainingMs,
  };
}

/** Formats milliseconds into `MM:SS` or `HH:MM:SS` (LTR tabular mono). */
export function formatClockMs(ms: number, options?: { forceHours?: boolean }): string {
  const safeMs = Math.max(0, Math.ceil(Number.isFinite(ms) ? ms : 0));
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0 || options?.forceHours) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

/* -------------------------------------------------------------------------- */
/*                           localStorage Persistence                         */
/* -------------------------------------------------------------------------- */

export function saveTimerSnapshot(
  snapshot: TimerSnapshot,
  storageKey: string = TIMER_STORAGE_KEY
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (snapshot.phase === 'idle') {
      localStorage.removeItem(storageKey);
      return;
    }
    localStorage.setItem(storageKey, JSON.stringify(snapshot));
  } catch {
    // Storage quota or privacy mode; server active_sessions remains source of truth.
  }
}

export function loadTimerSnapshot(
  nowMs: number = Date.now(),
  storageKey: string = TIMER_STORAGE_KEY
): TimerSnapshot | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TimerSnapshot>;
    if (
      !parsed ||
      typeof parsed.sessionId !== 'string' ||
      (parsed.mode !== 'pomodoro' && parsed.mode !== 'stopwatch')
    ) {
      return null;
    }

    const base: TimerSnapshot = {
      ...INITIAL_TIMER_SNAPSHOT,
      ...parsed,
    };

    if (base.phase === 'settled' || base.phase === 'idle') {
      return null;
    }
    return timerReducer(base, { type: 'TICK', nowMs });
  } catch {
    return null;
  }
}

export function clearTimerSnapshot(storageKey: string = TIMER_STORAGE_KEY): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(storageKey);
  } catch {
    // Ignore storage errors.
  }
}
