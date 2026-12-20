import { describe, expect, it } from 'vitest';
import {
  INVITE_CODE_MAX_LENGTH,
  calendarEventFormSchema,
  calendarEventTitleSchema,
  calendarNotesSchema,
  displayNameSchema,
  examTimestampSchema,
  inviteCodeSchema,
  lessonCodeSchema,
  lessonFormSchema,
  lessonTitleSchema,
  pageCountInputSchema,
  pomodoroMinutesSchema,
  pulseCodeSchema,
  signUpSchema,
  subjectFormSchema,
  usernameSchema,
} from '@/lib/validation';

describe('validation', () => {
  it('normalizes and validates usernames strictly', () => {
    expect(usernameSchema.parse('  Ali_42 ')).toBe('ali_42');
    expect(usernameSchema.parse('sara_۰۹')).toBe('sara_09');
    expect(usernameSchema.safeParse('ab').success).toBe(false);
    expect(usernameSchema.safeParse('bad user!').success).toBe(false);
  });

  it('normalizes signup invite code and validates signup bundle', () => {
    expect(INVITE_CODE_MAX_LENGTH).toBe(64);
    expect(inviteCodeSchema.parse(' study-۴am ')).toBe('STUDY-4AM');
    expect(inviteCodeSchema.safeParse('A'.repeat(64)).success).toBe(true);
    const tooLong = inviteCodeSchema.safeParse('A'.repeat(65));
    expect(tooLong.success).toBe(false);
    if (!tooLong.success) {
      expect(tooLong.error.issues[0]?.message).toMatch(/۶۴/);
      expect(tooLong.error.issues[0]?.message).not.toMatch(/[A-Za-z]/);
    }
    const ok = signUpSchema.safeParse({
      username: 'Nima_1',
      displayName: 'نیما',
      password: 'secretpassword',
      inviteCode: 'study-4am',
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.username).toBe('nima_1');
      expect(ok.data.inviteCode).toBe('STUDY-4AM');
    }
    const badUser = usernameSchema.safeParse('ab');
    expect(badUser.success).toBe(false);
    if (!badUser.success) {
      expect(badUser.error.issues[0]?.message).not.toMatch(/[A-Za-z]/);
    }
  });

  it('accepts Persian and Arabic digits in page counts and durations', () => {
    expect(pageCountInputSchema.parse('۴۲')).toBe(42);
    expect(pageCountInputSchema.parse('١٢٠')).toBe(120);
    expect(pageCountInputSchema.safeParse('۵۰۰۱').success).toBe(false);
    expect(pageCountInputSchema.safeParse('-5').success).toBe(false);
    expect(pageCountInputSchema.safeParse('12.5').success).toBe(false);

    expect(pomodoroMinutesSchema.parse('۵۰')).toBe(50);
    expect(pomodoroMinutesSchema.safeParse('۰').success).toBe(false);
    expect(pomodoroMinutesSchema.safeParse('181').success).toBe(false);
  });

  it('validates lesson, subject, exam timestamp, and pulse code schemas', () => {
    expect(
      lessonFormSchema.parse({
        title: '  Operating System ',
        code: 'os',
        is_shared: true,
        exam_at: '2026-06-01T09:00:00Z',
      })
    ).toEqual({
      title: 'Operating System',
      code: 'OS',
      is_shared: true,
      exam_at: '2026-06-01T09:00:00Z',
    });

    expect(examTimestampSchema.parse('')).toBeNull();
    expect(examTimestampSchema.safeParse('not-a-date').success).toBe(false);
    expect(lessonCodeSchema.parse('  ')).toBe('');
    expect(lessonCodeSchema.parse(undefined)).toBe('');
    expect(lessonCodeSchema.safeParse('ABCDEFGHI').success).toBe(false);
    expect(
      lessonFormSchema.parse({
        title: 'شبکه',
        is_shared: false,
        exam_at: null,
      }).code
    ).toBe('');

    expect(
      subjectFormSchema.parse({ title: 'Deadlocks', total_pages: '۳۸' })
    ).toEqual({ title: 'Deadlocks', total_pages: 38 });

    expect(pulseCodeSchema.parse(' k۷m ')).toBe('K7M');
    expect(pulseCodeSchema.safeParse('A0B').success).toBe(false);
    expect(pulseCodeSchema.safeParse('AB').success).toBe(false);
  });

  it('validates calendar event titles, notes, window, and subject link', () => {
    expect(calendarEventTitleSchema.parse('  مرور فصل ۳  ')).toBe('مرور فصل ۳');
    expect(calendarEventTitleSchema.safeParse('   ').success).toBe(false);
    expect(calendarEventTitleSchema.safeParse('x'.repeat(81)).success).toBe(false);
    expect(calendarEventTitleSchema.safeParse('x'.repeat(80)).success).toBe(true);

    expect(calendarNotesSchema.parse('  ')).toBeNull();
    expect(calendarNotesSchema.parse(undefined)).toBeNull();
    expect(calendarNotesSchema.parse('  یادداشت  ')).toBe('یادداشت');
    expect(calendarNotesSchema.safeParse('x'.repeat(280)).success).toBe(true);
    expect(calendarNotesSchema.safeParse('x'.repeat(281)).success).toBe(false);

    const start = new Date('2026-09-23T10:00:00.000Z');
    const end = new Date('2026-09-23T11:30:00.000Z');
    const valid = calendarEventFormSchema.parse({
      title: '  جلسه تمرکز  ',
      notes: '   ',
      starts_at: start,
      ends_at: end,
      lesson_id: '  ',
      subject_id: '',
    });
    expect(valid).toEqual({
      title: 'جلسه تمرکز',
      notes: null,
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
      is_public: false,
      lesson_id: null,
      subject_id: null,
    });

    // Duration bounds: 15 minutes and 12 hours are valid; outside is not.
    const base = {
      title: 'بازه',
      notes: null,
      starts_at: start,
      ends_at: new Date(start.getTime() + 15 * 60_000),
      is_public: true,
      lesson_id: 'lesson-1',
      subject_id: 'subject-1',
    };
    expect(calendarEventFormSchema.safeParse(base).success).toBe(true);
    expect(
      calendarEventFormSchema.safeParse({
        ...base,
        ends_at: new Date(start.getTime() + 15 * 60_000 - 1),
      }).success
    ).toBe(false);
    expect(
      calendarEventFormSchema.safeParse({
        ...base,
        ends_at: new Date(start.getTime() + 12 * 60 * 60_000),
      }).success
    ).toBe(true);
    expect(
      calendarEventFormSchema.safeParse({
        ...base,
        ends_at: new Date(start.getTime() + 12 * 60 * 60_000 + 1),
      }).success
    ).toBe(false);
    expect(
      calendarEventFormSchema.safeParse({
        ...base,
        ends_at: new Date(start.getTime() - 60_000),
      }).success
    ).toBe(false);

    // A subject requires a lesson, and dates must parse.
    expect(
      calendarEventFormSchema.safeParse({ ...base, lesson_id: null }).success
    ).toBe(false);
    expect(
      calendarEventFormSchema.safeParse({ ...base, starts_at: 'not-a-date' }).success
    ).toBe(false);
  });

  it('rejects internal whitespace and out-of-bounds invite codes', () => {
    expect(inviteCodeSchema.parse('  pomo-9x4k  ')).toBe('POMO-9X4K');
    expect(inviteCodeSchema.safeParse('STUDY NIGHT').success).toBe(false);
    expect(inviteCodeSchema.safeParse('A\tB').success).toBe(false);
    expect(inviteCodeSchema.safeParse('A\nB').success).toBe(false);
    expect(inviteCodeSchema.safeParse('AB1').success).toBe(false);
    expect(inviteCodeSchema.safeParse('A'.repeat(65)).success).toBe(false);
  });

  it('strips bidi control characters across user-facing text schemas', () => {
    expect(displayNameSchema.parse('\u2069\u202Ea')).toBe('a');
    expect(displayNameSchema.parse('علی\u202E۱۲۰ دقیقه')).toBe('علی۱۲۰ دقیقه');
    expect(displayNameSchema.safeParse('\u202E\u2066\u2069').success).toBe(false);

    expect(lessonCodeSchema.parse(' \u2066os\u2069 ')).toBe('OS');
    expect(lessonTitleSchema.parse('علی\u202E۱۲۰ دقیقه')).toBe('علی۱۲۰ دقیقه');
    expect(
      subjectFormSchema.parse({ title: '\u2069\u202Ea', total_pages: 10 }).title
    ).toBe('a');
    expect(calendarEventTitleSchema.parse('علی\u202E۱۲۰ دقیقه')).toBe(
      'علی۱۲۰ دقیقه'
    );
    expect(calendarNotesSchema.parse('\u2069\u202Ea')).toBe('a');
    expect(calendarNotesSchema.parse('\u200E\u200F\u061C')).toBeNull();
  });
});
