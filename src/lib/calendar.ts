import {
  getDate as getJalaliDate,
  getDay as getJalaliDayOfWeek,
  getMonth as getJalaliMonth,
  getYear as getJalaliYear,
  newDate as newJalaliDate,
} from 'date-fns-jalali';
import { JALALI_MONTH_NAMES_FA, normalizeDigits, parseValidDate } from '@/lib/dates';

const WEEKDAY_NAMES_BY_GET_DAY_FA = [
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنجشنبه',
  'جمعه',
  'شنبه',
] as const;

/** Focus for a calendar event may start up to 15 minutes early. */
export const EVENT_START_EARLY_MS = 15 * 60 * 1000;

export type CalendarEventStatus = 'upcoming' | 'live' | 'ended';

export interface CalendarGridDay {
  /** Local Date at 12:00:00 on this calendar day. */
  date: Date;
  jalaliYear: number;
  jalaliMonth: number; // 1-12
  jalaliDay: number;
  /** Gregorian local day-of-month number for the small sub-label. */
  gregorianDay: number;
  isToday: boolean;
  inCurrentMonth: boolean;
}

export type EventStartReason =
  | 'ok'
  | 'not_joined'
  | 'too_early'
  | 'ended'
  | 'invalid';

export interface EventStartEligibility {
  allowed: boolean;
  reason: EventStartReason;
}

export interface CalendarEventWindow {
  starts_at: string;
  ends_at: string;
}

export interface CreditedSessionWindow {
  started_at: string;
  ended_at: string;
  duration_minutes: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Returns a 6×7 (42-cell) Saturday-start Jalali month grid.
 * The first cell is the Saturday on or before day 1 of the requested month.
 */
export function getJalaliMonthGrid(
  jalaliYear: number,
  jalaliMonth: number,
  referenceDate: Date = new Date()
): CalendarGridDay[] {
  const year = Math.floor(jalaliYear);
  const month = Math.max(1, Math.min(12, Math.floor(jalaliMonth)));
  const firstOfMonth = newJalaliDate(year, month - 1, 1, 12, 0, 0, 0);
  // date-fns-jalali getDay: Sunday=0 ... Saturday=6.
  const offsetFromSaturday = (getJalaliDayOfWeek(firstOfMonth) + 1) % 7;
  const gridStart = new Date(firstOfMonth);
  gridStart.setDate(firstOfMonth.getDate() - offsetFromSaturday);

  const todayJalali = {
    year: getJalaliYear(referenceDate),
    month: getJalaliMonth(referenceDate) + 1,
    day: getJalaliDate(referenceDate),
  };

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    const cellYear = getJalaliYear(date);
    const cellMonth = getJalaliMonth(date) + 1;
    const cellDay = getJalaliDate(date);
    return {
      date,
      jalaliYear: cellYear,
      jalaliMonth: cellMonth,
      jalaliDay: cellDay,
      gregorianDay: date.getDate(),
      isToday:
        cellYear === todayJalali.year &&
        cellMonth === todayJalali.month &&
        cellDay === todayJalali.day,
      inCurrentMonth: cellYear === year && cellMonth === month,
    };
  });
}

/** Formats a Jalali month title with Persian digits, e.g. `مهر ۱۴۰۵`. */
export function getJalaliMonthTitle(
  jalaliYear: number,
  jalaliMonth: number
): string {
  const monthIndex = Math.max(1, Math.min(12, Math.floor(jalaliMonth))) - 1;
  const year = Math.floor(jalaliYear);
  const yearLabel = new Intl.NumberFormat('fa-IR', {
    useGrouping: false,
  }).format(year);
  return `${JALALI_MONTH_NAMES_FA[monthIndex] ?? ''} ${yearLabel}`.trim();
}

/** Adds (or subtracts) Jalali months, wrapping across year boundaries. */
export function addJalaliMonths(
  jalaliYear: number,
  jalaliMonth: number,
  delta: number
): { year: number; month: number } {
  const zeroBased =
    Math.floor(jalaliYear) * 12 + (Math.max(1, Math.min(12, Math.floor(jalaliMonth))) - 1) +
    Math.trunc(delta);
  const year = Math.floor(zeroBased / 12);
  const month = ((zeroBased % 12) + 12) % 12 + 1;
  return { year, month };
}

/**
 * Formats an event window in Jalali/Persian digits.
 * Same local day: `۲۴ مهر ۱۴۰۵، ۱۸:۰۰–۲۰:۰۰`
 * Different days: `۲۴ مهر ۱۴۰۵ ۱۸:۰۰ – ۲۵ مهر ۱۴۰۵ ۰۲:۰۰`
 * Invalid dates return `—`.
 */
export function formatEventTimeRange(
  startIso: string,
  endIso: string
): string {
  const start = parseValidDate(startIso);
  const end = parseValidDate(endIso);
  if (!start || !end) return '—';

  const dateFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const timeFormatter = new Intl.DateTimeFormat('fa-IR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const startDate = dateFormatter.format(start);
  const endDate = dateFormatter.format(end);
  if (startDate === endDate) {
    return `${startDate}، ${timeFormatter.format(start)}–${timeFormatter.format(end)}`;
  }
  return `${startDate} ${timeFormatter.format(start)} – ${endDate} ${timeFormatter.format(end)}`;
}

/** Returns `live` for [starts_at, ends_at), otherwise upcoming/ended. */
export function getCalendarEventStatus(
  startsAt: string,
  endsAt: string,
  nowMs: number = Date.now()
): CalendarEventStatus {
  const start = parseTime(startsAt);
  const end = parseTime(endsAt);
  if (start === null || end === null) return 'ended';
  if (nowMs < start) return 'upcoming';
  if (nowMs < end) return 'live';
  return 'ended';
}

/**
 * Eligibility for starting focus bound to an event: caller must have joined
 * (creator auto-joins), and focus may start from 15 minutes before `starts_at`
 * through (but not at) `ends_at`.
 */
export function canStartFocusForEvent(
  event: CalendarEventWindow,
  nowMs: number,
  isJoined: boolean
): EventStartEligibility {
  const start = parseTime(event.starts_at);
  const end = parseTime(event.ends_at);
  if (start === null || end === null || end <= start || !Number.isFinite(nowMs)) {
    return { allowed: false, reason: 'invalid' };
  }
  if (!isJoined) {
    return { allowed: false, reason: 'not_joined' };
  }
  if (nowMs >= end) {
    return { allowed: false, reason: 'ended' };
  }
  if (nowMs < start - EVENT_START_EARLY_MS) {
    return { allowed: false, reason: 'too_early' };
  }
  return { allowed: true, reason: 'ok' };
}

/**
 * Verified overlap minutes credited to an event, mirroring the SQL formula:
 * `LEAST(duration_minutes, GREATEST(0, FLOOR(overlap_seconds / 60)))`.
 */
export function computeCreditedOverlapMinutes(
  session: CreditedSessionWindow,
  event: CalendarEventWindow
): number {
  const sessionStart = parseTime(session.started_at);
  const sessionEnd = parseTime(session.ended_at);
  const eventStart = parseTime(event.starts_at);
  const eventEnd = parseTime(event.ends_at);
  if (
    sessionStart === null ||
    sessionEnd === null ||
    eventStart === null ||
    eventEnd === null ||
    !Number.isFinite(session.duration_minutes)
  ) {
    return 0;
  }
  if (sessionEnd < sessionStart || eventEnd <= eventStart) return 0;

  const overlapMs = Math.max(
    0,
    Math.min(sessionEnd, eventEnd) - Math.max(sessionStart, eventStart)
  );
  const overlapMinutes = Math.floor(overlapMs / 60_000);
  const durationCap = Math.floor(session.duration_minutes);
  return Math.max(0, Math.min(durationCap, overlapMinutes));
}

/** Whole scheduled minutes between start and end (minimum 0). */
export function getEventDurationMinutes(
  startsAt: string,
  endsAt: string
): number {
  const start = parseTime(startsAt);
  const end = parseTime(endsAt);
  if (start === null || end === null) return 0;
  return Math.max(0, Math.floor((end - start) / 60_000));
}

/** Formats a local Date (or parseable ISO value) as `yyyy-MM-ddTHH:mm`. */
export function toLocalDateTimeInput(
  input: string | Date | null | undefined
): string {
  const date = parseValidDate(input);
  if (!date) return '';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Parses a local `yyyy-MM-ddTHH:mm` value and returns an ISO UTC string. */
export function fromLocalDateTimeInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const local = new Date(value);
  if (!Number.isFinite(local.getTime())) return null;
  if (toLocalDateTimeInput(local) !== value) return null;
  return local.toISOString();
}

/** Local calendar day key `yyyy-MM-dd` (ASCII digits) for grouping events. */
export function getDayKey(input: string | Date): string {
  const date = parseValidDate(input);
  if (!date) return '';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Parses a local `yyyy-MM-dd` day key strictly at local noon (12:00:00) so
 * negative UTC offsets never shift the day backward and invalid dates fail.
 */
export function parseDayKey(dayKey: string | null | undefined): Date | null {
  if (!dayKey) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey.trim());
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (!Number.isFinite(date.getTime())) return null;
  return getDayKey(date) === dayKey.trim() ? date : null;
}

export interface ParsedClockInput {
  hour: number;
  minute: number;
  normalized: string; // HH:mm ASCII 24h
}

/**
 * Parses a 24-hour clock string (accepts Persian/Arabic/ASCII digits,
 * `18:30`, `9:5` rejected, `9:05`, `1830`, `930`, or full-width/Persian colon).
 */
export function parseClockInput(value: string | null | undefined): ParsedClockInput | null {
  if (!value) return null;
  const cleaned = normalizeDigits(value).trim();
  if (!cleaned) return null;

  let hour: number;
  let minute: number;
  const colonMatch = /^(\d{1,2})\s*[:：.]\s*(\d{2})$/.exec(cleaned);
  if (colonMatch) {
    hour = Number.parseInt(colonMatch[1], 10);
    minute = Number.parseInt(colonMatch[2], 10);
  } else {
    const compactMatch = /^(\d{3,4})$/.exec(cleaned);
    if (!compactMatch) return null;
    const digits = compactMatch[1];
    hour = Number.parseInt(digits.slice(0, digits.length - 2), 10);
    minute = Number.parseInt(digits.slice(-2), 10);
  }

  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }

  return {
    hour,
    minute,
    normalized: `${pad2(hour)}:${pad2(minute)}`,
  };
}

/** Formats a Date or ISO string as local 24h `HH:mm` (ASCII digits). */
export function formatClockInput(input: string | Date | null | undefined): string {
  const date = parseValidDate(input);
  if (!date) return '';
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export type EventWindowFromClocksError =
  | 'invalid_day'
  | 'invalid_start_clock'
  | 'invalid_end_clock'
  | 'same_time'
  | 'duration';

export type EventWindowFromClocksResult =
  | {
      ok: true;
      starts_at: string;
      ends_at: string;
      startClock: string;
      endClock: string;
      overnight: boolean;
      durationMinutes: number;
    }
  | { ok: false; error: EventWindowFromClocksError };

/**
 * Resolves a local calendar day + start/end `HH:mm` clock boxes into UTC ISO
 * timestamps. When `end < start`, automatically rolls end onto the next local
 * day (`overnight: true`) while still enforcing the 15m–12h window.
 */
export function resolveEventWindowFromDayAndClocks(
  dayDate: Date | null | undefined,
  startClockRaw: string,
  endClockRaw: string
): EventWindowFromClocksResult {
  if (!dayDate || !Number.isFinite(dayDate.getTime())) {
    return { ok: false, error: 'invalid_day' };
  }
  const startClock = parseClockInput(startClockRaw);
  if (!startClock) return { ok: false, error: 'invalid_start_clock' };
  const endClock = parseClockInput(endClockRaw);
  if (!endClock) return { ok: false, error: 'invalid_end_clock' };

  const start = new Date(
    dayDate.getFullYear(),
    dayDate.getMonth(),
    dayDate.getDate(),
    startClock.hour,
    startClock.minute,
    0,
    0
  );
  const end = new Date(
    dayDate.getFullYear(),
    dayDate.getMonth(),
    dayDate.getDate(),
    endClock.hour,
    endClock.minute,
    0,
    0
  );

  if (end.getTime() === start.getTime()) {
    return { ok: false, error: 'same_time' };
  }

  let overnight = false;
  if (end.getTime() < start.getTime()) {
    end.setDate(end.getDate() + 1);
    overnight = true;
  }

  const durationMinutes = Math.round((end.getTime() - start.getTime()) / 60_000);
  if (durationMinutes < 15 || durationMinutes > 12 * 60) {
    return { ok: false, error: 'duration' };
  }

  return {
    ok: true,
    starts_at: start.toISOString(),
    ends_at: end.toISOString(),
    startClock: startClock.normalized,
    endClock: endClock.normalized,
    overnight,
    durationMinutes,
  };
}

/** Returns default start/end `HH:mm` clock strings for a selected Jalali day. */
export function buildDefaultClocksForDay(
  dayDate: Date,
  now: Date = new Date()
): { startClock: string; endClock: string } {
  let start: Date;
  if (getDayKey(dayDate) === getDayKey(now)) {
    start = new Date(now.getTime());
    const roundedMinutes = Math.ceil((start.getMinutes() + 5) / 30) * 30;
    start.setMinutes(roundedMinutes, 0, 0);
    if (getDayKey(start) !== getDayKey(dayDate)) {
      start = new Date(
        dayDate.getFullYear(),
        dayDate.getMonth(),
        dayDate.getDate(),
        23,
        30,
        0,
        0
      );
    }
  } else {
    start = new Date(
      dayDate.getFullYear(),
      dayDate.getMonth(),
      dayDate.getDate(),
      18,
      0,
      0,
      0
    );
  }
  const end = new Date(start.getTime() + 60 * 60_000);
  return {
    startClock: formatClockInput(start),
    endClock: formatClockInput(end),
  };
}

/** Jalali long heading in natural Persian order, e.g. `شنبه ۲۸ آذر ۱۴۰۵`. */
export function formatEventDayHeading(input: string | Date): string {
  const date = parseValidDate(input);
  if (!date) return '—';
  const weekday = WEEKDAY_NAMES_BY_GET_DAY_FA[date.getDay()] ?? '';
  const day = new Intl.NumberFormat('fa-IR', { useGrouping: false }).format(
    getJalaliDate(date)
  );
  const month = JALALI_MONTH_NAMES_FA[getJalaliMonth(date)] ?? '';
  const year = new Intl.NumberFormat('fa-IR', { useGrouping: false }).format(
    getJalaliYear(date)
  );
  return `${weekday} ${day} ${month} ${year}`.trim();
}
