import { describe, expect, it } from 'vitest';
import {
  createDefaultNotificationPrefs,
  interpolateNotificationTemplate,
  isWithinQuietHours,
  matchesCustomRuleWindow,
  normalizeNotificationPrefs,
  validateNotificationPrefs,
  type CustomReminderRule,
} from '@/lib/notificationPrefs';
import {
  evaluateRoastCandidate,
  resolveTriggerCopy,
  type RoastEvaluationInput,
} from '@/lib/roastEngine';
import type {
  ActiveSessionRow,
  CalendarEventView,
  LessonRow,
  SubjectProgressRow,
  SubjectRow,
} from '@/types/database';

const LOCAL_NOW = new Date(2026, 11, 19, 20, 15, 0, 0); // Sat 20:15 local
const LOCAL_NOW_MS = LOCAL_NOW.getTime();
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function makeLesson(overrides: Partial<LessonRow> = {}): LessonRow {
  return {
    id: 'lesson-1',
    code: 'PHYS',
    title: 'فیزیک',
    is_default: true,
    is_shared: true,
    created_by: 'u1',
    exam_at: new Date(LOCAL_NOW_MS + 5 * DAY_MS).toISOString(),
    sort_order: 0,
    created_at: new Date(LOCAL_NOW_MS - 10 * DAY_MS).toISOString(),
    ...overrides,
  };
}

function makeSubject(overrides: Partial<SubjectRow> = {}): SubjectRow {
  return {
    id: 'sub-1',
    lesson_id: 'lesson-1',
    title: 'فصل ۱',
    total_pages: 100,
    sort_order: 0,
    created_at: new Date(LOCAL_NOW_MS - 10 * DAY_MS).toISOString(),
    ...overrides,
  };
}

function makeProgress(overrides: Partial<SubjectProgressRow> = {}): SubjectProgressRow {
  return {
    user_id: 'me',
    subject_id: 'sub-1',
    current_page: 20,
    is_done: false,
    updated_at: new Date(LOCAL_NOW_MS - HOUR_MS).toISOString(),
    ...overrides,
  };
}

function makeActiveSession(userId = 'me'): ActiveSessionRow {
  return {
    id: 'act-1',
    user_id: userId,
    mode: 'pomodoro',
    lesson_id: 'lesson-1',
    subject_id: null,
    target_minutes: 25,
    started_at: new Date(LOCAL_NOW_MS - 5 * 60_000).toISOString(),
    target_ends_at: new Date(LOCAL_NOW_MS + 20 * 60_000).toISOString(),
    pulse_expires_at: null,
    started_local_hour: 20,
  };
}

function makeCalendarEvent(
  overrides: Partial<CalendarEventView> = {}
): CalendarEventView {
  return {
    id: 'ev-1',
    creator_id: 'peer-1',
    title: 'مرور گروهی',
    notes: null,
    starts_at: new Date(LOCAL_NOW_MS + 40 * 60_000).toISOString(),
    ends_at: new Date(LOCAL_NOW_MS + 100 * 60_000).toISOString(),
    is_public: true,
    lesson_id: 'lesson-1',
    subject_id: null,
    created_at: new Date(LOCAL_NOW_MS - DAY_MS).toISOString(),
    updated_at: new Date(LOCAL_NOW_MS - DAY_MS).toISOString(),
    lesson_code: 'PHYS',
    lesson_title: 'فیزیک',
    subject_title: null,
    creator_username: 'ali',
    creator_display_name: 'علی',
    creator_avatar_url: null,
    is_joined: true,
    is_owner: false,
    scheduled_minutes: 60,
    participant_count: 2,
    total_credited_minutes: 0,
    participants: [],
    ...overrides,
  };
}

function makeBaseInput(
  overrides: Partial<RoastEvaluationInput> = {}
): RoastEvaluationInput {
  return {
    userId: 'me',
    userDisplayName: 'آریا',
    hostilityMode: 'unhinged',
    alertsMuted: false,
    myActiveSession: null,
    lessons: [],
    subjectsByLesson: {},
    progressBySubject: {},
    weeklyLeaderboard: [],
    activeSessions: [],
    profilesById: {},
    calendarEvents: [],
    lastMySessionAt: null,
    afkCount: 0,
    nowMs: LOCAL_NOW_MS,
    cooldowns: {},
    variantSeed: 0,
    ...overrides,
  };
}

describe('notificationPrefs normalization & validation', () => {
  it('returns defaults for null/corrupt input and clamps out-of-range fields', () => {
    const defaults = createDefaultNotificationPrefs();
    expect(normalizeNotificationPrefs(null)).toEqual(defaults);
    expect(normalizeNotificationPrefs([])).toEqual(defaults);

    const normalized = normalizeNotificationPrefs({
      suppressWhileStudying: false,
      quietHours: { enabled: true, start: '23:30', end: 'bad-time' },
      triggers: {
        calendar_event_due: {
          enabled: false,
          cooldownMinutes: 1, // clamp to 5
          threshold: 999, // clamp to 120
          messageMode: 'replace',
          customMessages: ['  بیدار شو  ', '', '   '],
        },
        exam_behind_pace: {
          cooldownMinutes: 9999, // clamp to 1440
          threshold: 0, // clamp to 1
          messageMode: 'weird', // fallback to default
        },
      },
      customRules: [
        {
          id: 'r1',
          enabled: true,
          title: '  مرور  ',
          message: '  بخون {lesson}  ',
          time: '20:00',
          days: [6, 6, 0, 99],
          lessonId: 'lesson-1',
        },
        {
          id: 'invalid-empty',
          enabled: true,
          title: '',
          message: 'text',
          time: '20:00',
          days: [0],
          lessonId: null,
        },
      ],
    });

    expect(normalized.suppressWhileStudying).toBe(false);
    expect(normalized.quietHours).toEqual({
      enabled: true,
      start: '23:30',
      end: '07:00',
    });
    expect(normalized.triggers.calendar_event_due).toEqual({
      enabled: false,
      cooldownMinutes: 5,
      threshold: 120,
      messageMode: 'replace',
      customMessages: ['بیدار شو'],
    });
    expect(normalized.triggers.exam_behind_pace.cooldownMinutes).toBe(1440);
    expect(normalized.triggers.exam_behind_pace.threshold).toBe(1);
    expect(normalized.triggers.exam_behind_pace.messageMode).toBe('default');
    expect(normalized.customRules).toEqual([
      {
        id: 'r1',
        enabled: true,
        title: 'مرور',
        message: 'بخون {lesson}',
        time: '20:00',
        days: [0, 6],
        lessonId: 'lesson-1',
      },
    ]);
  });

  it('rejects invalid preferences via strict Zod validation', () => {
    const valid = createDefaultNotificationPrefs();
    expect(validateNotificationPrefs(valid).ok).toBe(true);

    const badTime = createDefaultNotificationPrefs();
    badTime.quietHours = { enabled: true, start: '25:00', end: '07:00' };
    expect(validateNotificationPrefs(badTime).ok).toBe(false);

    const badRule = createDefaultNotificationPrefs();
    badRule.customRules = [
      {
        id: 'r1',
        enabled: true,
        title: 'یادآور',
        message: 'بخون',
        time: '20:00',
        days: [],
        lessonId: null,
      },
    ];
    expect(validateNotificationPrefs(badRule).ok).toBe(false);
  });
});

describe('quiet hours & custom rule scheduling', () => {
  it('handles same-day, overnight wrap, and equal start/end quiet hours', () => {
    const sameDay = { enabled: true, start: '14:00', end: '16:00' };
    expect(isWithinQuietHours(new Date(2026, 11, 19, 14, 0), sameDay)).toBe(true);
    expect(isWithinQuietHours(new Date(2026, 11, 19, 15, 59), sameDay)).toBe(true);
    expect(isWithinQuietHours(new Date(2026, 11, 19, 16, 0), sameDay)).toBe(false);

    const overnight = { enabled: true, start: '23:00', end: '07:00' };
    expect(isWithinQuietHours(new Date(2026, 11, 19, 23, 30), overnight)).toBe(true);
    expect(isWithinQuietHours(new Date(2026, 11, 19, 6, 59), overnight)).toBe(true);
    expect(isWithinQuietHours(new Date(2026, 11, 19, 7, 0), overnight)).toBe(false);
    expect(isWithinQuietHours(new Date(2026, 11, 19, 12, 0), overnight)).toBe(false);

    expect(
      isWithinQuietHours(new Date(2026, 11, 19, 12, 0), {
        enabled: true,
        start: '08:00',
        end: '08:00',
      })
    ).toBe(false);
  });

  it('matches custom rules inside the 60m catch-up window including midnight wrap', () => {
    const rule: CustomReminderRule = {
      id: 'r-late',
      enabled: true,
      title: 'مرور شب',
      message: 'درس بخون',
      time: '23:30',
      days: [6], // Saturday
      lessonId: null,
    };

    expect(
      matchesCustomRuleWindow(rule, new Date(2026, 11, 19, 23, 29)).matches
    ).toBe(false);
    expect(
      matchesCustomRuleWindow(rule, new Date(2026, 11, 19, 23, 45))
    ).toEqual({ matches: true, dayKey: '2026-12-19' });
    // Sunday 00:15 still catches up under Saturday's dayKey
    expect(
      matchesCustomRuleWindow(rule, new Date(2026, 11, 20, 0, 15))
    ).toEqual({ matches: true, dayKey: '2026-12-19' });
    expect(
      matchesCustomRuleWindow(rule, new Date(2026, 11, 20, 0, 30)).matches
    ).toBe(false);
  });

  it('interpolates known template variables and leaves unknown tokens intact', () => {
    expect(
      interpolateNotificationTemplate('پاشو {lesson} بخون ({pages} صفحه) {unknown}', {
        lesson: 'فیزیک',
        pages: '۴۰',
      })
    ).toBe('پاشو فیزیک بخون (۴۰ صفحه) {unknown}');
  });
});

describe('custom prefs inside roastEngine', () => {
  it('supports default, mix, and replace message modes with fallback on empty list', () => {
    const vars = {
      lessonLabel: 'فیزیک',
      daysLeft: 3,
      pagesLeft: 60,
      pagesPerDay: 20,
    };

    const replaced = resolveTriggerCopy('exam_behind_pace', 'quiet', vars, 0, {
      enabled: true,
      cooldownMinutes: 240,
      threshold: 14,
      messageMode: 'replace',
      customMessages: ['پاشو {lesson} بخون، {pages} صفحه مونده!'],
    });
    expect(replaced.message).toBe('پاشو فیزیک بخون، ۶۰ صفحه مونده!');

    const fallback = resolveTriggerCopy('exam_behind_pace', 'quiet', vars, 0, {
      enabled: true,
      cooldownMinutes: 240,
      threshold: 14,
      messageMode: 'replace',
      customMessages: [],
    });
    expect(fallback.message).toContain('فیزیک');

    const mixedCustom = resolveTriggerCopy('exam_behind_pace', 'quiet', vars, 2, {
      enabled: true,
      cooldownMinutes: 240,
      threshold: 14,
      messageMode: 'mix',
      customMessages: ['متن اختصاصی {lesson}'],
    });
    expect(mixedCustom.message).toBe('متن اختصاصی فیزیک');
  });

  it('honors quiet hours, suppressWhileStudying=false, per-trigger disable, and custom thresholds', () => {
    const prefs = createDefaultNotificationPrefs();
    prefs.quietHours = { enabled: true, start: '20:00', end: '21:00' };
    expect(
      evaluateRoastCandidate(
        makeBaseInput({
          prefs,
          lessons: [makeLesson()],
          subjectsByLesson: { 'lesson-1': [makeSubject()] },
        })
      )
    ).toBeNull();

    // Disable quiet hours, allow while studying
    prefs.quietHours.enabled = false;
    prefs.suppressWhileStudying = false;
    prefs.triggers.calendar_event_due.threshold = 45; // 40m away qualifies early -> CTA /calendar
    const earlyCal = evaluateRoastCandidate(
      makeBaseInput({
        prefs,
        myActiveSession: makeActiveSession('me'),
        calendarEvents: [makeCalendarEvent()],
      })
    );
    expect(earlyCal?.kind).toBe('calendar_event_due');
    expect(earlyCal?.ctaPath).toBe('/calendar');

    // Disable calendar trigger, expand exam horizon to 20d
    prefs.triggers.calendar_event_due.enabled = false;
    prefs.triggers.exam_behind_pace.threshold = 20;
    const farExam = evaluateRoastCandidate(
      makeBaseInput({
        prefs,
        lessons: [
          makeLesson({ exam_at: new Date(LOCAL_NOW_MS + 18 * DAY_MS).toISOString() }),
        ],
        subjectsByLesson: { 'lesson-1': [makeSubject()] },
        progressBySubject: { 'sub-1': makeProgress() },
      })
    );
    expect(farExam?.kind).toBe('exam_behind_pace');

    // Disable exam trigger, lower inactivity threshold to 6h
    prefs.triggers.exam_behind_pace.enabled = false;
    prefs.triggers.inactivity_afk.threshold = 6;
    const shortInactive = evaluateRoastCandidate(
      makeBaseInput({
        prefs,
        lessons: [makeLesson()],
        lastMySessionAt: new Date(LOCAL_NOW_MS - 8 * HOUR_MS).toISOString(),
      })
    );
    expect(shortInactive?.kind).toBe('inactivity_afk');
  });

  it('evaluates custom scheduled rules ahead of exam roasts and deduplicates per day', () => {
    const prefs = createDefaultNotificationPrefs();
    prefs.customRules = [
      {
        id: 'nightly-phys',
        enabled: true,
        title: 'مرور شبانه',
        message: '{name}، وقت {lesson} شد! {pages} صفحه مونده ({days} روز).',
        time: '20:00',
        days: [LOCAL_NOW.getDay()],
        lessonId: 'lesson-1',
      },
    ];

    const input = makeBaseInput({
      prefs,
      lessons: [makeLesson()],
      subjectsByLesson: { 'lesson-1': [makeSubject()] },
      progressBySubject: { 'sub-1': makeProgress() },
    });

    const first = evaluateRoastCandidate(input);
    expect(first?.kind).toBe('custom_rule');
    expect(first?.key).toBe('custom_rule:nightly-phys:2026-12-19');
    expect(first?.message).toBe('آریا، وقت فیزیک شد! ۸۰ صفحه مونده (۵ روز).');
    expect(first?.ctaPath).toBe('/?lesson=lesson-1');

    // Once shown today, falls through to exam_behind_pace
    const second = evaluateRoastCandidate({
      ...input,
      cooldowns: { [first!.key]: LOCAL_NOW_MS },
    });
    expect(second?.kind).toBe('exam_behind_pace');
  });
});
