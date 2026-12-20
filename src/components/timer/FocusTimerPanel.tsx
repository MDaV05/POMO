import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  Coffee,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  RotateCcw,
  ShieldAlert,
  Square,
  Timer,
  X,
} from 'lucide-react';
import {
  formatCalendarError,
  isCalendarErrorCode,
} from '@/components/calendar/calendarErrors';
import { useAuth } from '@/contexts/AuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import { canStartFocusForEvent } from '@/lib/calendar';
import {
  formatDurationMinutes,
  formatLocaleNumber,
  normalizeDigits,
} from '@/lib/dates';
import { formatSupabaseError, requireSupabase } from '@/lib/supabase';
import {
  clearTimerSnapshot,
  computeTimerReadout,
  formatClockMs,
  getTimerStorageKey,
  INITIAL_TIMER_SNAPSHOT,
  loadTimerSnapshot,
  saveTimerSnapshot,
  STOPWATCH_CAP_MINUTES,
  TIMER_PRESETS,
  timerReducer,
} from '@/lib/timerEngine';
import { pomodoroMinutesSchema } from '@/lib/validation';
import type {
  ActiveSessionRow,
  ClaimPomodoroSessionResult,
  RequestPulseCheckResult,
  SessionMode,
  StopStudySessionResult,
} from '@/types/database';
import { AmbientAudioBar } from './AmbientAudioBar';
import { NightShiftTimeline } from './NightShiftTimeline';
import { PulseCheckModal } from './PulseCheckModal';

export interface FocusTimerPanelProps {
  initialLessonId?: string | null;
  initialSubjectId?: string | null;
  initialEventId?: string | null;
  onSessionSettled?: () => void;
  onOpenPanel?: () => void;
  panelOpen?: boolean;
  upcomingSlot?: ReactNode;
}

const BREAK_PRESETS = [5, 10, 15] as const;
const PULSE_RETRY_BACKOFF_MS = 3_000;
const RING_SIZE = 360;
const RING_RADIUS = 162;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function isErrorCode(message: string, code: string): boolean {
  return message.toUpperCase().includes(code);
}

/** Balanced centered tabular numerals with softer opacity colons. */
function CenteredClock({ text }: { text: string }) {
  const isLong = text.length > 5;
  return (
    <div
      dir="ltr"
      aria-live="off"
      className={`select-none font-semibold tracking-tight tabular-nums leading-none text-desk-ink ${
        isLong
          ? 'text-[44px] sm:text-[54px] md:text-[62px]'
          : 'text-[60px] sm:text-[74px] md:text-[84px]'
      }`}
    >
      {text.split('').map((ch, idx) => (
        <span
          key={idx}
          className={
            ch === ':'
              ? 'mx-[0.03em] inline-block text-desk-ink opacity-45'
              : 'inline-block'
          }
        >
          {ch}
        </span>
      ))}
    </div>
  );
}

/** Generous circular SVG progress ring sweeping clockwise from 12 o'clock. */
function TimerProgressRing({
  label,
  progress,
  idle,
  outcome,
  pulse,
  children,
}: {
  label: string;
  progress: number;
  idle: boolean;
  outcome: 'verified' | 'signal_lost' | 'discarded' | null;
  pulse: boolean;
  children: ReactNode;
}) {
  const clamped = Math.min(1, Math.max(0, progress));
  const pct = Math.round(clamped * 100);
  const strokeDashoffset = idle
    ? 0
    : RING_CIRCUMFERENCE * (1 - clamped);

  const isFailed = outcome === 'signal_lost';
  const isDiscarded = outcome === 'discarded';

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={idle ? 0 : pct}
      aria-valuemin={0}
      aria-valuemax={100}
      className="relative h-[272px] w-[272px] shrink-0 sm:h-[320px] sm:w-[320px] md:h-[356px] md:w-[356px]"
    >
      <svg
        viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
        className="h-full w-full"
        aria-hidden="true"
      >
        {/* Background track */}
        <circle
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={RING_RADIUS}
          fill="none"
          stroke="var(--line-strong)"
          strokeWidth={5.5}
        />

        {/* Active progress arc */}
        {!isDiscarded && (
          <circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={6}
            strokeLinecap="round"
            strokeDasharray={isFailed ? '10 12' : RING_CIRCUMFERENCE}
            strokeDashoffset={isFailed ? 0 : strokeDashoffset}
            transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
            opacity={idle ? 0.36 : isFailed ? 0.55 : 1}
            className={pulse ? 'animate-pulse-soft' : undefined}
            style={{
              filter:
                idle || isFailed
                  ? 'drop-shadow(0 0 8px var(--accent-soft))'
                  : 'drop-shadow(0 0 14px var(--accent-soft))',
              transition:
                'stroke-dashoffset 450ms linear, opacity 220ms var(--ease-out)',
            }}
          />
        )}
      </svg>

      {/* Centered clock & quiet subtitle inside the ring */}
      <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
        {children}
      </div>
    </div>
  );
}

export function FocusTimerPanel({
  initialLessonId = null,
  initialSubjectId = null,
  initialEventId = null,
  onSessionSettled,
  onOpenPanel,
  panelOpen = false,
  upcomingSlot,
}: FocusTimerPanelProps) {
  const { t, setLightsOut, ambientEngine, now } = useSettings();
  const { user, refreshProfile } = useAuth();
  const {
    lessons,
    subjectsByLesson,
    myActiveSession,
    calendarEvents,
    calendarEventsLoading,
    loading: studyLiveLoading,
    refreshAll,
    refreshActiveSessions,
    refreshCalendarEvents,
    refreshIncidents,
  } = useStudyLive();

  const timerStorageKey = useMemo(
    () => getTimerStorageKey(user?.id ?? null),
    [user?.id]
  );

  // Pin persistence to the userId this panel mounted for so a direct A->B swap
  // can never write A's snapshot into B's storage key before unmount completes.
  const mountedForUserIdRef = useRef<string | null>(user?.id ?? null);

  const [snapshot, dispatch] = useReducer(
    timerReducer,
    timerStorageKey,
    (key) => loadTimerSnapshot(Date.now(), key) ?? INITIAL_TIMER_SNAPSHOT
  );

  const [selectedMode, setSelectedMode] = useState<SessionMode>(snapshot.mode);
  const [targetMinutes, setTargetMinutes] = useState<number>(
    snapshot.targetMinutes ?? 25
  );
  const [customMinutesInput, setCustomMinutesInput] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(
    snapshot.phase !== 'idle' ? snapshot.lessonId : initialLessonId
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(
    snapshot.phase !== 'idle' ? snapshot.subjectId : initialSubjectId
  );
  const [selectedEventId, setSelectedEventId] = useState<string | null>(
    snapshot.phase !== 'idle' ? snapshot.eventId : initialEventId
  );

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmLongRun, setConfirmLongRun] = useState(false);

  const [pulseModalOpen, setPulseModalOpen] = useState(false);
  const [pulseCode, setPulseCode] = useState<string | null>(null);
  const [pulseSubmitting, setPulseSubmitting] = useState(false);
  const [pulseError, setPulseError] = useState<string | null>(null);
  const [pulseNotice, setPulseNotice] = useState<string | null>(null);

  const [breakDurationMinutes, setBreakDurationMinutes] = useState<number | null>(null);
  const [breakEndsAtMs, setBreakEndsAtMs] = useState<number | null>(null);
  const [lessonMenuOpen, setLessonMenuOpen] = useState(false);

  const originalTitleRef = useRef<string>(t.app.name);
  const lessonMenuRef = useRef<HTMLDivElement>(null);
  const lessonTriggerRef = useRef<HTMLButtonElement>(null);
  const pendingStartSessionIdRef = useRef<string | null>(null);
  const pulseRequestInFlightRef = useRef(false);
  const pulseRequestedSessionRef = useRef<string | null>(null);
  const pulseRetryAfterRef = useRef<number>(0);
  const pulseRetryTimerRef = useRef<number | null>(null);
  const expireInFlightSessionRef = useRef<string | null>(null);
  const expireRetryAfterRef = useRef<number>(0);
  const expireRetryTimerRef = useRef<number | null>(null);
  const breakChimeFiredRef = useRef(false);
  const handleStartRef = useRef<() => Promise<void>>(async () => {});
  const handleStopClickRef = useRef<() => void>(() => {});

  const clearPulseRetryTimer = useCallback(() => {
    if (pulseRetryTimerRef.current !== null) {
      window.clearTimeout(pulseRetryTimerRef.current);
      pulseRetryTimerRef.current = null;
    }
  }, []);

  const clearExpireRetryTimer = useCallback(() => {
    if (expireRetryTimerRef.current !== null) {
      window.clearTimeout(expireRetryTimerRef.current);
      expireRetryTimerRef.current = null;
    }
  }, []);

  const closeLessonMenu = useCallback((restoreFocus = false) => {
    setLessonMenuOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        lessonTriggerRef.current?.focus();
      });
    }
  }, []);

  useEffect(() => {
    return () => {
      clearPulseRetryTimer();
      clearExpireRetryTimer();
    };
  }, [clearPulseRetryTimer, clearExpireRetryTimer]);

  useEffect(() => {
    if (typeof document !== 'undefined' && document.title) {
      originalTitleRef.current = document.title;
    }
  }, []);

  useEffect(() => {
    if (snapshot.phase !== 'idle') return;
    if (initialLessonId !== undefined) {
      setSelectedLessonId(initialLessonId ?? null);
    }
    if (initialSubjectId !== undefined) {
      setSelectedSubjectId(initialSubjectId ?? null);
    }
  }, [initialLessonId, initialSubjectId, snapshot.phase]);

  useEffect(() => {
    if (snapshot.phase !== 'idle') return;
    if (initialEventId !== undefined) {
      setSelectedEventId(initialEventId ?? null);
    }
  }, [initialEventId, snapshot.phase]);

  const availableSubjects = useMemo(() => {
    const activeLessonId =
      snapshot.phase === 'idle' ? selectedLessonId : snapshot.lessonId;
    if (!activeLessonId) return [];
    return subjectsByLesson[activeLessonId] ?? [];
  }, [selectedLessonId, snapshot.phase, snapshot.lessonId, subjectsByLesson]);

  useEffect(() => {
    if (snapshot.phase !== 'idle') return;
    if (studyLiveLoading) return;
    if (!selectedSubjectId) return;
    if (selectedLessonId && lessons.length === 0) return;
    const stillValid = availableSubjects.some((s) => s.id === selectedSubjectId);
    if (!stillValid) {
      setSelectedSubjectId(null);
    }
  }, [
    availableSubjects,
    lessons.length,
    selectedLessonId,
    selectedSubjectId,
    snapshot.phase,
    studyLiveLoading,
  ]);

  // Reconcile local snapshot with server myActiveSession
  useEffect(() => {
    if ((user?.id ?? null) !== mountedForUserIdRef.current) return;
    if (studyLiveLoading) return;

    if (myActiveSession) {
      if (pendingStartSessionIdRef.current === myActiveSession.id) {
        pendingStartSessionIdRef.current = null;
      }

      if (
        snapshot.sessionId === myActiveSession.id &&
        (snapshot.phase === 'settling' || snapshot.phase === 'settled')
      ) {
        return;
      }

      const needsSync =
        snapshot.sessionId !== myActiveSession.id ||
        snapshot.phase === 'idle' ||
        (myActiveSession.pulse_expires_at !== null &&
          snapshot.pulseExpiresAtMs !==
            new Date(myActiveSession.pulse_expires_at).getTime());

      if (needsSync) {
        setActionError(null);
        setConfirmLongRun(false);
        setBreakEndsAtMs(null);
        setBreakDurationMinutes(null);
        dispatch({
          type: 'SYNC_ACTIVE_SESSION',
          session: myActiveSession,
          nowMs: Date.now(),
        });
      }
      return;
    }

    if (
      (snapshot.phase === 'focusing' || snapshot.phase === 'pulse_window') &&
      snapshot.sessionId !== pendingStartSessionIdRef.current
    ) {
      clearTimerSnapshot(timerStorageKey);
      setPulseModalOpen(false);
      setPulseCode(null);
      setPulseError(null);
      setPulseNotice(null);
      setConfirmLongRun(false);
      dispatch({ type: 'RESET' });
    }
  }, [
    user?.id,
    myActiveSession,
    studyLiveLoading,
    snapshot.sessionId,
    snapshot.phase,
    snapshot.pulseExpiresAtMs,
    timerStorageKey,
  ]);

  useEffect(() => {
    if ((user?.id ?? null) !== mountedForUserIdRef.current) return;
    if (snapshot.phase === 'idle' || snapshot.phase === 'settled') {
      clearTimerSnapshot(timerStorageKey);
      return;
    }
    saveTimerSnapshot(snapshot, timerStorageKey);
  }, [snapshot, timerStorageKey, user?.id]);

  const isBreakActive = breakEndsAtMs !== null;
  const isTimerLive =
    snapshot.phase === 'focusing' || snapshot.phase === 'pulse_window';

  // Screen Wake Lock while focusing or in pulse window (fails silently where unsupported).
  useEffect(() => {
    if (!isTimerLive) return;
    if (
      typeof navigator === 'undefined' ||
      typeof document === 'undefined' ||
      !('wakeLock' in navigator) ||
      typeof navigator.wakeLock?.request !== 'function'
    ) {
      return;
    }

    let cancelled = false;
    let sentinel: WakeLockSentinel | null = null;

    const releaseWakeLock = () => {
      if (!sentinel) return;
      const current = sentinel;
      sentinel = null;
      try {
        void current.release().catch(() => {});
      } catch {
        // Ignore wake lock release errors.
      }
    };

    const requestWakeLock = async () => {
      if (cancelled || document.visibilityState !== 'visible' || sentinel) {
        return;
      }
      try {
        const next = await navigator.wakeLock.request('screen');
        if (cancelled || document.visibilityState !== 'visible') {
          void next.release().catch(() => {});
          return;
        }
        sentinel = next;
        next.addEventListener('release', () => {
          if (sentinel === next) sentinel = null;
        });
      } catch {
        // Unsupported environment or rejected by battery/policy; ignore quietly.
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void requestWakeLock();
      } else {
        releaseWakeLock();
      }
    };

    void requestWakeLock();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      releaseWakeLock();
    };
  }, [isTimerLive]);

  useEffect(() => {
    if (!isTimerLive && !isBreakActive) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(id);
  }, [isTimerLive, isBreakActive]);

  const displayState = useMemo(() => {
    if (snapshot.phase === 'idle') {
      return {
        ...snapshot,
        mode: selectedMode,
        eventId: selectedEventId,
        targetMinutes: selectedMode === 'pomodoro' ? targetMinutes : null,
      };
    }
    return snapshot;
  }, [snapshot, selectedMode, selectedEventId, targetMinutes]);

  const readout = useMemo(
    () => computeTimerReadout(displayState, nowMs),
    [displayState, nowMs]
  );

  const breakRemainingMs =
    breakEndsAtMs !== null ? Math.max(0, breakEndsAtMs - nowMs) : 0;
  const breakProgress =
    breakEndsAtMs !== null && breakDurationMinutes
      ? Math.min(1, Math.max(0, 1 - breakRemainingMs / (breakDurationMinutes * 60_000)))
      : 0;

  useEffect(() => {
    if (breakEndsAtMs === null) return;
    if (nowMs >= breakEndsAtMs && !breakChimeFiredRef.current) {
      breakChimeFiredRef.current = true;
      ambientEngine.playPulseChime();
      setBreakEndsAtMs(null);
      setBreakDurationMinutes(null);
    }
  }, [breakEndsAtMs, nowMs, ambientEngine]);

  // Document title sync (Persian only)
  useEffect(() => {
    if (typeof document === 'undefined') return;

    if (snapshot.phase === 'pulse_window') {
      document.title = `! ${t.pulse.title} · ${originalTitleRef.current}`;
    } else if (snapshot.phase === 'focusing') {
      document.title = `${formatClockMs(readout.displayMs)} · ${t.app.name}`;
    } else if (breakEndsAtMs !== null && breakRemainingMs > 0) {
      document.title = `${formatClockMs(breakRemainingMs)} · ${t.timer.breakLabel}`;
    } else {
      document.title = originalTitleRef.current;
    }
  }, [
    snapshot.phase,
    readout.displayMs,
    breakEndsAtMs,
    breakRemainingMs,
    t.pulse.title,
    t.app.name,
    t.timer.breakLabel,
  ]);

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') {
        document.title = originalTitleRef.current;
      }
    };
  }, []);

  const triggerPulseCheck = useCallback(
    async (sessionId: string, options?: { notice?: string | null }) => {
      if (pulseRequestInFlightRef.current) return;
      pulseRequestInFlightRef.current = true;
      pulseRequestedSessionRef.current = sessionId;
      clearPulseRetryTimer();
      setActionError(null);
      setPulseError(null);

      try {
        const supabase = requireSupabase();
        const { data, error } = await supabase.rpc('request_pulse_check', {
          p_session_id: sessionId,
        });
        if (error) {
          const msg = formatSupabaseError(error);
          if (isErrorCode(msg, 'SESSION_NOT_FOUND')) {
            clearTimerSnapshot(timerStorageKey);
            pulseRequestedSessionRef.current = null;
            pulseRetryAfterRef.current = 0;
            expireInFlightSessionRef.current = null;
            expireRetryAfterRef.current = 0;
            clearExpireRetryTimer();
            setPulseModalOpen(false);
            setPulseCode(null);
            setPulseNotice(null);
            setLightsOut(false);
            dispatch({ type: 'RESET' });
            void refreshAll();
            return;
          }
          // Allow auto-retry after a short backoff (e.g., PULSE_TOO_EARLY / transient network error).
          pulseRequestedSessionRef.current = null;
          pulseRetryAfterRef.current = Date.now() + PULSE_RETRY_BACKOFF_MS;
          pulseRetryTimerRef.current = window.setTimeout(() => {
            pulseRetryTimerRef.current = null;
            setNowMs(Date.now());
          }, PULSE_RETRY_BACKOFF_MS);
          setActionError(msg);
          return;
        }

        const result = data as unknown as RequestPulseCheckResult;
        const expiresAtMs = new Date(result.expires_at).getTime();
        pulseRetryAfterRef.current = 0;
        if (options?.notice !== undefined) {
          setPulseNotice(options.notice);
        }
        setPulseCode(result.pulse_code);
        dispatch({ type: 'OPEN_PULSE_WINDOW', expiresAtMs });
        setPulseModalOpen(true);
        ambientEngine.playPulseChime();
      } catch (err) {
        pulseRequestedSessionRef.current = null;
        pulseRetryAfterRef.current = Date.now() + PULSE_RETRY_BACKOFF_MS;
        pulseRetryTimerRef.current = window.setTimeout(() => {
          pulseRetryTimerRef.current = null;
          setNowMs(Date.now());
        }, PULSE_RETRY_BACKOFF_MS);
        setActionError(formatSupabaseError(err));
      } finally {
        pulseRequestInFlightRef.current = false;
      }
    },
    [
      ambientEngine,
      clearExpireRetryTimer,
      clearPulseRetryTimer,
      refreshAll,
      setLightsOut,
      timerStorageKey,
    ]
  );

  const handlePulseExpire = useCallback(async () => {
    const sessionId = snapshot.sessionId;
    if (!sessionId || expireInFlightSessionRef.current === sessionId) return;
    expireInFlightSessionRef.current = sessionId;
    clearExpireRetryTimer();
    setPulseSubmitting(true);
    setPulseError(null);

    try {
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('fail_pulse_check', {
        p_session_id: sessionId,
      });

      if (error) {
        const msg = formatSupabaseError(error);
        if (isErrorCode(msg, 'PULSE_NOT_EXPIRED')) {
          // Server clock says pulse window is still active; stay in pulse phase and retry shortly.
          expireInFlightSessionRef.current = null;
          expireRetryAfterRef.current = Date.now() + PULSE_RETRY_BACKOFF_MS;
          expireRetryTimerRef.current = window.setTimeout(() => {
            expireRetryTimerRef.current = null;
            setNowMs(Date.now());
          }, PULSE_RETRY_BACKOFF_MS);
          dispatch({ type: 'REOPEN_PULSE_WINDOW' });
          void refreshActiveSessions();
          return;
        }
        if (isErrorCode(msg, 'SESSION_NOT_FOUND')) {
          // Session already disappeared server-side; reset to idle cleanly instead of false signal_lost.
          clearTimerSnapshot(timerStorageKey);
          pulseRequestedSessionRef.current = null;
          pulseRetryAfterRef.current = 0;
          clearPulseRetryTimer();
          expireInFlightSessionRef.current = null;
          expireRetryAfterRef.current = 0;
          setPulseModalOpen(false);
          setPulseCode(null);
          setPulseError(null);
          setPulseNotice(null);
          setConfirmLongRun(false);
          setLightsOut(false);
          dispatch({ type: 'RESET' });
          await refreshAll();
          return;
        }
        setPulseError(msg);
        setActionError(msg);
        expireInFlightSessionRef.current = null;
        expireRetryAfterRef.current = Date.now() + PULSE_RETRY_BACKOFF_MS;
        expireRetryTimerRef.current = window.setTimeout(() => {
          expireRetryTimerRef.current = null;
          setNowMs(Date.now());
        }, PULSE_RETRY_BACKOFF_MS);
        return;
      }

      clearTimerSnapshot(timerStorageKey);
      expireRetryAfterRef.current = 0;
      setPulseModalOpen(false);
      setPulseCode(null);
      setPulseNotice(null);
      setConfirmLongRun(false);
      setLightsOut(false);
      dispatch({ type: 'SETTLE', outcome: 'signal_lost', durationMinutes: 0 });
      await Promise.all([
        refreshActiveSessions(),
        refreshCalendarEvents(),
        refreshIncidents(),
        refreshProfile(),
      ]);
      onSessionSettled?.();
    } catch (err) {
      const msg = formatSupabaseError(err);
      setPulseError(msg);
      setActionError(msg);
      expireInFlightSessionRef.current = null;
      expireRetryAfterRef.current = Date.now() + PULSE_RETRY_BACKOFF_MS;
      expireRetryTimerRef.current = window.setTimeout(() => {
        expireRetryTimerRef.current = null;
        setNowMs(Date.now());
      }, PULSE_RETRY_BACKOFF_MS);
    } finally {
      setPulseSubmitting(false);
    }
  }, [
    snapshot.sessionId,
    clearExpireRetryTimer,
    clearPulseRetryTimer,
    refreshAll,
    refreshActiveSessions,
    refreshCalendarEvents,
    refreshIncidents,
    refreshProfile,
    onSessionSettled,
    setLightsOut,
    timerStorageKey,
  ]);

  useEffect(() => {
    if (!snapshot.sessionId || snapshot.phase === 'settled' || snapshot.phase === 'idle') {
      return;
    }

    if (readout.isPulseExpired) {
      if (Date.now() >= expireRetryAfterRef.current) {
        void handlePulseExpire();
      }
      return;
    }

    const shouldRequest =
      (readout.needsPulseRequest ||
        (snapshot.phase === 'pulse_window' && pulseCode === null)) &&
      pulseRequestedSessionRef.current !== snapshot.sessionId &&
      Date.now() >= pulseRetryAfterRef.current;

    if (shouldRequest) {
      void triggerPulseCheck(snapshot.sessionId);
    }
  }, [
    snapshot.sessionId,
    snapshot.phase,
    pulseCode,
    readout.needsPulseRequest,
    readout.isPulseExpired,
    nowMs,
    triggerPulseCheck,
    handlePulseExpire,
  ]);

  async function handleStart() {
    setActionError(null);
    setCustomError(null);
    setConfirmLongRun(false);
    setBreakEndsAtMs(null);
    setBreakDurationMinutes(null);

    let resolvedTarget: number | null = null;
    if (selectedMode === 'pomodoro') {
      const candidate =
        customMinutesInput.trim().length > 0 ? customMinutesInput : targetMinutes;
      const parsed = pomodoroMinutesSchema.safeParse(candidate);
      if (!parsed.success) {
        setCustomError(parsed.error.issues[0]?.message ?? t.err.unknown);
        return;
      }
      resolvedTarget = parsed.data;
      setTargetMinutes(resolvedTarget);
      setCustomMinutesInput('');
    }

    setActionBusy(true);
    try {
      const supabase = requireSupabase();
      const { data, error } = await supabase.rpc('start_study_session', {
        p_mode: selectedMode,
        p_lesson_id: selectedLessonId,
        p_subject_id: selectedLessonId ? selectedSubjectId : null,
        p_target_minutes: resolvedTarget,
        p_event_id: selectedEventId,
      });

      if (error) {
        const raw = formatSupabaseError(error);
        setActionError(
          isCalendarErrorCode(raw)
            ? formatCalendarError(raw, t.err.unknown, t)
            : raw
        );
        return;
      }

      const row = data as unknown as ActiveSessionRow;
      pendingStartSessionIdRef.current = row.id;
      pulseRequestedSessionRef.current = null;
      pulseRetryAfterRef.current = 0;
      clearPulseRetryTimer();
      expireInFlightSessionRef.current = null;
      expireRetryAfterRef.current = 0;
      clearExpireRetryTimer();
      setPulseCode(null);
      setPulseError(null);
      setPulseNotice(null);
      setPulseModalOpen(false);
      ambientEngine.playUiClick();
      setLightsOut(true);
      dispatch({
        type: 'SYNC_ACTIVE_SESSION',
        session: row,
        nowMs: Date.now(),
      });
      await refreshActiveSessions();
    } catch (err) {
      const raw = formatSupabaseError(err);
      setActionError(
        isCalendarErrorCode(raw)
          ? formatCalendarError(raw, t.err.unknown, t)
          : raw
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handlePulseSubmit(code: string) {
    if (!snapshot.sessionId || pulseSubmitting) return;
    setPulseSubmitting(true);
    setPulseError(null);
    setActionError(null);

    try {
      const supabase = requireSupabase();
      const { data, error } = await supabase.rpc('claim_pomodoro_session', {
        p_session_id: snapshot.sessionId,
        p_submitted_code: code,
      });

      if (error) {
        const msg = formatSupabaseError(error);
        if (isErrorCode(msg, 'INVALID_PULSE_CODE')) {
          setPulseError(t.pulse.wrongCode);
          return;
        }
        if (isErrorCode(msg, 'PULSE_EXPIRED')) {
          void handlePulseExpire();
          return;
        }
        setPulseError(msg);
        return;
      }

      const result = data as unknown as ClaimPomodoroSessionResult;
      ambientEngine.playUiClick();
      clearTimerSnapshot(timerStorageKey);
      pulseRetryAfterRef.current = 0;
      clearPulseRetryTimer();
      expireRetryAfterRef.current = 0;
      clearExpireRetryTimer();
      setPulseModalOpen(false);
      setPulseCode(null);
      setPulseNotice(null);
      setLightsOut(false);
      dispatch({
        type: 'SETTLE',
        outcome: 'verified',
        durationMinutes: result.duration_minutes,
      });
      await Promise.all([
        refreshActiveSessions(),
        refreshCalendarEvents(),
        refreshIncidents(),
        refreshProfile(),
      ]);
      onSessionSettled?.();
    } catch (err) {
      setPulseError(formatSupabaseError(err));
    } finally {
      setPulseSubmitting(false);
    }
  }

  async function executeStop() {
    if (!snapshot.sessionId || actionBusy) return;
    setActionBusy(true);
    setActionError(null);

    try {
      const supabase = requireSupabase();
      const { data, error } = await supabase.rpc('stop_study_session', {
        p_session_id: snapshot.sessionId,
      });

      if (error) {
        const msg = formatSupabaseError(error);
        if (isErrorCode(msg, 'PULSE_REQUIRED')) {
          setConfirmLongRun(false);
          setPulseNotice(t.err.pulseRequired);
          if (pulseCode) {
            setPulseModalOpen(true);
          } else {
            pulseRetryAfterRef.current = 0;
            clearPulseRetryTimer();
            await triggerPulseCheck(snapshot.sessionId, {
              notice: t.err.pulseRequired,
            });
          }
          return;
        }
        setActionError(msg);
        return;
      }

      const result = data as unknown as StopStudySessionResult;
      ambientEngine.playUiClick();
      clearTimerSnapshot(timerStorageKey);
      pulseRetryAfterRef.current = 0;
      clearPulseRetryTimer();
      expireRetryAfterRef.current = 0;
      clearExpireRetryTimer();
      setPulseNotice(null);
      setConfirmLongRun(false);
      setLightsOut(false);
      dispatch({
        type: 'SETTLE',
        outcome: result.status,
        durationMinutes: result.duration_minutes,
      });
      await Promise.all([
        refreshActiveSessions(),
        refreshCalendarEvents(),
        refreshIncidents(),
        refreshProfile(),
      ]);
      onSessionSettled?.();
    } catch (err) {
      setActionError(formatSupabaseError(err));
    } finally {
      setActionBusy(false);
    }
  }

  function handleStopClick() {
    if (!snapshot.sessionId) return;

    if (snapshot.phase === 'pulse_window' || readout.needsPulseRequest) {
      if (pulseCode) {
        setPulseModalOpen(true);
      } else {
        pulseRetryAfterRef.current = 0;
        clearPulseRetryTimer();
        void triggerPulseCheck(snapshot.sessionId);
      }
      return;
    }

    if (
      snapshot.mode === 'stopwatch' &&
      readout.needsStopwatchConfirm &&
      !confirmLongRun
    ) {
      setConfirmLongRun(true);
      return;
    }

    void executeStop();
  }

  function startBreakTimer(minutes: number) {
    breakChimeFiredRef.current = false;
    setBreakDurationMinutes(minutes);
    setBreakEndsAtMs(Date.now() + minutes * 60_000);
    ambientEngine.playUiClick();
  }

  function cancelBreakTimer() {
    setBreakEndsAtMs(null);
    setBreakDurationMinutes(null);
    ambientEngine.playUiClick();
  }

  function handleResetSettled() {
    pulseRequestedSessionRef.current = null;
    pulseRetryAfterRef.current = 0;
    clearPulseRetryTimer();
    expireInFlightSessionRef.current = null;
    expireRetryAfterRef.current = 0;
    clearExpireRetryTimer();
    setActionError(null);
    setPulseError(null);
    setPulseNotice(null);
    setPulseCode(null);
    setConfirmLongRun(false);
    setSelectedEventId(null);
    setLightsOut(false);
    dispatch({ type: 'RESET' });
  }

  handleStartRef.current = handleStart;
  handleStopClickRef.current = handleStopClick;

  const activeEventId =
    snapshot.phase === 'idle' ? selectedEventId : snapshot.eventId;
  const boundEvent = useMemo(
    () =>
      activeEventId
        ? calendarEvents.find((event) => event.id === activeEventId) ?? null
        : null,
    [activeEventId, calendarEvents]
  );
  const idleEventEligibility = useMemo(() => {
    if (!boundEvent || snapshot.phase !== 'idle') return null;
    return canStartFocusForEvent(
      boundEvent,
      now.getTime(),
      boundEvent.is_joined || boundEvent.is_owner
    );
  }, [boundEvent, snapshot.phase, now]);

  const isMissingBoundEvent = Boolean(
    snapshot.phase === 'idle' &&
      selectedEventId &&
      !studyLiveLoading &&
      !calendarEventsLoading &&
      !boundEvent
  );

  const idleEventBlockReason = isMissingBoundEvent
    ? t.calendar.missingEvent
    : idleEventEligibility && !idleEventEligibility.allowed
      ? idleEventEligibility.reason === 'not_joined'
        ? t.calendar.joinRequired
        : idleEventEligibility.reason === 'too_early'
          ? t.calendar.tooEarly
          : idleEventEligibility.reason === 'ended'
            ? t.calendar.ended
            : t.calendar.eventUnavailable
      : null;

  const activeLesson = useMemo(() => {
    const id = snapshot.phase === 'idle' ? selectedLessonId : snapshot.lessonId;
    return id ? lessons.find((l) => l.id === id) ?? null : null;
  }, [lessons, selectedLessonId, snapshot.phase, snapshot.lessonId]);

  const activeSubject = useMemo(() => {
    const id = snapshot.phase === 'idle' ? selectedSubjectId : snapshot.subjectId;
    if (!id) return null;
    return availableSubjects.find((s) => s.id === id) ?? null;
  }, [availableSubjects, selectedSubjectId, snapshot.phase, snapshot.subjectId]);

  const dialClockText =
    breakEndsAtMs !== null
      ? formatClockMs(breakRemainingMs)
      : snapshot.phase === 'settled'
        ? formatClockMs((snapshot.settledDurationMinutes ?? 0) * 60_000)
        : formatClockMs(readout.displayMs, {
            forceHours:
              (snapshot.phase !== 'idle' &&
                snapshot.mode === 'stopwatch' &&
                readout.elapsedMs >= 3_600_000) ||
              readout.displayMs >= 3_600_000,
          });

  const barProgress =
    breakEndsAtMs !== null
      ? breakProgress
      : snapshot.phase === 'pulse_window'
        ? Math.min(1, Math.max(0, readout.pulseRemainingMs / 90_000))
        : snapshot.phase === 'settled'
          ? snapshot.outcome === 'verified'
            ? 1
            : 0
          : readout.progress;

  useEffect(() => {
    if (!lessonMenuOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (
        lessonMenuRef.current &&
        event.target instanceof Node &&
        !lessonMenuRef.current.contains(event.target)
      ) {
        closeLessonMenu(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeLessonMenu(true);
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [lessonMenuOpen, closeLessonMenu]);

  // Space shortcut on Desk toggles start/stop when no interactive control or dialog owns focus.
  useEffect(() => {
    function handleSpaceShortcut(event: KeyboardEvent) {
      if (event.code !== 'Space' && event.key !== ' ') return;
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (
        lessonMenuOpen ||
        pulseModalOpen ||
        confirmLongRun ||
        breakEndsAtMs !== null
      ) {
        return;
      }
      if (typeof document !== 'undefined' && document.querySelector('dialog[open]')) {
        return;
      }
      const target = event.target;
      if (target instanceof HTMLElement) {
        if (
          target.isContentEditable ||
          target.closest(
            'input, textarea, select, button, a, [role="button"], [role="tab"], [contenteditable="true"]'
          )
        ) {
          return;
        }
      }
      if (actionBusy) return;
      if (snapshot.phase === 'idle') {
        if (idleEventBlockReason) return;
        event.preventDefault();
        void handleStartRef.current();
      } else if (snapshot.phase === 'focusing') {
        event.preventDefault();
        handleStopClickRef.current();
      }
    }

    document.addEventListener('keydown', handleSpaceShortcut);
    return () => document.removeEventListener('keydown', handleSpaceShortcut);
  }, [
    actionBusy,
    breakEndsAtMs,
    confirmLongRun,
    idleEventBlockReason,
    lessonMenuOpen,
    pulseModalOpen,
    snapshot.phase,
  ]);

  const isIdle = snapshot.phase === 'idle';
  const isSettled = snapshot.phase === 'settled';
  const isPulseWindow = snapshot.phase === 'pulse_window';
  const showSubjectSelect = Boolean(selectedLessonId && availableSubjects.length > 0);
  const progressPct = Math.round(Math.min(1, Math.max(0, barProgress)) * 100);

  const ringSubtitle = useMemo(() => {
    if (breakEndsAtMs !== null) {
      return `${t.timer.breakLabel} · ${formatLocaleNumber(progressPct, 'fa')}%`;
    }
    if (isPulseWindow) {
      return t.pulse.title;
    }
    if (isSettled) {
      return snapshot.outcome === 'verified'
        ? t.timer.statusVerified
        : snapshot.outcome === 'signal_lost'
          ? t.timer.statusSignalLost
          : t.timer.statusDiscarded;
    }
    if (snapshot.phase === 'focusing') {
      const name = activeSubject
        ? activeSubject.title
        : activeLesson
          ? activeLesson.title
          : t.app.general;
      return `${name} · ${formatLocaleNumber(progressPct, 'fa')}%`;
    }
    return activeLesson
      ? activeSubject
        ? activeSubject.title
        : activeLesson.title
      : t.timer.statusIdle;
  }, [
    breakEndsAtMs,
    isPulseWindow,
    isSettled,
    snapshot.outcome,
    snapshot.phase,
    activeLesson,
    activeSubject,
    progressPct,
    t.timer.breakLabel,
    t.timer.statusVerified,
    t.timer.statusSignalLost,
    t.timer.statusDiscarded,
    t.timer.statusIdle,
    t.pulse.title,
    t.app.general,
  ]);

  return (
    <section
      aria-label={t.timer.focusCore}
      className="relative flex min-h-[calc(100dvh-52px)] w-full flex-col items-center justify-center px-4 py-6 sm:px-6 sm:py-8"
    >
      <h1 className="sr-only">{t.timer.focusCore}</h1>

      <div className="flex w-full max-w-2xl flex-col items-center gap-5 sm:gap-6">
        {/* Top center (quiet): mode switcher when idle, or subtle status pill when running */}
        <div className="flex flex-col items-center gap-2">
          {isIdle && breakEndsAtMs === null ? (
            <div
              role="tablist"
              aria-label={t.timer.focus}
              className="inline-flex items-center gap-1 rounded-full border border-desk-line bg-desk-surface/75 p-1 backdrop-blur-md"
            >
              {(['pomodoro', 'stopwatch'] as const).map((mode) => {
                const active = selectedMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setSelectedMode(mode);
                      setCustomError(null);
                      setActionError(null);
                      ambientEngine.playUiClick();
                    }}
                    className={`pressable inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-desk-elevated text-desk-ink shadow-sm'
                        : 'text-desk-muted hover:text-desk-ink'
                    }`}
                  >
                    <Timer className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {mode === 'pomodoro' ? t.timer.pomodoro : t.timer.stopwatch}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="inline-flex items-center gap-2 rounded-full border border-desk-line bg-desk-surface/75 px-3.5 py-1.5 text-xs font-medium backdrop-blur-md">
              {breakEndsAtMs !== null ? (
                <>
                  <Coffee className="size-3.5 text-accent" aria-hidden="true" />
                  <span className="text-desk-ink">{t.timer.breakLabel}</span>
                </>
              ) : isPulseWindow ? (
                <>
                  <span
                    className="size-2 animate-pulse-soft rounded-full bg-accent"
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-accent">{t.pulse.title}</span>
                </>
              ) : snapshot.phase === 'focusing' ? (
                <>
                  <span
                    className="size-2 animate-pulse-soft rounded-full bg-accent"
                    aria-hidden="true"
                  />
                  <span className="text-desk-ink">{t.timer.statusLockedIn}</span>
                  <span className="text-desk-muted">
                    ·{' '}
                    {snapshot.mode === 'pomodoro' && snapshot.targetMinutes !== null
                      ? `${formatLocaleNumber(snapshot.targetMinutes, 'fa')} ${t.timer.minutesUnit}`
                      : `${formatLocaleNumber(STOPWATCH_CAP_MINUTES, 'fa')} ${t.timer.minutesUnit}`}
                  </span>
                </>
              ) : snapshot.outcome === 'verified' ? (
                <span className="font-semibold text-accent">{t.timer.statusVerified}</span>
              ) : snapshot.outcome === 'signal_lost' ? (
                <span className="text-desk-ink">{t.timer.statusSignalLost}</span>
              ) : (
                <span className="text-desk-muted">{t.timer.statusDiscarded}</span>
              )}
            </div>
          )}

          {/* Bound calendar event chip (if active) */}
          {boundEvent ? (
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-desk-line-strong bg-desk-surface/70 px-3 py-1 text-xs text-desk-ink backdrop-blur-md">
              <span className="text-desk-muted">{t.calendar.eventLabel}:</span>
              <span className="max-w-[14rem] truncate">{boundEvent.title}</span>
              {isIdle && (
                <button
                  type="button"
                  aria-label={t.calendar.detachEvent}
                  title={t.calendar.detachEvent}
                  onClick={() => {
                    setSelectedEventId(null);
                    setActionError(null);
                  }}
                  className="pressable inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-desk-line-strong bg-desk-bg/60 text-desk-muted transition-colors hover:border-accent hover:text-desk-ink"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </span>
          ) : (
            isIdle &&
            selectedEventId &&
            !studyLiveLoading &&
            !calendarEventsLoading && (
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-dashed border-accent/60 bg-desk-surface/70 px-3 py-1 text-xs text-desk-ink backdrop-blur-md">
                <span className="truncate">{t.calendar.missingEvent}</span>
                <button
                  type="button"
                  aria-label={t.calendar.detachEvent}
                  title={t.calendar.detachEvent}
                  onClick={() => {
                    setSelectedEventId(null);
                    setActionError(null);
                  }}
                  className="pressable inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-desk-line-strong bg-desk-bg/60 text-desk-muted hover:text-desk-ink"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </span>
            )
          )}
        </div>

        {/* Centerpiece: generous circular SVG progress ring */}
        <TimerProgressRing
          label={t.timer.focusCore}
          progress={barProgress}
          idle={isIdle && breakEndsAtMs === null}
          outcome={isSettled ? snapshot.outcome : null}
          pulse={isPulseWindow}
        >
          <CenteredClock text={dialClockText} />
          <p
            dir="auto"
            className={`mt-2.5 max-w-[82%] truncate text-xs sm:text-sm ${
              isPulseWindow ? 'font-medium text-accent' : 'text-desk-muted'
            }`}
          >
            {ringSubtitle}
          </p>
        </TimerProgressRing>

        {/* Quiet centered lesson & upcoming task pills + presets */}
        <div className="flex w-full flex-col items-center gap-3">
          {/* Compact clickable lesson selector pill + inline popover */}
          <div ref={lessonMenuRef} className="relative flex flex-col items-center">
            {isIdle && breakEndsAtMs === null ? (
              <button
                ref={lessonTriggerRef}
                type="button"
                aria-expanded={lessonMenuOpen}
                aria-haspopup="dialog"
                onClick={() => setLessonMenuOpen((prev) => !prev)}
                className={`pressable inline-flex min-h-10 max-w-[20rem] items-center gap-2 rounded-full border px-4 text-xs font-medium backdrop-blur-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:max-w-[26rem] ${
                  lessonMenuOpen
                    ? 'border-accent/50 bg-accent-soft text-desk-ink'
                    : 'border-desk-line bg-desk-surface/75 text-desk-ink/90 hover:border-desk-line-strong hover:text-desk-ink'
                }`}
              >
                <BookOpen className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                <span dir="auto" className="truncate">
                  {activeLesson ? (
                    <>
                      {activeLesson.code && (
                        <span dir="ltr" className="font-telemetry me-1.5 text-accent">
                          {activeLesson.code}
                        </span>
                      )}
                      {activeSubject ? activeSubject.title : activeLesson.title}
                    </>
                  ) : (
                    t.app.general
                  )}
                </span>
                <ChevronDown
                  className={`size-3.5 shrink-0 text-desk-muted transition-transform duration-150 ${
                    lessonMenuOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
            ) : (
              <div className="inline-flex max-w-[20rem] items-center gap-2 rounded-full border border-desk-line bg-desk-surface/60 px-3.5 py-1.5 text-xs text-desk-muted backdrop-blur-md sm:max-w-[26rem]">
                <BookOpen className="size-3.5 shrink-0 text-accent/80" aria-hidden="true" />
                <span dir="auto" className="truncate text-desk-ink">
                  {activeLesson ? (
                    <>
                      {activeLesson.code && (
                        <span dir="ltr" className="font-telemetry me-1.5 text-accent">
                          {activeLesson.code}
                        </span>
                      )}
                      {activeSubject ? activeSubject.title : activeLesson.title}
                    </>
                  ) : (
                    t.app.general
                  )}
                </span>
              </div>
            )}

            {isIdle && breakEndsAtMs === null && lessonMenuOpen && (
              <div
                role="dialog"
                aria-label={t.timer.lessonLabel}
                className="glass-panel absolute top-full z-20 mt-2 w-[min(calc(100vw-2rem),320px)] space-y-3 rounded-2xl border border-desk-line-strong p-3.5"
              >
                <label className="flex flex-col gap-1.5 text-xs text-desk-muted">
                  <span className="font-medium text-desk-ink">{t.timer.lessonLabel}</span>
                  <select
                    dir="auto"
                    value={selectedLessonId ?? ''}
                    onChange={(e) => {
                      const next = e.target.value || null;
                      setSelectedLessonId(next);
                      setSelectedSubjectId(null);
                    }}
                    className="min-h-10 w-full rounded-xl border border-desk-line-strong bg-desk-bg/80 px-3 text-xs text-desk-ink focus-visible:border-accent focus-visible:outline-none"
                  >
                    <option value="">{t.app.general}</option>
                    {lessons.map((lesson) => (
                      <option key={lesson.id} value={lesson.id} dir="auto">
                        {lesson.code ? `${lesson.code} — ${lesson.title}` : lesson.title}
                      </option>
                    ))}
                  </select>
                </label>

                {showSubjectSelect && (
                  <label className="flex flex-col gap-1.5 text-xs text-desk-muted">
                    <span className="font-medium text-desk-ink">{t.timer.subjectLabel}</span>
                    <select
                      dir="auto"
                      value={selectedSubjectId ?? ''}
                      onChange={(e) => setSelectedSubjectId(e.target.value || null)}
                      className="min-h-10 w-full rounded-xl border border-desk-line-strong bg-desk-bg/80 px-3 text-xs text-desk-ink focus-visible:border-accent focus-visible:outline-none"
                    >
                      <option value="">{t.app.none}</option>
                      {availableSubjects.map((subject) => (
                        <option key={subject.id} value={subject.id} dir="auto">
                          {subject.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => closeLessonMenu(true)}
                    className="pressable inline-flex min-h-8 items-center rounded-full bg-accent-soft px-3 text-xs font-semibold text-accent hover:brightness-110"
                  >
                    {t.app.close}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Upcoming calendar event pill slot */}
          {upcomingSlot && (
            <div className="flex max-w-full justify-center">{upcomingSlot}</div>
          )}

          {/* Duration presets row when idle + pomodoro */}
          {isIdle && breakEndsAtMs === null && (
            <div className="lights-out-control flex w-full flex-col items-center gap-2">
              {selectedMode === 'pomodoro' ? (
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  {TIMER_PRESETS.map((preset) => {
                    const active =
                      targetMinutes === preset.focusMinutes &&
                      customMinutesInput.trim() === '';
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        dir="ltr"
                        onClick={() => {
                          setTargetMinutes(preset.focusMinutes);
                          setCustomMinutesInput('');
                          setCustomError(null);
                          ambientEngine.playUiClick();
                        }}
                        className={`pressable font-telemetry min-h-10 rounded-full border px-3.5 text-xs font-medium transition-colors ${
                          active
                            ? 'border-accent/50 bg-accent-soft text-accent'
                            : 'border-desk-line bg-desk-surface/65 text-desk-muted hover:border-desk-line-strong hover:text-desk-ink'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}

                  <label className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-desk-line-strong bg-desk-bg/60 px-3 text-xs text-desk-muted focus-within:border-accent">
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      aria-label={t.timer.customMinutes}
                      title={t.timer.customMinutes}
                      placeholder={String(targetMinutes)}
                      value={customMinutesInput}
                      onChange={(e) => {
                        const next = normalizeDigits(e.target.value)
                          .replace(/[^\d]/g, '')
                          .slice(0, 3);
                        setCustomMinutesInput(next);
                        setCustomError(null);
                      }}
                      className="font-telemetry w-10 bg-transparent text-center text-xs text-desk-ink placeholder:text-desk-muted/70 focus-visible:outline-none"
                    />
                    <span className="shrink-0">{t.timer.minutesUnit}</span>
                  </label>
                </div>
              ) : (
                <p className="text-xs text-desk-muted">{t.timer.capNotice}</p>
              )}

              {customError && (
                <p
                  role="alert"
                  className="inline-flex items-center gap-2 rounded-xl border border-accent/50 bg-desk-elevated px-3.5 py-2 text-xs font-medium text-desk-ink"
                >
                  <AlertCircle className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                  <span>{customError}</span>
                </p>
              )}
            </div>
          )}
        </div>

        {/* Inline notices, errors & confirmations */}
        {idleEventBlockReason && (
          <p className="w-full max-w-md rounded-xl border border-desk-line-strong bg-desk-surface/80 px-4 py-2.5 text-center text-xs text-desk-muted backdrop-blur-md">
            {idleEventBlockReason}
          </p>
        )}

        {actionError && (
          <div
            role="alert"
            className="glass-panel flex w-full max-w-md flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/60 px-4 py-3 text-xs font-medium text-desk-ink"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0 text-accent" aria-hidden="true" />
              <span>{actionError}</span>
            </span>
            {snapshot.phase === 'pulse_window' || readout.needsPulseRequest ? (
              <button
                type="button"
                onClick={() => {
                  if (snapshot.sessionId) {
                    pulseRequestedSessionRef.current = null;
                    pulseRetryAfterRef.current = 0;
                    clearPulseRetryTimer();
                    void triggerPulseCheck(snapshot.sessionId);
                  }
                }}
                className="pressable min-h-9 rounded-full bg-accent px-3.5 text-xs font-bold text-accent-ink"
              >
                {t.app.retry}
              </button>
            ) : null}
          </div>
        )}

        {/* Long stopwatch 2-step inline confirmation (>= 120m) */}
        {confirmLongRun && snapshot.phase === 'focusing' && (
          <div
            role="alertdialog"
            aria-label={t.timer.confirmLongRunTitle}
            className="glass-panel w-full max-w-md rounded-2xl border border-accent/60 p-4"
          >
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-desk-ink">
                  {t.timer.confirmLongRunTitle}
                </p>
                <p className="text-xs text-desk-muted">
                  {t.timer.confirmLongRunBody}{' '}
                  <span className="font-telemetry text-desk-ink">
                    ({formatDurationMinutes(readout.cappedMinutes)})
                  </span>
                </p>
              </div>
            </div>
            <div className="mt-3.5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void executeStop()}
                className="pressable min-h-10 rounded-full bg-accent px-4 text-xs font-bold text-accent-ink disabled:opacity-45"
              >
                {t.app.confirm} ({formatLocaleNumber(readout.cappedMinutes, 'fa')})
              </button>
              <button
                type="button"
                onClick={() => setConfirmLongRun(false)}
                className="pressable min-h-10 rounded-full border border-desk-line-strong bg-desk-bg/60 px-4 text-xs font-medium text-desk-muted hover:text-desk-ink"
              >
                {t.app.cancel}
              </button>
            </div>
          </div>
        )}

        {/* Settled outcome summary + optional cooldown break presets */}
        {isSettled && (
          <div className="glass-panel flex w-full max-w-md flex-col items-center gap-3 rounded-2xl px-4 py-3.5 text-center">
            <p className="text-xs text-desk-ink">
              {snapshot.outcome === 'verified'
                ? `${t.timer.loggedSummary} (${formatDurationMinutes(
                    snapshot.settledDurationMinutes ?? 0
                  )})`
                : snapshot.outcome === 'signal_lost'
                  ? t.pulse.expiredNotice
                  : t.timer.discardedSummary}
            </p>

            {snapshot.outcome === 'verified' && breakEndsAtMs === null && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-desk-muted">
                  <Coffee className="size-3.5 text-accent" aria-hidden="true" />
                  <span>{t.timer.startBreak}:</span>
                </span>
                {BREAK_PRESETS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => startBreakTimer(mins)}
                    className="pressable min-h-9 rounded-full border border-desk-line-strong bg-desk-bg/60 px-3 text-xs font-medium text-desk-ink hover:border-accent hover:text-accent"
                  >
                    {formatLocaleNumber(mins, 'fa')} {t.timer.minutesUnit}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* One unified floating control dock: صدا | Primary CTA | پنل */}
        <div
          role="toolbar"
          aria-label={t.timer.focusCore}
          style={{ boxShadow: 'var(--shadow-dock)' }}
          className="glass-panel inline-flex items-center justify-center gap-2 rounded-full border border-desk-line-strong px-2.5 py-2 sm:gap-2.5 sm:px-3"
        >
          <AmbientAudioBar />

          <div className="h-6 w-px shrink-0 bg-desk-line" aria-hidden="true" />

          {breakEndsAtMs !== null ? (
            <button
              type="button"
              onClick={cancelBreakTimer}
              className="pressable inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-desk-elevated px-7 text-sm font-bold text-desk-ink transition-colors hover:bg-accent hover:text-accent-ink sm:px-8"
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              <span>{t.app.cancel}</span>
            </button>
          ) : isIdle ? (
            <button
              type="button"
              disabled={actionBusy || Boolean(idleEventBlockReason)}
              onClick={() => void handleStart()}
              className="pressable inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-accent px-7 text-sm font-bold text-accent-ink transition-[filter,transform] hover:brightness-105 disabled:opacity-45 sm:px-8"
            >
              <Play className="size-4 fill-current" aria-hidden="true" />
              <span>{actionBusy ? t.app.loading : t.timer.start}</span>
            </button>
          ) : isSettled ? (
            <button
              type="button"
              onClick={handleResetSettled}
              className="pressable inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-accent px-7 text-sm font-bold text-accent-ink transition-[filter,transform] hover:brightness-105 sm:px-8"
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              <span>{t.timer.doneReset}</span>
            </button>
          ) : isPulseWindow ? (
            <button
              type="button"
              onClick={() => {
                if (pulseCode) {
                  setPulseModalOpen(true);
                } else if (snapshot.sessionId) {
                  void triggerPulseCheck(snapshot.sessionId);
                }
              }}
              className="pressable animate-pulse-soft inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-accent px-7 text-sm font-bold text-accent-ink sm:px-8"
            >
              <ShieldAlert className="size-4" aria-hidden="true" />
              <span>{t.pulse.title}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={actionBusy}
              onClick={handleStopClick}
              className="pressable inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-accent px-7 text-sm font-bold text-accent-ink transition-[filter,transform] hover:brightness-105 disabled:opacity-45 sm:px-8"
            >
              <Square className="size-3.5 fill-current" aria-hidden="true" />
              <span>
                {actionBusy
                  ? t.app.loading
                  : snapshot.mode === 'pomodoro'
                    ? t.timer.stopEarly
                    : t.timer.stopAndLog}
              </span>
            </button>
          )}

          {onOpenPanel && (
            <>
              <div className="h-6 w-px shrink-0 bg-desk-line" aria-hidden="true" />
              <button
                type="button"
                data-desk-panel-trigger="true"
                onClick={onOpenPanel}
                aria-expanded={panelOpen}
                aria-label={panelOpen ? t.desk.closeSidebar : t.desk.openSidebar}
                className={`pressable inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  panelOpen
                    ? 'border-accent/40 bg-accent-soft text-accent'
                    : 'border-transparent text-desk-ink/85 hover:bg-desk-elevated/80 hover:text-desk-ink'
                }`}
              >
                {panelOpen ? (
                  <PanelLeftClose className="size-4 shrink-0" aria-hidden="true" />
                ) : (
                  <PanelLeftOpen className="size-4 shrink-0" aria-hidden="true" />
                )}
                <span>{t.desk.panelShort}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Collapsible tonight timeline quietly centered below the dock */}
      <div className="mt-8 w-full max-w-2xl">
        <NightShiftTimeline />
      </div>

      {/* Pulse Check Modal */}
      <PulseCheckModal
        open={pulseModalOpen && snapshot.phase === 'pulse_window'}
        pulseCode={pulseCode}
        expiresAtMs={snapshot.pulseExpiresAtMs}
        submitting={pulseSubmitting}
        error={pulseError}
        subtitle={pulseNotice}
        onSubmit={handlePulseSubmit}
        onExpire={handlePulseExpire}
        onClose={() => setPulseModalOpen(false)}
      />
    </section>
  );
}
