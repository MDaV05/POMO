import {
  format as formatJalaliFns,
  getDate as getJalaliDate,
  getDaysInMonth as getJalaliDaysInMonth,
  getMonth as getJalaliMonth,
  getYear as getJalaliYear,
  newDate as newJalaliDate,
} from 'date-fns-jalali';
import type { Locale } from '@/types/database';

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
const ARABIC_INDIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

/**
 * Converts Persian (`۰-۹`) and Arabic-Indic (`٠-٩`) digits to ASCII `0-9`.
 */
export function normalizeDigits(value: string): string {
  return value.replace(/[۰-۹٠-٩]/g, (char) => {
    const pIndex = PERSIAN_DIGITS.indexOf(char);
    if (pIndex !== -1) return String(pIndex);
    const aIndex = ARABIC_INDIC_DIGITS.indexOf(char);
    if (aIndex !== -1) return String(aIndex);
    return char;
  });
}

/** Formats a numeric value using Persian digits by default (`fa-IR`). */
export function formatLocaleNumber(value: number, locale: Locale = 'fa'): string {
  if (!Number.isFinite(value)) return '0';
  return new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(value);
}

/** Parses an ISO string or Date safely; returns null for invalid dates. */
export function parseValidDate(input: string | Date | null | undefined): Date | null {
  if (!input) return null;
  const d = input instanceof Date ? new Date(input.getTime()) : new Date(input);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Formats Gregorian date for display (e.g. "May 14, 2026" or "May 14, 09:00"). */
export function formatGregorianDate(
  input: string | Date,
  options?: { withTime?: boolean; withYear?: boolean }
): string {
  const date = parseValidDate(input);
  if (!date) return '—';
  const fmt = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: options?.withYear ? 'numeric' : undefined,
    hour: options?.withTime ? '2-digit' : undefined,
    minute: options?.withTime ? '2-digit' : undefined,
    hour12: false,
  });
  return fmt.format(date);
}

/**
 * Formats Jalali (Solar Hijri) date via native platform `Intl` calendar API
 * (zero extra formatting bloat).
 */
export function formatJalaliDate(
  input: string | Date,
  options?: { withTime?: boolean; withYear?: boolean }
): string {
  const date = parseValidDate(input);
  if (!date) return '—';
  const fmt = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    month: 'short',
    day: 'numeric',
    year: options?.withYear ? 'numeric' : undefined,
    hour: options?.withTime ? '2-digit' : undefined,
    minute: options?.withTime ? '2-digit' : undefined,
    hour12: false,
  });
  return fmt.format(date);
}

/** Formats date in the selected calendar (defaults to Jalali `fa`). */
export function formatExamDate(
  input: string | Date | null | undefined,
  locale: Locale = 'fa',
  options?: { withTime?: boolean; withYear?: boolean }
): string {
  if (!input) return '—';
  return locale === 'fa'
    ? formatJalaliDate(input, options)
    : formatGregorianDate(input, options);
}

/* -------------------------------------------------------------------------- */
/*                       Jalali Picker Round-Trip Helpers                     */
/* -------------------------------------------------------------------------- */

export interface JalaliParts {
  year: number;
  month: number; // 1–12
  day: number; // 1–31
  hour: number; // 0–23
  minute: number; // 0–59
}

export const JALALI_MONTH_NAMES_FA = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
] as const;

export const JALALI_MONTH_NAMES_EN = [
  'Farvardin',
  'Ordibehesht',
  'Khordad',
  'Tir',
  'Mordad',
  'Shahrivar',
  'Mehr',
  'Aban',
  'Azar',
  'Dey',
  'Bahman',
  'Esfand',
] as const;

/** Converts a Date into editable Jalali calendar parts (local time). */
export function dateToJalaliParts(date: Date): JalaliParts {
  return {
    year: getJalaliYear(date),
    month: getJalaliMonth(date) + 1,
    day: getJalaliDate(date),
    hour: date.getHours(),
    minute: date.getMinutes(),
  };
}

/** Returns days in the given Jalali year/month (1-indexed month 1–12). */
export function getJalaliMonthLength(year: number, month: number): number {
  const safeMonth = Math.max(1, Math.min(12, Math.floor(month))) - 1;
  return getJalaliDaysInMonth(newJalaliDate(Math.floor(year), safeMonth, 1));
}

/**
 * Converts editable Jalali parts back into a JS `Date` (clamping invalid day
 * numbers such as Esfand 30 in a non-leap year to the month's final day).
 */
export function jalaliPartsToDate(parts: JalaliParts): Date {
  const year = Math.floor(parts.year);
  const month = Math.max(1, Math.min(12, Math.floor(parts.month)));
  const maxDay = getJalaliMonthLength(year, month);
  const day = Math.max(1, Math.min(maxDay, Math.floor(parts.day)));
  const hour = Math.max(0, Math.min(23, Math.floor(parts.hour)));
  const minute = Math.max(0, Math.min(59, Math.floor(parts.minute)));

  return newJalaliDate(year, month - 1, day, hour, minute, 0, 0);
}

/** ISO-like numeric Jalali key (`1405/02/24`) with ASCII digits. */
export function formatJalaliNumeric(date: Date): string {
  return normalizeDigits(formatJalaliFns(date, 'yyyy/MM/dd'));
}

/* -------------------------------------------------------------------------- */
/*                          Exam Countdown & Auto-Pace                        */
/* -------------------------------------------------------------------------- */

export type ExamUrgency = 'none' | 'calm' | 'soon' | 'critical' | 'passed';

export interface ExamCountdown {
  hasExam: boolean;
  isPassed: boolean;
  totalMs: number;
  days: number;
  hours: number;
  minutes: number;
  urgency: ExamUrgency;
  label: string;
}

export function getExamCountdown(
  examAt: string | Date | null | undefined,
  now: Date = new Date()
): ExamCountdown {
  const examDate = parseValidDate(examAt);
  if (!examDate) {
    return {
      hasExam: false,
      isPassed: false,
      totalMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      urgency: 'none',
      label: '—',
    };
  }

  const diffMs = examDate.getTime() - now.getTime();
  if (diffMs <= 0) {
    return {
      hasExam: true,
      isPassed: true,
      totalMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      urgency: 'passed',
      label: 'برگزار شده',
    };
  }

  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  let urgency: ExamUrgency = 'calm';
  if (days < 2) {
    urgency = 'critical';
  } else if (days < 7) {
    urgency = 'soon';
  }

  const label =
    days > 0
      ? `${formatLocaleNumber(days, 'fa')}ر ${formatLocaleNumber(hours, 'fa')}س`
      : `${formatLocaleNumber(hours, 'fa')}س ${formatLocaleNumber(minutes, 'fa')}د`;

  return {
    hasExam: true,
    isPassed: false,
    totalMs: diffMs,
    days,
    hours,
    minutes,
    urgency,
    label,
  };
}

export type AutoPaceStatus =
  | 'done'
  | 'empty'
  | 'no_exam'
  | 'passed'
  | 'today'
  | 'on_track';

export interface AutoPaceResult {
  status: AutoPaceStatus;
  pagesLeft: number;
  daysLeft: number;
  pagesPerDay: number;
}

/**
 * Computes how many pages per day remain before an exam timestamp.
 * Handles 0-page subjects, already-completed rows, missing exam dates,
 * passed exams, and exam-day sprints cleanly.
 */
export function computeAutoPace(
  totalPages: number,
  currentPage: number,
  examAt: string | Date | null | undefined,
  now: Date = new Date()
): AutoPaceResult {
  const safeTotal = Number.isFinite(totalPages) ? Math.max(0, Math.floor(totalPages)) : 0;
  const safeCurrent = Number.isFinite(currentPage)
    ? Math.max(0, Math.min(safeTotal, Math.floor(currentPage)))
    : 0;

  if (safeTotal === 0) {
    return { status: 'empty', pagesLeft: 0, daysLeft: 0, pagesPerDay: 0 };
  }

  const pagesLeft = Math.max(0, safeTotal - safeCurrent);
  if (pagesLeft === 0) {
    return { status: 'done', pagesLeft: 0, daysLeft: 0, pagesPerDay: 0 };
  }

  const examDate = parseValidDate(examAt);
  if (!examDate) {
    return { status: 'no_exam', pagesLeft, daysLeft: 0, pagesPerDay: 0 };
  }

  const diffMs = examDate.getTime() - now.getTime();
  if (diffMs <= 0) {
    return { status: 'passed', pagesLeft, daysLeft: 0, pagesPerDay: pagesLeft };
  }

  const dayMs = 24 * 60 * 60 * 1000;
  if (diffMs < dayMs) {
    return { status: 'today', pagesLeft, daysLeft: 0, pagesPerDay: pagesLeft };
  }

  const daysLeft = Math.ceil(diffMs / dayMs);
  const pagesPerDay = Math.ceil(pagesLeft / daysLeft);

  return {
    status: 'on_track',
    pagesLeft,
    daysLeft,
    pagesPerDay,
  };
}

/** Formats duration in minutes concisely in Persian (`۲ ساعت ۱۵ دقیقه`, `۴۵ دقیقه`, `۰ دقیقه`). */
export function formatDurationMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(minutes) ? minutes : 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${formatLocaleNumber(m, 'fa')} دقیقه`;
  if (m === 0) return `${formatLocaleNumber(h, 'fa')} ساعت`;
  return `${formatLocaleNumber(h, 'fa')} ساعت ${formatLocaleNumber(m, 'fa')} دقیقه`;
}
