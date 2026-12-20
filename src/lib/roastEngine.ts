import { canStartFocusForEvent } from '@/lib/calendar';
import { computeAutoPace, formatLocaleNumber } from '@/lib/dates';
import {
  buildRoastTemplateVars,
  getRoastDefaultPool,
  isolateBidiIfLatin,
  stripBidiControls,
  t,
  type RoastCopyVars,
  type RoastTriggerKind,
} from '@/lib/i18n';
import {
  createDefaultNotificationPrefs,
  createDefaultTriggerPreference,
  interpolateNotificationTemplate,
  isWithinQuietHours,
  matchesCustomRuleWindow,
  type CustomReminderRule,
  type NotificationPrefs,
  type TriggerPreference,
} from '@/lib/notificationPrefs';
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

export const ROAST_COOLDOWNS_KEY = 'pomo:roast-cooldowns:v1';
export const BROWSER_NOTIF_ENABLED_KEY = 'pomo:browser-notifications:v1';

export function getRoastCooldownsKey(userId?: string): string {
  return userId ? `${ROAST_COOLDOWNS_KEY}:${userId}` : ROAST_COOLDOWNS_KEY;
}

export function getBrowserNotifEnabledKey(userId?: string): string {
  return userId
    ? `${BROWSER_NOTIF_ENABLED_KEY}:${userId}`
    : BROWSER_NOTIF_ENABLED_KEY;
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const CALENDAR_DUE_COOLDOWN_MS = 30 * MINUTE_MS;
export const DEFAULT_ROAST_COOLDOWN_MS = 4 * HOUR_MS;
export const CUSTOM_RULE_DEDUPE_MS = 24 * HOUR_MS;
export const ROAST_PRUNE_AFTER_MS = 7 * DAY_MS;

export const EXAM_HORIZON_DAYS = 14;
export const INACTIVITY_THRESHOLD_MS = 18 * HOUR_MS;

export type RoastCandidateKind = RoastTriggerKind | 'custom_rule';

export const ROAST_PRIORITY: Record<RoastCandidateKind, number> = {
  calendar_event_due: 1,
  custom_rule: 2,
  exam_behind_pace: 3,
  rank_shame: 4,
  peers_studying_now: 5,
  inactivity_afk: 6,
};

export interface RoastCandidate {
  key: string;
  kind: RoastCandidateKind;
  priority: number;
  cooldownMs: number;
  stamp: string;
  title: string;
  message: string;
  ctaLabel: string;
  ctaPath: string;
  vars: RoastCopyVars;
}

export interface RoastEvaluationInput {
  userId: string;
  userDisplayName?: string;
  hostilityMode: HostilityMode;
  alertsMuted: boolean;
  myActiveSession: ActiveSessionRow | null;
  lessons: LessonRow[];
  subjectsByLesson: Record<string, SubjectRow[]>;
  progressBySubject: Record<string, SubjectProgressRow>;
  weeklyLeaderboard: LeaderboardRow[];
  activeSessions: ActiveSessionRow[];
  profilesById: Record<string, ProfileRow>;
  calendarEvents: CalendarEventView[];
  lastMySessionAt: string | null;
  afkCount: number;
  nowMs: number;
  cooldowns: Record<string, number>;
  prefs?: NotificationPrefs;
  variantSeed?: number;
}

export type BrowserNotificationPermissionState =
  | 'unsupported'
  | 'default'
  | 'granted'
  | 'denied';

export interface BrowserNotificationResult {
  sent: boolean;
  error: string | null;
}

export const SAMPLE_ROAST_VARS: Record<RoastTriggerKind, RoastCopyVars> = {
  calendar_event_due: {
    eventTitle: 'مرور گروهی فیزیک',
    isLive: true,
    minutesUntil: 0,
  },
  exam_behind_pace: {
    lessonLabel: 'فیزیک',
    daysLeft: 4,
    pagesLeft: 84,
    pagesPerDay: 21,
    isZeroProgress: false,
  },
  rank_shame: {
    rank: 4,
    totalUsers: 4,
    aboveName: 'سارا',
    leaderName: 'علی',
    gapMinutes: 95,
    leaderGapMinutes: 210,
  },
  peers_studying_now: {
    peerName: 'علی',
    peerCount: 2,
  },
  inactivity_afk: {
    silentHours: 23,
    afkCount: 2,
  },
};

function getSafeStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function buildFocusPath(
  lessonId?: string | null,
  subjectId?: string | null,
  eventId?: string | null
): string {
  const params = new URLSearchParams();
  if (lessonId) params.set('lesson', lessonId);
  if (subjectId) params.set('subject', subjectId);
  if (eventId) params.set('event', eventId);
  const query = params.toString();
  return query ? `/?${query}` : '/';
}

export function getRoastCooldownDuration(kind: RoastTriggerKind): number {
  return kind === 'calendar_event_due'
    ? CALENDAR_DUE_COOLDOWN_MS
    : DEFAULT_ROAST_COOLDOWN_MS;
}

export function loadRoastCooldowns(
  nowMs: number = Date.now(),
  storage?: Storage,
  userId?: string
): Record<string, number> {
  const store = getSafeStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(getRoastCooldownsKey(userId));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        nowMs - value < ROAST_PRUNE_AFTER_MS
      ) {
        clean[key] = value;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveRoastCooldowns(
  cooldowns: Record<string, number>,
  nowMs: number = Date.now(),
  storage?: Storage,
  userId?: string
): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  try {
    const pruned: Record<string, number> = {};
    for (const [key, value] of Object.entries(cooldowns)) {
      if (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        nowMs - value < ROAST_PRUNE_AFTER_MS
      ) {
        pruned[key] = value;
      }
    }
    store.setItem(getRoastCooldownsKey(userId), JSON.stringify(pruned));
  } catch {
    // Ignore storage quota/privacy mode failures; in-memory state still tracks cooldowns.
  }
}

export function recordRoastCooldown(
  cooldowns: Record<string, number>,
  key: string,
  nowMs: number,
  storage?: Storage,
  userId?: string
): Record<string, number> {
  const next = { ...cooldowns, [key]: nowMs };
  saveRoastCooldowns(next, nowMs, storage, userId);
  return next;
}

function isCoolingDown(
  key: string,
  cooldownMs: number,
  cooldowns: Record<string, number>,
  nowMs: number
): boolean {
  const lastShown = cooldowns[key];
  if (typeof lastShown !== 'number' || !Number.isFinite(lastShown)) {
    return false;
  }
  return nowMs - lastShown < cooldownMs;
}

export function resolveTriggerCopy(
  kind: RoastTriggerKind,
  hostilityMode: HostilityMode,
  vars: RoastCopyVars,
  variantSeed: number,
  triggerPref?: TriggerPreference
): { stamp: string; message: string } {
  const { stamp, messages: defaultMessages } = getRoastDefaultPool(
    kind,
    hostilityMode,
    vars
  );
  const mode = triggerPref?.messageMode ?? 'default';
  const rawCustom = triggerPref?.customMessages ?? [];

  let pool = defaultMessages;
  if (mode !== 'default' && rawCustom.length > 0) {
    const templateVars = buildRoastTemplateVars(vars);
    const renderedCustom = rawCustom
      .map((tpl) =>
        interpolateNotificationTemplate(
          stripBidiControls(tpl),
          templateVars
        ).trim()
      )
      .filter((msg) => msg.length > 0);

    if (renderedCustom.length > 0) {
      pool =
        mode === 'replace'
          ? renderedCustom
          : [...defaultMessages, ...renderedCustom];
    }
  }

  const safeIdx = Math.abs(Math.floor(variantSeed)) % pool.length;
  return {
    stamp,
    message: pool[safeIdx],
  };
}

function makeCandidate(
  kind: RoastTriggerKind,
  key: string,
  vars: RoastCopyVars,
  ctaLabel: string,
  ctaPath: string,
  hostilityMode: HostilityMode,
  variantSeed: number,
  triggerPref: TriggerPreference
): RoastCandidate {
  const resolved = resolveTriggerCopy(
    kind,
    hostilityMode,
    vars,
    variantSeed,
    triggerPref
  );
  return {
    key,
    kind,
    priority: ROAST_PRIORITY[kind],
    cooldownMs: triggerPref.cooldownMinutes * MINUTE_MS,
    stamp: resolved.stamp,
    title: `${t.roasts.notifTitlePrefix} · ${resolved.stamp}`,
    message: resolved.message,
    ctaLabel,
    ctaPath,
    vars,
  };
}

function buildLessonTemplateVars(
  lesson: LessonRow | null,
  subjectsByLesson: Record<string, SubjectRow[]>,
  progressBySubject: Record<string, SubjectProgressRow>,
  userDisplayName: string | undefined,
  nowMs: number
): Record<string, string> {
  let daysText = '—';
  let pagesText = '—';
  if (lesson) {
    const subjects = subjectsByLesson[lesson.id] ?? [];
    let totalPages = 0;
    let donePages = 0;
    for (const s of subjects) {
      totalPages += Math.max(0, s.total_pages);
      const p = progressBySubject[s.id];
      donePages += p?.is_done
        ? Math.max(0, s.total_pages)
        : Math.max(0, Math.min(s.total_pages, p?.current_page ?? 0));
    }
    const pace = computeAutoPace(totalPages, donePages, lesson.exam_at, new Date(nowMs));
    if (subjects.length > 0) {
      pagesText = formatLocaleNumber(pace.pagesLeft, 'fa');
    }
    if (pace.status === 'today') {
      daysText = 'همین امروز';
    } else if (pace.status === 'on_track') {
      daysText = formatLocaleNumber(pace.daysLeft, 'fa');
    } else if (pace.status === 'passed') {
      daysText = t.lessons.examPassed;
    }
  }

  return {
    lesson: isolateBidiIfLatin(
      lesson ? lesson.title || lesson.code : t.app.general
    ),
    days: daysText,
    pages: pagesText,
    name: isolateBidiIfLatin(userDisplayName || 'دوست'),
  };
}

function buildCustomRuleCandidateFromRule(
  rule: CustomReminderRule,
  dayKey: string,
  lessons: LessonRow[],
  subjectsByLesson: Record<string, SubjectRow[]>,
  progressBySubject: Record<string, SubjectProgressRow>,
  userDisplayName: string | undefined,
  nowMs: number
): RoastCandidate {
  const linkedLesson = rule.lessonId
    ? lessons.find((l) => l.id === rule.lessonId) ?? null
    : null;
  const vars = buildLessonTemplateVars(
    linkedLesson,
    subjectsByLesson,
    progressBySubject,
    userDisplayName,
    nowMs
  );
  const cleanRuleTitle = stripBidiControls(rule.title);
  const message = interpolateNotificationTemplate(
    stripBidiControls(rule.message),
    vars
  ).trim();

  return {
    key: `custom_rule:${rule.id}:${dayKey}`,
    kind: 'custom_rule',
    priority: ROAST_PRIORITY.custom_rule,
    cooldownMs: CUSTOM_RULE_DEDUPE_MS,
    stamp: t.roasts.stampCustomRule,
    title: `${t.roasts.notifTitlePrefix} · ${cleanRuleTitle}`,
    message: message || cleanRuleTitle,
    ctaLabel: t.roasts.ctaStartNow,
    ctaPath: buildFocusPath(linkedLesson?.id ?? null),
    vars: {},
  };
}

function buildCalendarDueCandidate(
  input: RoastEvaluationInput,
  prefs: NotificationPrefs,
  variantSeed: number
): RoastCandidate | null {
  const triggerPref = prefs.triggers.calendar_event_due;
  if (!triggerPref.enabled) return null;
  const leadMinutes = triggerPref.threshold ?? 15;
  const cooldownMs = triggerPref.cooldownMinutes * MINUTE_MS;

  const eligible = input.calendarEvents
    .map((ev) => {
      const startMs = Date.parse(ev.starts_at);
      const endMs = Date.parse(ev.ends_at);
      if (
        !ev.is_joined ||
        !Number.isFinite(startMs) ||
        !Number.isFinite(endMs) ||
        endMs <= startMs ||
        input.nowMs >= endMs ||
        input.nowMs < startMs - leadMinutes * MINUTE_MS
      ) {
        return null;
      }
      const isLive = input.nowMs >= startMs;
      return { ev, startMs, isLive };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => {
      if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
      return a.startMs - b.startMs;
    });

  for (const item of eligible) {
    const key = `calendar_event_due:${item.ev.id}`;
    if (isCoolingDown(key, cooldownMs, input.cooldowns, input.nowMs)) {
      continue;
    }
    const minutesUntil = Math.max(
      0,
      Math.ceil((item.startMs - input.nowMs) / MINUTE_MS)
    );
    const canStartNow = canStartFocusForEvent(
      item.ev,
      input.nowMs,
      item.ev.is_joined
    ).allowed;

    return makeCandidate(
      'calendar_event_due',
      key,
      {
        eventTitle: item.ev.title,
        isLive: item.isLive,
        minutesUntil,
      },
      canStartNow ? t.roasts.ctaOpenTask : t.roasts.ctaOpenCalendar,
      canStartNow
        ? buildFocusPath(item.ev.lesson_id, item.ev.subject_id, item.ev.id)
        : '/calendar',
      input.hostilityMode,
      variantSeed,
      triggerPref
    );
  }
  return null;
}

function buildCustomRuleCandidate(
  input: RoastEvaluationInput,
  prefs: NotificationPrefs
): RoastCandidate | null {
  const nowDate = new Date(input.nowMs);
  for (const rule of prefs.customRules) {
    const { matches, dayKey } = matchesCustomRuleWindow(rule, nowDate);
    if (!matches) continue;
    const key = `custom_rule:${rule.id}:${dayKey}`;
    if (
      isCoolingDown(key, CUSTOM_RULE_DEDUPE_MS, input.cooldowns, input.nowMs)
    ) {
      continue;
    }
    return buildCustomRuleCandidateFromRule(
      rule,
      dayKey,
      input.lessons,
      input.subjectsByLesson,
      input.progressBySubject,
      input.userDisplayName,
      input.nowMs
    );
  }
  return null;
}

function findNearestUpcomingLesson(
  lessons: LessonRow[],
  nowMs: number
): LessonRow | null {
  let nearest: { lesson: LessonRow; examMs: number } | null = null;
  for (const lesson of lessons) {
    if (!lesson.exam_at) continue;
    const examMs = Date.parse(lesson.exam_at);
    if (!Number.isFinite(examMs) || examMs <= nowMs) continue;
    if (!nearest || examMs < nearest.examMs) {
      nearest = { lesson, examMs };
    }
  }
  return nearest?.lesson ?? null;
}

function buildExamBehindCandidate(
  input: RoastEvaluationInput,
  prefs: NotificationPrefs,
  variantSeed: number
): RoastCandidate | null {
  const triggerPref = prefs.triggers.exam_behind_pace;
  if (!triggerPref.enabled) return null;
  const horizonDays = triggerPref.threshold ?? EXAM_HORIZON_DAYS;
  const cooldownMs = triggerPref.cooldownMinutes * MINUTE_MS;

  const nowDate = new Date(input.nowMs);
  const candidates: Array<{
    lesson: LessonRow;
    daysLeft: number;
    pagesLeft: number;
    pagesPerDay: number;
    isZeroProgress: boolean;
  }> = [];

  for (const lesson of input.lessons) {
    if (!lesson.exam_at) continue;
    const examMs = Date.parse(lesson.exam_at);
    if (!Number.isFinite(examMs) || examMs <= input.nowMs) continue;

    const subjects = input.subjectsByLesson[lesson.id] ?? [];
    if (subjects.length === 0) continue;

    let totalPages = 0;
    let donePages = 0;
    for (const subject of subjects) {
      totalPages += Math.max(0, subject.total_pages);
      const progress = input.progressBySubject[subject.id];
      if (progress?.is_done) {
        donePages += Math.max(0, subject.total_pages);
      } else {
        donePages += Math.max(
          0,
          Math.min(subject.total_pages, progress?.current_page ?? 0)
        );
      }
    }

    const pace = computeAutoPace(totalPages, donePages, lesson.exam_at, nowDate);
    if (pace.status !== 'today' && pace.status !== 'on_track') continue;
    if (pace.pagesLeft <= 0 || pace.daysLeft > horizonDays) continue;

    candidates.push({
      lesson,
      daysLeft: pace.status === 'today' ? 0 : pace.daysLeft,
      pagesLeft: pace.pagesLeft,
      pagesPerDay: Math.max(1, pace.pagesPerDay),
      isZeroProgress: donePages === 0,
    });
  }

  candidates.sort((a, b) => {
    if (a.daysLeft !== b.daysLeft) return a.daysLeft - b.daysLeft;
    if (a.isZeroProgress !== b.isZeroProgress) return a.isZeroProgress ? -1 : 1;
    return b.pagesPerDay - a.pagesPerDay;
  });

  for (const item of candidates) {
    const key = `exam_behind_pace:${item.lesson.id}`;
    if (isCoolingDown(key, cooldownMs, input.cooldowns, input.nowMs)) {
      continue;
    }
    return makeCandidate(
      'exam_behind_pace',
      key,
      {
        lessonLabel: item.lesson.title || item.lesson.code,
        daysLeft: item.daysLeft,
        pagesLeft: item.pagesLeft,
        pagesPerDay: item.pagesPerDay,
        isZeroProgress: item.isZeroProgress,
      },
      t.roasts.ctaStartNow,
      buildFocusPath(item.lesson.id),
      input.hostilityMode,
      variantSeed,
      triggerPref
    );
  }
  return null;
}

function buildRankShameCandidate(
  input: RoastEvaluationInput,
  prefs: NotificationPrefs,
  variantSeed: number
): RoastCandidate | null {
  const triggerPref = prefs.triggers.rank_shame;
  if (!triggerPref.enabled) return null;
  const cooldownMs = triggerPref.cooldownMinutes * MINUTE_MS;

  const rows = input.weeklyLeaderboard;
  if (rows.length < 2) return null;

  const myIndex = rows.findIndex((row) => row.user_id === input.userId);
  if (myIndex !== rows.length - 1) return null;

  const me = rows[myIndex];
  const above = rows[myIndex - 1];
  const leader = rows[0];
  if (!leader || leader.total_minutes <= 0) return null;

  const key = `rank_shame:${input.userId}`;
  if (isCoolingDown(key, cooldownMs, input.cooldowns, input.nowMs)) {
    return null;
  }

  return makeCandidate(
    'rank_shame',
    key,
    {
      rank: myIndex + 1,
      totalUsers: rows.length,
      aboveName: above?.display_name || above?.username,
      leaderName: leader.display_name || leader.username,
      gapMinutes: Math.max(0, (above?.total_minutes ?? 0) - me.total_minutes),
      leaderGapMinutes: Math.max(0, leader.total_minutes - me.total_minutes),
    },
    t.roasts.ctaOpenBoard,
    '/leaderboard',
    input.hostilityMode,
    variantSeed,
    triggerPref
  );
}

function buildPeersLiveCandidate(
  input: RoastEvaluationInput,
  prefs: NotificationPrefs,
  variantSeed: number
): RoastCandidate | null {
  const triggerPref = prefs.triggers.peers_studying_now;
  if (!triggerPref.enabled) return null;
  const cooldownMs = triggerPref.cooldownMinutes * MINUTE_MS;

  const others = input.activeSessions.filter((s) => s.user_id !== input.userId);
  if (others.length === 0) return null;

  const key = `peers_studying_now:${input.userId}`;
  if (isCoolingDown(key, cooldownMs, input.cooldowns, input.nowMs)) {
    return null;
  }

  const firstPeer = input.profilesById[others[0].user_id];
  const nearestLesson = findNearestUpcomingLesson(input.lessons, input.nowMs);
  return makeCandidate(
    'peers_studying_now',
    key,
    {
      peerName: firstPeer?.display_name || firstPeer?.username,
      peerCount: others.length,
    },
    t.roasts.ctaStartNow,
    buildFocusPath(nearestLesson?.id ?? null),
    input.hostilityMode,
    variantSeed,
    triggerPref
  );
}

function buildInactivityCandidate(
  input: RoastEvaluationInput,
  prefs: NotificationPrefs,
  variantSeed: number
): RoastCandidate | null {
  const triggerPref = prefs.triggers.inactivity_afk;
  if (!triggerPref.enabled) return null;
  const thresholdMs = (triggerPref.threshold ?? 18) * HOUR_MS;
  const cooldownMs = triggerPref.cooldownMinutes * MINUTE_MS;

  if (!input.lastMySessionAt) return null;
  const nearestLesson = findNearestUpcomingLesson(input.lessons, input.nowMs);
  if (!nearestLesson) return null;

  const lastMs = Date.parse(input.lastMySessionAt);
  if (!Number.isFinite(lastMs)) return null;

  const elapsedMs = input.nowMs - lastMs;
  if (elapsedMs < thresholdMs) return null;

  const key = `inactivity_afk:${input.userId}`;
  if (isCoolingDown(key, cooldownMs, input.cooldowns, input.nowMs)) {
    return null;
  }

  return makeCandidate(
    'inactivity_afk',
    key,
    {
      silentHours: Math.floor(elapsedMs / HOUR_MS),
      afkCount: Math.max(0, input.afkCount),
    },
    t.roasts.ctaStartNow,
    buildFocusPath(nearestLesson.id),
    input.hostilityMode,
    variantSeed,
    triggerPref
  );
}

/**
 * Evaluates built-in triggers and custom scheduled rules in priority order
 * (`calendar > custom_rule > exam > rank > peers > inactivity`), honoring
 * user preferences, quiet hours, active-session suppression, and cooldowns.
 */
export function evaluateRoastCandidate(
  input: RoastEvaluationInput
): RoastCandidate | null {
  if (!input.userId || input.alertsMuted) {
    return null;
  }

  const prefs = input.prefs ?? createDefaultNotificationPrefs();
  if (prefs.suppressWhileStudying && input.myActiveSession) {
    return null;
  }
  if (isWithinQuietHours(new Date(input.nowMs), prefs.quietHours)) {
    return null;
  }

  const variantSeed =
    input.variantSeed ?? Math.floor(input.nowMs / (30 * MINUTE_MS));

  return (
    buildCalendarDueCandidate(input, prefs, variantSeed) ||
    buildCustomRuleCandidate(input, prefs) ||
    buildExamBehindCandidate(input, prefs, variantSeed) ||
    buildRankShameCandidate(input, prefs, variantSeed) ||
    buildPeersLiveCandidate(input, prefs, variantSeed) ||
    buildInactivityCandidate(input, prefs, variantSeed)
  );
}

export function buildTriggerPreviewCandidate(
  kind: RoastTriggerKind,
  hostilityMode: HostilityMode,
  triggerPref?: TriggerPreference,
  variantSeed = 0
): RoastCandidate {
  const pref = triggerPref ?? createDefaultTriggerPreference(kind);
  const ctaMap: Record<RoastTriggerKind, { label: string; path: string }> = {
    calendar_event_due: { label: t.roasts.ctaOpenTask, path: '/calendar' },
    exam_behind_pace: { label: t.roasts.ctaStartNow, path: '/' },
    rank_shame: { label: t.roasts.ctaOpenBoard, path: '/leaderboard' },
    peers_studying_now: { label: t.roasts.ctaStartNow, path: '/' },
    inactivity_afk: { label: t.roasts.ctaStartNow, path: '/' },
  };
  const cta = ctaMap[kind];
  return makeCandidate(
    kind,
    `preview:${kind}`,
    SAMPLE_ROAST_VARS[kind],
    cta.label,
    cta.path,
    hostilityMode,
    variantSeed,
    pref
  );
}

export function buildCustomRulePreviewCandidate(
  rule: CustomReminderRule,
  lessons: LessonRow[],
  subjectsByLesson: Record<string, SubjectRow[]>,
  progressBySubject: Record<string, SubjectProgressRow>,
  userDisplayName: string | undefined,
  nowMs: number = Date.now()
): RoastCandidate {
  return buildCustomRuleCandidateFromRule(
    rule,
    'preview',
    lessons,
    subjectsByLesson,
    progressBySubject,
    userDisplayName,
    nowMs
  );
}

/* -------------------------------------------------------------------------- */
/*                     Browser Notification API Helpers                       */
/* -------------------------------------------------------------------------- */

export function getBrowserNotificationPermission(): BrowserNotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export function isBrowserNotificationEnabled(
  storage?: Storage,
  userId?: string
): boolean {
  const store = getSafeStorage(storage);
  if (!store) return false;
  try {
    return store.getItem(getBrowserNotifEnabledKey(userId)) === 'true';
  } catch {
    return false;
  }
}

export function setBrowserNotificationEnabled(
  enabled: boolean,
  storage?: Storage,
  userId?: string
): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  try {
    store.setItem(getBrowserNotifEnabledKey(userId), enabled ? 'true' : 'false');
  } catch {
    // Ignore storage write errors.
  }
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (window.Notification.permission !== 'default') {
    return window.Notification.permission;
  }
  return window.Notification.requestPermission();
}

export function maybeSendBrowserNotification(
  candidate: RoastCandidate,
  options?: {
    onNavigate?: (path: string) => void;
    storage?: Storage;
    forceWhenFocused?: boolean;
    userId?: string;
  }
): BrowserNotificationResult {
  if (!isBrowserNotificationEnabled(options?.storage, options?.userId)) {
    return { sent: false, error: null };
  }
  const permission = getBrowserNotificationPermission();
  if (permission !== 'granted') {
    return { sent: false, error: null };
  }
  const isBackgrounded =
    typeof document !== 'undefined' &&
    (document.hidden || !document.hasFocus());
  if (!isBackgrounded && !options?.forceWhenFocused) {
    return { sent: false, error: null };
  }

  try {
    const notification = new window.Notification(
      stripBidiControls(candidate.title),
      {
        body: stripBidiControls(candidate.message),
        tag: candidate.key,
        dir: 'rtl',
        lang: 'fa',
      }
    );
    notification.onclick = () => {
      try {
        window.focus();
      } catch {
        // Browsers may block focus outside user gesture.
      }
      options?.onNavigate?.(candidate.ctaPath);
      notification.close();
    };
    return { sent: true, error: null };
  } catch (err) {
    return {
      sent: false,
      error:
        err instanceof Error && err.message
          ? err.message
          : t.feed.browserNotifError,
    };
  }
}
