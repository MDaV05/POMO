import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatRoastCopy, type RoastTriggerKind } from '@/lib/i18n';
import {
  BROWSER_NOTIF_ENABLED_KEY,
  CALENDAR_DUE_COOLDOWN_MS,
  DEFAULT_ROAST_COOLDOWN_MS,
  ROAST_COOLDOWNS_KEY,
  evaluateRoastCandidate,
  getBrowserNotifEnabledKey,
  getRoastCooldownsKey,
  isBrowserNotificationEnabled,
  loadRoastCooldowns,
  maybeSendBrowserNotification,
  recordRoastCooldown,
  setBrowserNotificationEnabled,
  type RoastEvaluationInput,
} from '@/lib/roastEngine';
import type {
  ActiveSessionRow,
  CalendarEventView,
  HostilityMode,
  LeaderboardRow,
  LessonRow,
  ProfileRow,
  SubjectProgressRow,
  SubjectRow,
} from '@/types/database';

const BASE_NOW = Date.parse('2026-12-19T10:00:00.000Z');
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
    exam_at: new Date(BASE_NOW + 4 * DAY_MS).toISOString(),
    sort_order: 0,
    created_at: new Date(BASE_NOW - 10 * DAY_MS).toISOString(),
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
    created_at: new Date(BASE_NOW - 10 * DAY_MS).toISOString(),
    ...overrides,
  };
}

function makeProgress(overrides: Partial<SubjectProgressRow> = {}): SubjectProgressRow {
  return {
    user_id: 'me',
    subject_id: 'sub-1',
    current_page: 20,
    is_done: false,
    updated_at: new Date(BASE_NOW - HOUR_MS).toISOString(),
    ...overrides,
  };
}

function makeActiveSession(overrides: Partial<ActiveSessionRow> = {}): ActiveSessionRow {
  return {
    id: 'act-1',
    user_id: 'peer-1',
    mode: 'pomodoro',
    lesson_id: 'lesson-1',
    subject_id: null,
    target_minutes: 25,
    started_at: new Date(BASE_NOW - 10 * 60_000).toISOString(),
    target_ends_at: new Date(BASE_NOW + 15 * 60_000).toISOString(),
    pulse_expires_at: null,
    started_local_hour: 13,
    ...overrides,
  };
}

function makeProfile(overrides: Partial<ProfileRow> = {}): ProfileRow {
  return {
    id: 'peer-1',
    username: 'ali',
    display_name: 'علی',
    avatar_url: null,
    hostility_mode: 'unhinged',
    alerts_muted: false,
    afk_count: 0,
    is_admin: false,
    timezone: 'Asia/Tehran',
    created_at: new Date(BASE_NOW - 30 * DAY_MS).toISOString(),
    ...overrides,
  };
}

function makeLeaderboardRow(overrides: Partial<LeaderboardRow> = {}): LeaderboardRow {
  return {
    user_id: 'peer-1',
    username: 'ali',
    display_name: 'علی',
    avatar_url: null,
    afk_count: 0,
    total_minutes: 180,
    is_active: false,
    active_lesson_id: null,
    last_session_at: new Date(BASE_NOW - 2 * HOUR_MS).toISOString(),
    shared_lesson_progress: [],
    ...overrides,
  };
}

function makeCalendarEvent(
  overrides: Partial<CalendarEventView> = {}
): CalendarEventView {
  return {
    id: 'ev-1',
    creator_id: 'peer-1',
    title: 'مرور گروهی فیزیک',
    notes: null,
    starts_at: new Date(BASE_NOW + 10 * 60_000).toISOString(),
    ends_at: new Date(BASE_NOW + 70 * 60_000).toISOString(),
    is_public: true,
    lesson_id: 'lesson-1',
    subject_id: 'sub-1',
    created_at: new Date(BASE_NOW - DAY_MS).toISOString(),
    updated_at: new Date(BASE_NOW - DAY_MS).toISOString(),
    lesson_code: 'PHYS',
    lesson_title: 'فیزیک',
    subject_title: 'فصل ۱',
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
    nowMs: BASE_NOW,
    cooldowns: {},
    variantSeed: 0,
    ...overrides,
  };
}

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('formatRoastCopy', () => {
  it('renders every trigger × hostility mode cleanly without Latin text or raw placeholders', () => {
    const kinds: RoastTriggerKind[] = [
      'calendar_event_due',
      'exam_behind_pace',
      'rank_shame',
      'peers_studying_now',
      'inactivity_afk',
    ];
    const tones: HostilityMode[] = ['quiet', 'passive_aggressive', 'unhinged'];

    for (const kind of kinds) {
      const seen = new Set<string>();
      for (const tone of tones) {
        const res = formatRoastCopy(
          kind,
          tone,
          {
            eventTitle: 'حل تمرین',
            isLive: true,
            minutesUntil: 10,
            lessonLabel: 'فیزیک',
            daysLeft: 4,
            pagesLeft: 80,
            pagesPerDay: 20,
            isZeroProgress: false,
            rank: 3,
            totalUsers: 3,
            aboveName: 'سارا',
            leaderName: 'علی',
            gapMinutes: 90,
            leaderGapMinutes: 180,
            peerName: 'علی',
            peerCount: 2,
            silentHours: 24,
            afkCount: 2,
          },
          0
        );
        expect(res.stamp.trim().length, `${kind}:${tone} stamp`).toBeGreaterThan(0);
        expect(res.message.trim().length, `${kind}:${tone} msg`).toBeGreaterThan(10);
        expect(res.message, `${kind}:${tone} latin`).not.toMatch(/[A-Za-z]/);
        expect(res.message, `${kind}:${tone} undef`).not.toContain('undefined');
        expect(res.message, `${kind}:${tone} placeholder`).not.toMatch(/\{\w+\}/);
        seen.add(res.message);
      }
      expect(seen.size, `${kind} distinct across tones`).toBe(3);
    }
  });

  it('handles today exams and rank ties cleanly', () => {
    const todayExam = formatRoastCopy(
      'exam_behind_pace',
      'quiet',
      {
        lessonLabel: 'ریاضی',
        daysLeft: 0,
        pagesLeft: 25,
        pagesPerDay: 25,
      },
      0
    );
    expect(todayExam.message).toContain('همین امروز');
    expect(todayExam.message).not.toContain('۰ روز');

    const tiedRank = formatRoastCopy(
      'rank_shame',
      'unhinged',
      {
        rank: 3,
        totalUsers: 3,
        aboveName: 'رضا',
        leaderName: 'علی',
        gapMinutes: 0,
        leaderGapMinutes: 60,
      },
      2
    );
    expect(tiedRank.message).not.toContain('۰ دقیقه عقبی');
    expect(tiedRank.message).toContain('رضا');
  });
});

describe('evaluateRoastCandidate', () => {
  it('suppresses roasts when muted or when user already has an active session', () => {
    const fullInput = makeBaseInput({
      calendarEvents: [makeCalendarEvent()],
      lessons: [makeLesson()],
      subjectsByLesson: { 'lesson-1': [makeSubject()] },
    });

    expect(
      evaluateRoastCandidate({ ...fullInput, alertsMuted: true })
    ).toBeNull();

    expect(
      evaluateRoastCandidate({
        ...fullInput,
        myActiveSession: makeActiveSession({ user_id: 'me' }),
      })
    ).toBeNull();
  });

  it('respects strict priority order: calendar > exam > rank > peers > inactivity', () => {
    const allTriggers = makeBaseInput({
      calendarEvents: [makeCalendarEvent()],
      lessons: [makeLesson()],
      subjectsByLesson: { 'lesson-1': [makeSubject()] },
      progressBySubject: { 'sub-1': makeProgress() },
      weeklyLeaderboard: [
        makeLeaderboardRow({ user_id: 'peer-1', total_minutes: 180 }),
        makeLeaderboardRow({ user_id: 'me', display_name: 'من', total_minutes: 20 }),
      ],
      activeSessions: [makeActiveSession()],
      profilesById: { 'peer-1': makeProfile() },
      lastMySessionAt: new Date(BASE_NOW - 24 * HOUR_MS).toISOString(),
      afkCount: 1,
    });

    const c1 = evaluateRoastCandidate(allTriggers);
    expect(c1?.kind).toBe('calendar_event_due');
    expect(c1?.ctaPath).toBe('/?lesson=lesson-1&subject=sub-1&event=ev-1');

    const cooldowns1 = { [c1!.key]: BASE_NOW };
    const c2 = evaluateRoastCandidate({ ...allTriggers, cooldowns: cooldowns1 });
    expect(c2?.kind).toBe('exam_behind_pace');
    expect(c2?.ctaPath).toBe('/?lesson=lesson-1');

    const cooldowns2 = { ...cooldowns1, [c2!.key]: BASE_NOW };
    const c3 = evaluateRoastCandidate({ ...allTriggers, cooldowns: cooldowns2 });
    expect(c3?.kind).toBe('rank_shame');
    expect(c3?.ctaPath).toBe('/leaderboard');

    const cooldowns3 = { ...cooldowns2, [c3!.key]: BASE_NOW };
    const c4 = evaluateRoastCandidate({ ...allTriggers, cooldowns: cooldowns3 });
    expect(c4?.kind).toBe('peers_studying_now');

    const cooldowns4 = { ...cooldowns3, [c4!.key]: BASE_NOW };
    const c5 = evaluateRoastCandidate({ ...allTriggers, cooldowns: cooldowns4 });
    expect(c5?.kind).toBe('inactivity_afk');
  });

  it('skips calendar events that are unjoined, ended, or more than 15m out, and prefers live events', () => {
    const unjoined = makeCalendarEvent({ id: 'ev-unjoined', is_joined: false });
    const tooEarly = makeCalendarEvent({
      id: 'ev-early',
      starts_at: new Date(BASE_NOW + 30 * 60_000).toISOString(),
      ends_at: new Date(BASE_NOW + 90 * 60_000).toISOString(),
    });
    const ended = makeCalendarEvent({
      id: 'ev-ended',
      starts_at: new Date(BASE_NOW - 90 * 60_000).toISOString(),
      ends_at: new Date(BASE_NOW - 10 * 60_000).toISOString(),
    });
    expect(
      evaluateRoastCandidate(
        makeBaseInput({ calendarEvents: [unjoined, tooEarly, ended] })
      )
    ).toBeNull();

    const soon = makeCalendarEvent({
      id: 'ev-soon',
      starts_at: new Date(BASE_NOW + 5 * 60_000).toISOString(),
      ends_at: new Date(BASE_NOW + 65 * 60_000).toISOString(),
    });
    const live = makeCalendarEvent({
      id: 'ev-live',
      starts_at: new Date(BASE_NOW - 10 * 60_000).toISOString(),
      ends_at: new Date(BASE_NOW + 50 * 60_000).toISOString(),
    });
    const picked = evaluateRoastCandidate(
      makeBaseInput({ calendarEvents: [soon, live] })
    );
    expect(picked?.key).toBe('calendar_event_due:ev-live');
  });

  it('skips exam trigger when completed, >14d out, passed, or missing subjects', () => {
    const passed = makeLesson({
      id: 'l-passed',
      exam_at: new Date(BASE_NOW - HOUR_MS).toISOString(),
    });
    const far = makeLesson({
      id: 'l-far',
      exam_at: new Date(BASE_NOW + 20 * DAY_MS).toISOString(),
    });
    const noSubjects = makeLesson({ id: 'l-empty' });
    const doneLesson = makeLesson({ id: 'l-done' });

    const candidate = evaluateRoastCandidate(
      makeBaseInput({
        lessons: [passed, far, noSubjects, doneLesson],
        subjectsByLesson: {
          'l-passed': [makeSubject({ id: 's-passed', lesson_id: 'l-passed' })],
          'l-far': [makeSubject({ id: 's-far', lesson_id: 'l-far' })],
          'l-done': [makeSubject({ id: 's-done', lesson_id: 'l-done', total_pages: 50 })],
        },
        progressBySubject: {
          's-done': makeProgress({ subject_id: 's-done', current_page: 50, is_done: true }),
        },
      })
    );
    expect(candidate).toBeNull();
  });

  it('skips rank shame when everyone is at 0 minutes or user is not dead last', () => {
    expect(
      evaluateRoastCandidate(
        makeBaseInput({
          weeklyLeaderboard: [
            makeLeaderboardRow({ user_id: 'a', total_minutes: 0 }),
            makeLeaderboardRow({ user_id: 'me', total_minutes: 0 }),
          ],
        })
      )
    ).toBeNull();

    expect(
      evaluateRoastCandidate(
        makeBaseInput({
          weeklyLeaderboard: [
            makeLeaderboardRow({ user_id: 'a', total_minutes: 200 }),
            makeLeaderboardRow({ user_id: 'me', total_minutes: 100 }),
            makeLeaderboardRow({ user_id: 'c', total_minutes: 10 }),
          ],
        })
      )
    ).toBeNull();
  });

  it('uses distinct cooldowns (30m calendar, 4h others) and prunes expired storage entries', () => {
    const calendarEvent = makeCalendarEvent();
    const afterRecord = recordRoastCooldown({}, 'calendar_event_due:ev-1', BASE_NOW);
    expect(
      evaluateRoastCandidate(
        makeBaseInput({
          calendarEvents: [calendarEvent],
          cooldowns: afterRecord,
          nowMs: BASE_NOW + CALENDAR_DUE_COOLDOWN_MS - 1,
        })
      )
    ).toBeNull();
    expect(
      evaluateRoastCandidate(
        makeBaseInput({
          calendarEvents: [calendarEvent],
          cooldowns: afterRecord,
          nowMs: BASE_NOW + CALENDAR_DUE_COOLDOWN_MS,
        })
      )?.kind
    ).toBe('calendar_event_due');

    const examInput = makeBaseInput({
      lessons: [makeLesson()],
      subjectsByLesson: { 'lesson-1': [makeSubject()] },
      cooldowns: { 'exam_behind_pace:lesson-1': BASE_NOW },
    });
    expect(
      evaluateRoastCandidate({
        ...examInput,
        nowMs: BASE_NOW + DEFAULT_ROAST_COOLDOWN_MS - 1,
      })
    ).toBeNull();
    expect(
      evaluateRoastCandidate({
        ...examInput,
        nowMs: BASE_NOW + DEFAULT_ROAST_COOLDOWN_MS,
      })?.kind
    ).toBe('exam_behind_pace');

    localStorage.setItem(
      ROAST_COOLDOWNS_KEY,
      JSON.stringify({
        fresh: BASE_NOW - HOUR_MS,
        stale: BASE_NOW - 10 * DAY_MS,
      })
    );
    const loaded = loadRoastCooldowns(BASE_NOW);
    expect(loaded).toEqual({ fresh: BASE_NOW - HOUR_MS });

    localStorage.setItem(ROAST_COOLDOWNS_KEY, '{not-json');
    expect(loadRoastCooldowns(BASE_NOW)).toEqual({});
  });

  it('scopes roast cooldowns and browser notification toggle per userId', () => {
    const keyA = getRoastCooldownsKey('user-a');
    const keyB = getRoastCooldownsKey('user-b');
    expect(keyA).not.toBe(keyB);

    recordRoastCooldown({}, 'exam:os', BASE_NOW, undefined, 'user-a');
    expect(loadRoastCooldowns(BASE_NOW, undefined, 'user-a')).toEqual({
      'exam:os': BASE_NOW,
    });
    expect(loadRoastCooldowns(BASE_NOW, undefined, 'user-b')).toEqual({});

    setBrowserNotificationEnabled(true, undefined, 'user-a');
    expect(localStorage.getItem(getBrowserNotifEnabledKey('user-a'))).toBe('true');
    expect(isBrowserNotificationEnabled(undefined, 'user-a')).toBe(true);
    expect(isBrowserNotificationEnabled(undefined, 'user-b')).toBe(false);
  });
});

describe('maybeSendBrowserNotification', () => {
  it('only sends when opted in, granted, and tab is backgrounded, then navigates on click', () => {
    const candidate = evaluateRoastCandidate(
      makeBaseInput({ calendarEvents: [makeCalendarEvent()] })
    )!;
    const instances: Array<{
      title: string;
      options?: NotificationOptions;
      onclick: (() => void) | null;
      close: ReturnType<typeof vi.fn>;
    }> = [];

    class FakeNotification {
      static permission: NotificationPermission = 'granted';
      static requestPermission = vi.fn(async () => 'granted' as NotificationPermission);
      title: string;
      options?: NotificationOptions;
      onclick: (() => void) | null = null;
      close = vi.fn();
      constructor(title: string, options?: NotificationOptions) {
        this.title = title;
        this.options = options;
        instances.push(this);
      }
    }

    vi.stubGlobal('Notification', FakeNotification);
    const focusSpy = vi.spyOn(window, 'focus').mockImplementation(() => undefined);
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);

    // Disabled by default
    expect(maybeSendBrowserNotification(candidate)).toEqual({
      sent: false,
      error: null,
    });
    expect(instances).toHaveLength(0);

    // Enabled + backgrounded -> sends and wires click handler
    setBrowserNotificationEnabled(true);
    expect(localStorage.getItem(BROWSER_NOTIF_ENABLED_KEY)).toBe('true');
    const onNavigate = vi.fn();
    expect(maybeSendBrowserNotification(candidate, { onNavigate })).toEqual({
      sent: true,
      error: null,
    });
    expect(instances).toHaveLength(1);
    expect(instances[0].options?.body).toBe(candidate.message);
    instances[0].onclick?.();
    expect(focusSpy).toHaveBeenCalled();
    expect(onNavigate).toHaveBeenCalledWith(candidate.ctaPath);
    expect(instances[0].close).toHaveBeenCalled();

    // Focused tab -> skipped
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    expect(maybeSendBrowserNotification(candidate, { onNavigate })).toEqual({
      sent: false,
      error: null,
    });
    expect(instances).toHaveLength(1);
  });

  it('strips bidi control characters from notification title and body', () => {
    const candidate = evaluateRoastCandidate(
      makeBaseInput({ calendarEvents: [makeCalendarEvent()] })
    )!;
    const pollutedCandidate = {
      ...candidate,
      title: '\u2069\u202Ea',
      message: 'علی\u202E۱۲۰ دقیقه\u2066!\u2069',
    };
    const captured: Array<{ title: string; body?: string }> = [];

    class CapturingNotification {
      static permission: NotificationPermission = 'granted';
      static requestPermission = vi.fn(async () => 'granted' as NotificationPermission);
      onclick: (() => void) | null = null;
      close = vi.fn();
      constructor(title: string, options?: NotificationOptions) {
        captured.push({ title, body: options?.body });
      }
    }

    vi.stubGlobal('Notification', CapturingNotification);
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    setBrowserNotificationEnabled(true);

    expect(maybeSendBrowserNotification(pollutedCandidate)).toEqual({
      sent: true,
      error: null,
    });
    expect(captured).toEqual([
      {
        title: 'a',
        body: 'علی۱۲۰ دقیقه!',
      },
    ]);
  });

  it('surfaces constructor errors instead of swallowing them', () => {
    const candidate = evaluateRoastCandidate(
      makeBaseInput({ calendarEvents: [makeCalendarEvent()] })
    )!;
    class BrokenNotification {
      static permission: NotificationPermission = 'granted';
      static requestPermission = vi.fn(async () => 'granted' as NotificationPermission);
      constructor() {
        throw new Error('notification blocked');
      }
    }
    vi.stubGlobal('Notification', BrokenNotification);
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    setBrowserNotificationEnabled(true);

    const res = maybeSendBrowserNotification(candidate);
    expect(res.sent).toBe(false);
    expect(res.error).toBe('notification blocked');
  });
});
