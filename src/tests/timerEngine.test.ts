import { beforeEach, describe, expect, it } from 'vitest';
import type { ActiveSessionRow } from '@/types/database';
import {
  INITIAL_TIMER_SNAPSHOT,
  PULSE_WINDOW_SECONDS,
  STOPWATCH_CAP_MINUTES,
  TIMER_STORAGE_KEY,
  clearTimerSnapshot,
  computeTimerReadout,
  formatClockMs,
  getTimerStorageKey,
  loadTimerSnapshot,
  saveTimerSnapshot,
  snapshotFromActiveSession,
  timerReducer,
} from '@/lib/timerEngine';

const BASE_MS = Date.parse('2026-05-10T01:00:00.000Z');

function makePomodoroRow(overrides?: Partial<ActiveSessionRow>): ActiveSessionRow {
  return {
    id: 'sess-pomo-1',
    user_id: 'user-1',
    mode: 'pomodoro',
    lesson_id: 'lesson-os',
    subject_id: null,
    target_minutes: 25,
    started_at: new Date(BASE_MS).toISOString(),
    target_ends_at: new Date(BASE_MS + 25 * 60_000).toISOString(),
    pulse_expires_at: null,
    started_local_hour: 1,
    ...overrides,
  };
}

function makeStopwatchRow(overrides?: Partial<ActiveSessionRow>): ActiveSessionRow {
  return {
    id: 'sess-sw-1',
    user_id: 'user-1',
    mode: 'stopwatch',
    lesson_id: null,
    subject_id: null,
    target_minutes: null,
    started_at: new Date(BASE_MS).toISOString(),
    target_ends_at: null,
    pulse_expires_at: null,
    started_local_hour: 1,
    ...overrides,
  };
}

describe('timerEngine', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('tracks Pomodoro countdown accurately from server timestamps', () => {
    const state = snapshotFromActiveSession(makePomodoroRow(), BASE_MS + 10 * 60_000);
    const readout = computeTimerReadout(state, BASE_MS + 10 * 60_000);

    expect(readout.phase).toBe('focusing');
    expect(readout.remainingMs).toBe(15 * 60_000);
    expect(readout.elapsedMinutes).toBe(10);
    expect(readout.progress).toBeCloseTo(0.4, 3);
    expect(readout.needsPulseRequest).toBe(false);
    expect(formatClockMs(readout.displayMs)).toBe('15:00');
  });

  it('flags needsPulseRequest 5 seconds before Pomodoro ends', () => {
    const almostDone = BASE_MS + 25 * 60_000 - 4_000;
    const state = snapshotFromActiveSession(makePomodoroRow(), almostDone);
    const readout = computeTimerReadout(state, almostDone);
    expect(readout.needsPulseRequest).toBe(true);
    expect(readout.phase).toBe('focusing');
  });

  it('enters pulse_window within 90s after target_ends_at and settling afterwards', () => {
    const endMs = BASE_MS + 25 * 60_000;

    // Inside 90s window
    const inWindow = timerReducer(
      snapshotFromActiveSession(makePomodoroRow(), BASE_MS),
      { type: 'TICK', nowMs: endMs + 20_000 }
    );
    expect(inWindow.phase).toBe('pulse_window');
    const inWindowReadout = computeTimerReadout(inWindow, endMs + 20_000);
    expect(inWindowReadout.pulseRemainingMs).toBe((PULSE_WINDOW_SECONDS - 20) * 1000);
    expect(inWindowReadout.isPulseExpired).toBe(false);

    // Past 90s window
    const expired = timerReducer(inWindow, {
      type: 'TICK',
      nowMs: endMs + 95_000,
    });
    expect(expired.phase).toBe('settling');
    const expiredReadout = computeTimerReadout(expired, endMs + 95_000);
    expect(expiredReadout.isPulseExpired).toBe(true);
    expect(expiredReadout.pulseRemainingMs).toBe(0);
  });

  it('never extends an already opened pulse window on duplicate OPEN_PULSE_WINDOW', () => {
    const endMs = BASE_MS + 25 * 60_000;
    let state = snapshotFromActiveSession(makePomodoroRow(), endMs);
    state = timerReducer(state, { type: 'OPEN_PULSE_WINDOW', expiresAtMs: endMs + 90_000 });
    state = timerReducer(state, { type: 'OPEN_PULSE_WINDOW', expiresAtMs: endMs + 180_000 });
    expect(state.pulseExpiresAtMs).toBe(endMs + 90_000);
  });

  it('enforces stopwatch confirmation at 120m and hard cap at 240m', () => {
    const state = snapshotFromActiveSession(makeStopwatchRow(), BASE_MS);

    const at119 = computeTimerReadout(state, BASE_MS + 119 * 60_000);
    expect(at119.needsStopwatchConfirm).toBe(false);
    expect(at119.isAtStopwatchCap).toBe(false);

    const at120 = computeTimerReadout(state, BASE_MS + 120 * 60_000);
    expect(at120.needsStopwatchConfirm).toBe(true);
    expect(at120.cappedMinutes).toBe(120);

    const at300 = computeTimerReadout(state, BASE_MS + 300 * 60_000);
    expect(at300.isAtStopwatchCap).toBe(true);
    expect(at300.cappedMinutes).toBe(STOPWATCH_CAP_MINUTES);
    expect(at300.displayMs).toBe(STOPWATCH_CAP_MINUTES * 60_000);
    expect(formatClockMs(at300.displayMs)).toBe('04:00:00');
  });

  it('persists and recovers state across simulated refresh via localStorage', () => {
    const active = snapshotFromActiveSession(makePomodoroRow(), BASE_MS + 5 * 60_000);
    saveTimerSnapshot(active);

    // Simulate reload 20m 30s after start (30s into Pulse Window)
    const recovered = loadTimerSnapshot(BASE_MS + 25 * 60_000 + 30_000);
    expect(recovered).not.toBeNull();
    expect(recovered?.phase).toBe('pulse_window');
    expect(recovered?.sessionId).toBe('sess-pomo-1');

    // Clear removes key cleanly
    clearTimerSnapshot();
    expect(localStorage.getItem(TIMER_STORAGE_KEY)).toBeNull();
    expect(loadTimerSnapshot(BASE_MS)).toBeNull();
  });

  it('settles cleanly and resets back to idle', () => {
    const settled = timerReducer(INITIAL_TIMER_SNAPSHOT, {
      type: 'SETTLE',
      outcome: 'verified',
      durationMinutes: 25,
    });
    expect(settled.phase).toBe('settled');
    expect(settled.outcome).toBe('verified');
    expect(settled.settledDurationMinutes).toBe(25);

    const reset = timerReducer(settled, { type: 'RESET' });
    expect(reset.phase).toBe('idle');
    expect(reset.sessionId).toBeNull();
  });

  it('formats clock durations for seconds, minutes, and hours', () => {
    expect(formatClockMs(0)).toBe('00:00');
    expect(formatClockMs(65_000)).toBe('01:05');
    expect(formatClockMs(90_000, { forceHours: true })).toBe('00:01:30');
    expect(formatClockMs(3_661_000)).toBe('01:01:01');
  });

  it('scopes timer storage keys by user id', () => {
    expect(getTimerStorageKey(null)).toBe(TIMER_STORAGE_KEY);
    expect(getTimerStorageKey('user-42')).toBe('pomo.timerState.v1.user-42');
  });

  it('supports stopwatch pulse_window entry, countdown, and expiry without early auto-pulse', () => {
    const started = snapshotFromActiveSession(makeStopwatchRow(), BASE_MS + 30 * 60_000);
    expect(started.phase).toBe('focusing');
    expect(computeTimerReadout(started, BASE_MS + 30 * 60_000).needsPulseRequest).toBe(false);

    const pulseExpires = BASE_MS + 30 * 60_000 + 90_000;
    const pulsed = timerReducer(started, { type: 'OPEN_PULSE_WINDOW', expiresAtMs: pulseExpires });
    expect(pulsed.phase).toBe('pulse_window');
    expect(pulsed.pulseExpiresAtMs).toBe(pulseExpires);

    const midReadout = computeTimerReadout(pulsed, pulseExpires - 30_000);
    expect(midReadout.pulseRemainingMs).toBe(30_000);
    expect(midReadout.isPulseExpired).toBe(false);

    const expired = timerReducer(pulsed, { type: 'TICK', nowMs: pulseExpires + 1_000 });
    expect(expired.phase).toBe('settling');
    expect(computeTimerReadout(expired, pulseExpires + 1_000).isPulseExpired).toBe(true);
  });

  it('reopens pulse_window from settling via REOPEN_PULSE_WINDOW without extending expiry', () => {
    const endMs = BASE_MS + 25 * 60_000;
    let state = snapshotFromActiveSession(makePomodoroRow(), endMs);
    state = timerReducer(state, { type: 'OPEN_PULSE_WINDOW', expiresAtMs: endMs + 90_000 });
    state = timerReducer(state, { type: 'TICK', nowMs: endMs + 95_000 });
    expect(state.phase).toBe('settling');

    const reopened = timerReducer(state, { type: 'REOPEN_PULSE_WINDOW' });
    expect(reopened.phase).toBe('pulse_window');
    expect(reopened.pulseExpiresAtMs).toBe(endMs + 90_000);
  });
});
