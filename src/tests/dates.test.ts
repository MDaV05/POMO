import { describe, expect, it } from 'vitest';
import {
  computeAutoPace,
  dateToJalaliParts,
  formatDurationMinutes,
  formatExamDate,
  formatGregorianDate,
  formatJalaliDate,
  formatJalaliNumeric,
  getExamCountdown,
  getJalaliMonthLength,
  jalaliPartsToDate,
  normalizeDigits,
} from '@/lib/dates';

describe('dates', () => {
  it('normalizes Persian and Arabic-Indic digits to ASCII', () => {
    expect(normalizeDigits('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789');
    expect(normalizeDigits('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789');
    expect(normalizeDigits('ص ۲۴ / 100')).toBe('ص 24 / 100');
  });

  it('formats Gregorian and Jalali dates without throwing', () => {
    const sample = new Date(2026, 2, 21, 9, 30, 0); // 1 Farvardin 1405
    expect(formatGregorianDate(sample, { withYear: true })).toContain('2026');
    const jalali = formatJalaliDate(sample, { withYear: true });
    expect(jalali.length).toBeGreaterThan(4);
    expect(formatExamDate(sample, 'fa', { withYear: true })).toBe(jalali);
    expect(formatExamDate(sample, 'en', { withYear: true })).toBe(
      formatGregorianDate(sample, { withYear: true })
    );
    expect(formatExamDate(null, 'en')).toBe('—');
  });

  it('round-trips Jalali picker parts accurately including Nowruz boundary', () => {
    const nowruz = new Date(2026, 2, 21, 10, 45, 0); // 1405/01/01
    const parts = dateToJalaliParts(nowruz);
    expect(parts.year).toBe(1405);
    expect(parts.month).toBe(1);
    expect(parts.day).toBe(1);
    expect(parts.hour).toBe(10);
    expect(parts.minute).toBe(45);

    const back = jalaliPartsToDate(parts);
    expect(back.getFullYear()).toBe(2026);
    expect(back.getMonth()).toBe(2);
    expect(back.getDate()).toBe(21);
    expect(back.getHours()).toBe(10);
    expect(back.getMinutes()).toBe(45);
    expect(formatJalaliNumeric(back)).toBe('1405/01/01');
  });

  it('clamps Esfand 30 in a non-leap Jalali year', () => {
    expect(getJalaliMonthLength(1405, 12)).toBe(29);
    const clamped = jalaliPartsToDate({
      year: 1405,
      month: 12,
      day: 30,
      hour: 9,
      minute: 0,
    });
    expect(dateToJalaliParts(clamped).day).toBe(29);
  });

  it('computes exam countdown urgency bands', () => {
    const now = new Date('2026-05-10T00:00:00Z');
    expect(getExamCountdown(null, now).urgency).toBe('none');
    expect(getExamCountdown('2026-05-09T23:59:00Z', now)).toMatchObject({
      isPassed: true,
      urgency: 'passed',
      label: 'برگزار شده',
    });
    expect(getExamCountdown('2026-05-10T06:30:00Z', now)).toMatchObject({
      urgency: 'critical',
      days: 0,
      hours: 6,
      minutes: 30,
      label: '۶س ۳۰د',
    });
    expect(getExamCountdown('2026-05-14T12:00:00Z', now)).toMatchObject({
      urgency: 'soon',
      days: 4,
      hours: 12,
      label: '۴ر ۱۲س',
    });
    expect(getExamCountdown('2026-05-25T00:00:00Z', now).urgency).toBe('calm');
  });

  it('handles all auto-pace edge cases', () => {
    const now = new Date('2026-05-10T00:00:00Z');
    expect(computeAutoPace(0, 0, '2026-05-20T00:00:00Z', now)).toEqual({
      status: 'empty',
      pagesLeft: 0,
      daysLeft: 0,
      pagesPerDay: 0,
    });
    expect(computeAutoPace(40, 40, '2026-05-20T00:00:00Z', now)).toEqual({
      status: 'done',
      pagesLeft: 0,
      daysLeft: 0,
      pagesPerDay: 0,
    });
    expect(computeAutoPace(40, 10, null, now)).toEqual({
      status: 'no_exam',
      pagesLeft: 30,
      daysLeft: 0,
      pagesPerDay: 0,
    });
    expect(computeAutoPace(40, 15, '2026-05-09T00:00:00Z', now)).toEqual({
      status: 'passed',
      pagesLeft: 25,
      daysLeft: 0,
      pagesPerDay: 25,
    });
    expect(computeAutoPace(40, 28, '2026-05-10T12:00:00Z', now)).toEqual({
      status: 'today',
      pagesLeft: 12,
      daysLeft: 0,
      pagesPerDay: 12,
    });
    expect(computeAutoPace(40, 10, '2026-05-15T00:00:00Z', now)).toEqual({
      status: 'on_track',
      pagesLeft: 30,
      daysLeft: 5,
      pagesPerDay: 6,
    });
  });

  it('formats duration minutes concisely in Persian', () => {
    expect(formatDurationMinutes(0)).toBe('۰ دقیقه');
    expect(formatDurationMinutes(45)).toBe('۴۵ دقیقه');
    expect(formatDurationMinutes(60)).toBe('۱ ساعت');
    expect(formatDurationMinutes(135)).toBe('۲ ساعت ۱۵ دقیقه');
  });
});
