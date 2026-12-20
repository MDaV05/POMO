import { describe, expect, it } from 'vitest';
import {
  getDate as getJalaliDate,
  getMonth as getJalaliMonth,
  getYear as getJalaliYear,
  newDate as newJalaliDate,
} from 'date-fns-jalali';
import {
  addJalaliMonths,
  buildDefaultClocksForDay,
  canStartFocusForEvent,
  computeCreditedOverlapMinutes,
  EVENT_START_EARLY_MS,
  formatClockInput,
  formatEventDayHeading,
  formatEventTimeRange,
  fromLocalDateTimeInput,
  getCalendarEventStatus,
  getDayKey,
  getEventDurationMinutes,
  getJalaliMonthGrid,
  getJalaliMonthTitle,
  parseClockInput,
  parseDayKey,
  resolveEventWindowFromDayAndClocks,
  toLocalDateTimeInput,
} from '@/lib/calendar';
import {
  formatCalendarError,
  isCalendarErrorCode,
} from '@/components/calendar/calendarErrors';
import { t } from '@/lib/i18n';
import { getJalaliMonthLength } from '@/lib/dates';

function localIso(
  year: number,
  monthIndex: number,
  day: number,
  hour = 0,
  minute = 0
): string {
  return new Date(year, monthIndex, day, hour, minute, 0, 0).toISOString();
}

describe('calendar helpers', () => {
  it('builds a 42-cell Saturday-start Jalali month grid with today awareness', () => {
    const reference = newJalaliDate(1405, 6, 24, 12, 0, 0, 0);
    const grid = getJalaliMonthGrid(1405, 7, reference);

    expect(grid).toHaveLength(42);
    // 1405/07/01 is Wednesday, so the grid must begin 4 days earlier on Saturday.
    expect(grid[0].date.getDay()).toBe(6);
    expect(grid[0].inCurrentMonth).toBe(false);
    expect(grid[0].jalaliMonth).toBe(6);
    expect(grid[0].jalaliDay).toBe(28);

    expect(grid[4].date.getDay()).toBe(3);
    expect(grid[4].jalaliYear).toBe(1405);
    expect(grid[4].jalaliMonth).toBe(7);
    expect(grid[4].jalaliDay).toBe(1);
    expect(grid[4].inCurrentMonth).toBe(true);

    const monthCells = grid.filter((day) => day.inCurrentMonth);
    expect(monthCells).toHaveLength(getJalaliMonthLength(1405, 7));
    expect(monthCells[0].jalaliDay).toBe(1);
    expect(monthCells[monthCells.length - 1].jalaliDay).toBe(monthCells.length);

    for (let i = 1; i < grid.length; i += 1) {
      const delta =
        Date.parse(grid[i].date.toISOString()) -
        Date.parse(grid[i - 1].date.toISOString());
      expect(delta).toBe(24 * 60 * 60 * 1000);
    }

    expect(grid.filter((day) => day.isToday)).toHaveLength(1);
  });

  it('marks a grid reference day as today across month boundaries', () => {
    const today = new Date(2026, 8, 23, 10, 0, 0);
    const grid = getJalaliMonthGrid(1405, 7, today);
    const todayCell = grid.find((day) => day.isToday);
    expect(todayCell).toBeDefined();
    expect(getJalaliYear(todayCell!.date)).toBe(1405);
    expect(getJalaliMonth(todayCell!.date) + 1).toBe(7);
    expect(getJalaliDate(todayCell!.date)).toBe(1);
  });

  it('adds and subtracts Jalali months across year boundaries', () => {
    expect(addJalaliMonths(1405, 7, 1)).toEqual({ year: 1405, month: 8 });
    expect(addJalaliMonths(1405, 12, 1)).toEqual({ year: 1406, month: 1 });
    expect(addJalaliMonths(1405, 1, -1)).toEqual({ year: 1404, month: 12 });
    expect(addJalaliMonths(1405, 6, 12)).toEqual({ year: 1406, month: 6 });
    expect(addJalaliMonths(1405, 1, -13)).toEqual({ year: 1403, month: 12 });
  });

  it('formats Jalali month titles with Persian digits', () => {
    expect(getJalaliMonthTitle(1405, 7)).toBe('مهر ۱۴۰۵');
    expect(getJalaliMonthTitle(1405, 12)).toBe('اسفند ۱۴۰۵');
    expect(getJalaliMonthTitle(1405, 7)).not.toMatch(/[A-Za-z0-9]/);
  });

  it('classifies event status at exact boundaries', () => {
    const startsAt = localIso(2026, 8, 23, 10, 0);
    const endsAt = localIso(2026, 8, 23, 12, 0);
    const startMs = Date.parse(startsAt);
    const endMs = Date.parse(endsAt);

    expect(getCalendarEventStatus(startsAt, endsAt, startMs - 1)).toBe('upcoming');
    expect(getCalendarEventStatus(startsAt, endsAt, startMs)).toBe('live');
    expect(getCalendarEventStatus(startsAt, endsAt, endMs - 1)).toBe('live');
    expect(getCalendarEventStatus(startsAt, endsAt, endMs)).toBe('ended');
    expect(getCalendarEventStatus('not-a-date', endsAt, startMs)).toBe('ended');
  });

  it('enforces RSVP and the 15-minute-early to end focus window', () => {
    const startsAt = localIso(2026, 8, 23, 10, 0);
    const endsAt = localIso(2026, 8, 23, 12, 0);
    const startMs = Date.parse(startsAt);
    const endMs = Date.parse(endsAt);
    const event = { starts_at: startsAt, ends_at: endsAt };

    expect(EVENT_START_EARLY_MS).toBe(15 * 60 * 1000);
    expect(canStartFocusForEvent(event, startMs - EVENT_START_EARLY_MS - 1, true)).toEqual({
      allowed: false,
      reason: 'too_early',
    });
    expect(canStartFocusForEvent(event, startMs - EVENT_START_EARLY_MS, true)).toEqual({
      allowed: true,
      reason: 'ok',
    });
    expect(canStartFocusForEvent(event, startMs, true)).toEqual({
      allowed: true,
      reason: 'ok',
    });
    expect(canStartFocusForEvent(event, endMs - 1, true)).toEqual({
      allowed: true,
      reason: 'ok',
    });
    expect(canStartFocusForEvent(event, endMs, true)).toEqual({
      allowed: false,
      reason: 'ended',
    });
    expect(canStartFocusForEvent(event, startMs, false)).toEqual({
      allowed: false,
      reason: 'not_joined',
    });
    expect(
      canStartFocusForEvent({ starts_at: endsAt, ends_at: startsAt }, startMs, true)
    ).toEqual({ allowed: false, reason: 'invalid' });
    expect(
      canStartFocusForEvent({ starts_at: 'bad', ends_at: endsAt }, startMs, true)
    ).toEqual({ allowed: false, reason: 'invalid' });
  });

  it('computes verified overlap minutes with floor and duration cap', () => {
    const event = {
      starts_at: localIso(2026, 8, 23, 10, 0),
      ends_at: localIso(2026, 8, 23, 12, 0),
    };

    // Session starts before the event and overlaps 30 minutes.
    expect(
      computeCreditedOverlapMinutes(
        {
          started_at: localIso(2026, 8, 23, 9, 30),
          ended_at: localIso(2026, 8, 23, 10, 30),
          duration_minutes: 60,
        },
        event
      )
    ).toBe(30);

    // Session ends after the event and overlaps 30 minutes.
    expect(
      computeCreditedOverlapMinutes(
        {
          started_at: localIso(2026, 8, 23, 11, 30),
          ended_at: localIso(2026, 8, 23, 13, 0),
          duration_minutes: 90,
        },
        event
      )
    ).toBe(30);

    // Credited minutes are capped by the recorded verified session duration.
    expect(
      computeCreditedOverlapMinutes(
        {
          started_at: localIso(2026, 8, 23, 10, 0),
          ended_at: localIso(2026, 8, 23, 11, 0),
          duration_minutes: 45,
        },
        event
      )
    ).toBe(45);

    // Partial-minute overlap floors to zero.
    expect(
      computeCreditedOverlapMinutes(
        {
          started_at: localIso(2026, 8, 23, 9, 59),
          ended_at: localIso(2026, 8, 23, 10, 0),
          duration_minutes: 1,
        },
        event
      )
    ).toBe(0);

    // Disjoint session gets no credit.
    expect(
      computeCreditedOverlapMinutes(
        {
          started_at: localIso(2026, 8, 23, 12, 0),
          ended_at: localIso(2026, 8, 23, 12, 30),
          duration_minutes: 30,
        },
        event
      )
    ).toBe(0);

    // Invalid ranges and timestamps return zero.
    expect(
      computeCreditedOverlapMinutes(
        {
          started_at: localIso(2026, 8, 23, 11, 0),
          ended_at: localIso(2026, 8, 23, 10, 30),
          duration_minutes: 30,
        },
        event
      )
    ).toBe(0);
    expect(
      computeCreditedOverlapMinutes(
        {
          started_at: localIso(2026, 8, 23, 10, 0),
          ended_at: localIso(2026, 8, 23, 10, 30),
          duration_minutes: Number.NaN,
        },
        event
      )
    ).toBe(0);
  });

  it('computes whole scheduled minutes safely', () => {
    const start = localIso(2026, 8, 23, 10, 0);
    expect(getEventDurationMinutes(start, localIso(2026, 8, 23, 11, 30))).toBe(90);
    expect(getEventDurationMinutes(start, start)).toBe(0);
    expect(getEventDurationMinutes(start, localIso(2026, 8, 23, 9, 0))).toBe(0);
    expect(getEventDurationMinutes('bad', start)).toBe(0);
  });

  it('round-trips local datetime input values', () => {
    const date = new Date(2026, 8, 23, 9, 5, 0, 0);
    const input = toLocalDateTimeInput(date);
    expect(input).toBe('2026-09-23T09:05');
    expect(fromLocalDateTimeInput(input)).toBe(date.toISOString());
    expect(toLocalDateTimeInput(fromLocalDateTimeInput(input))).toBe(input);
    expect(toLocalDateTimeInput(null)).toBe('');
    expect(fromLocalDateTimeInput('2026-09-23 09:05')).toBeNull();
    expect(fromLocalDateTimeInput('2026-02-30T10:00')).toBeNull();
    expect(fromLocalDateTimeInput('2026-13-01T10:00')).toBeNull();
  });

  it('groups by local day key and formats Jalali day headings/ranges', () => {
    const date = new Date(2026, 8, 23, 10, 0, 0);
    expect(getDayKey(date)).toBe('2026-09-23');
    expect(getDayKey('not-a-date')).toBe('');
    expect(fromLocalDateTimeInput(toLocalDateTimeInput(date))).toBe(date.toISOString());
    expect(getDayKey(date.toISOString())).toBe('2026-09-23');

    const heading = formatEventDayHeading(date);
    expect(heading).not.toBe('—');
    expect(heading).toContain('۱۴۰۵');
    expect(heading).not.toContain(',');
    expect(heading).toMatch(/^\S+ \S+ \S+ ۱۴۰۵$/);
    expect(formatEventDayHeading('bad')).toBe('—');

    const sameDay = formatEventTimeRange(
      localIso(2026, 8, 23, 10, 0),
      localIso(2026, 8, 23, 12, 30)
    );
    expect(sameDay).not.toBe('—');
    expect(sameDay).toContain('–');
    expect(sameDay).not.toMatch(/[A-Za-z0-9]/);

    const multiDay = formatEventTimeRange(
      localIso(2026, 8, 23, 23, 0),
      localIso(2026, 8, 24, 1, 0)
    );
    expect(multiDay).toContain(' – ');
    expect(multiDay).not.toMatch(/[A-Za-z0-9]/);

    expect(formatEventTimeRange('bad', 'also-bad')).toBe('—');
  });

  it('parses local day keys without UTC shift and rejects invalid dates', () => {
    const parsed = parseDayKey('2026-12-19');
    expect(parsed).not.toBeNull();
    expect(parsed!.getFullYear()).toBe(2026);
    expect(parsed!.getMonth()).toBe(11);
    expect(parsed!.getDate()).toBe(19);
    expect(parsed!.getHours()).toBe(12);
    expect(getDayKey(parsed!)).toBe('2026-12-19');

    expect(parseDayKey('2026-02-30')).toBeNull();
    expect(parseDayKey('2026-13-01')).toBeNull();
    expect(parseDayKey('2026-9-5')).toBeNull();
    expect(parseDayKey('')).toBeNull();
    expect(parseDayKey(null)).toBeNull();
  });

  it('parses 24h clock inputs with Persian/Arabic/ASCII digits', () => {
    expect(parseClockInput('18:30')).toEqual({
      hour: 18,
      minute: 30,
      normalized: '18:30',
    });
    expect(parseClockInput('۱۸:۰۵')).toEqual({
      hour: 18,
      minute: 5,
      normalized: '18:05',
    });
    expect(parseClockInput('٩:٠٥')).toEqual({
      hour: 9,
      minute: 5,
      normalized: '09:05',
    });
    expect(parseClockInput('1830')).toEqual({
      hour: 18,
      minute: 30,
      normalized: '18:30',
    });
    expect(parseClockInput('930')).toEqual({
      hour: 9,
      minute: 30,
      normalized: '09:30',
    });
    expect(parseClockInput('24:00')).toBeNull();
    expect(parseClockInput('18:60')).toBeNull();
    expect(parseClockInput('9:5')).toBeNull();
    expect(parseClockInput('ab:cd')).toBeNull();
    expect(parseClockInput('')).toBeNull();

    expect(formatClockInput(new Date(2026, 11, 19, 9, 5))).toBe('09:05');
    expect(formatClockInput('bad')).toBe('');
  });

  it('resolves day + clock boxes with overnight auto-rollover and strict bounds', () => {
    const day = new Date(2026, 11, 19, 12, 0, 0, 0);

    const sameDay = resolveEventWindowFromDayAndClocks(day, '۱۸:۰۰', '۱۹:۳۰');
    expect(sameDay.ok).toBe(true);
    if (sameDay.ok) {
      expect(sameDay.overnight).toBe(false);
      expect(sameDay.durationMinutes).toBe(90);
      expect(sameDay.startClock).toBe('18:00');
      expect(sameDay.endClock).toBe('19:30');
      expect(getDayKey(sameDay.starts_at)).toBe('2026-12-19');
      expect(getDayKey(sameDay.ends_at)).toBe('2026-12-19');
    }

    const overnight = resolveEventWindowFromDayAndClocks(day, '۲۳:۰۰', '۰۱:۰۰');
    expect(overnight.ok).toBe(true);
    if (overnight.ok) {
      expect(overnight.overnight).toBe(true);
      expect(overnight.durationMinutes).toBe(120);
      expect(getDayKey(overnight.starts_at)).toBe('2026-12-19');
      expect(getDayKey(overnight.ends_at)).toBe('2026-12-20');
    }

    // Typo like 18:00 -> 17:00 rolls to 23h and is rejected by the 12h cap.
    expect(resolveEventWindowFromDayAndClocks(day, '18:00', '17:00')).toEqual({
      ok: false,
      error: 'duration',
    });
    expect(resolveEventWindowFromDayAndClocks(day, '18:00', '18:00')).toEqual({
      ok: false,
      error: 'same_time',
    });
    expect(resolveEventWindowFromDayAndClocks(day, '18:00', '18:10')).toEqual({
      ok: false,
      error: 'duration',
    });
    expect(resolveEventWindowFromDayAndClocks(day, '25:00', '19:00')).toEqual({
      ok: false,
      error: 'invalid_start_clock',
    });
    expect(resolveEventWindowFromDayAndClocks(day, '18:00', 'bad')).toEqual({
      ok: false,
      error: 'invalid_end_clock',
    });
    expect(resolveEventWindowFromDayAndClocks(null, '18:00', '19:00')).toEqual({
      ok: false,
      error: 'invalid_day',
    });
  });

  it('builds safe default clocks including near-midnight today', () => {
    const otherDay = new Date(2026, 11, 20, 12, 0, 0, 0);
    const lateNow = new Date(2026, 11, 19, 23, 45, 0, 0);
    expect(buildDefaultClocksForDay(otherDay, lateNow)).toEqual({
      startClock: '18:00',
      endClock: '19:00',
    });
    expect(buildDefaultClocksForDay(lateNow, lateNow)).toEqual({
      startClock: '23:30',
      endClock: '00:30',
    });
  });

  it('maps new calendar SQL error codes and detects calendar errors', () => {
    expect(isCalendarErrorCode('LESSON_USED_BY_PUBLIC_EVENT')).toBe(true);
    expect(isCalendarErrorCode('EVENT_HAS_PARTICIPANTS')).toBe(true);
    expect(isCalendarErrorCode('INVALID_TARGET_MINUTES')).toBe(false);

    expect(
      formatCalendarError('LESSON_USED_BY_PUBLIC_EVENT', t.calendar.errSave, t)
    ).toBe(t.calendar.errLessonUsedByPublic);
    expect(
      formatCalendarError('EVENT_HAS_PARTICIPANTS', t.calendar.errSave, t)
    ).toBe(t.calendar.errEventHasParticipants);
    expect(
      formatCalendarError('SOME_OTHER_ERR', t.calendar.errSave, t)
    ).toBe(`${t.calendar.errSave} — SOME_OTHER_ERR`);
  });
});
