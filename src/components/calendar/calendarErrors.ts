import type { TranslationDict } from '@/lib/i18n';

const CALENDAR_ERROR_MAP: ReadonlyArray<
  readonly [code: string, select: (t: TranslationDict) => string]
> = [
  ['LESSON_USED_BY_PUBLIC_EVENT', (t) => t.calendar.errLessonUsedByPublic],
  ['LESSON_IN_PUBLIC_EVENT', (t) => t.err.lessonInPublicEvent],
  ['EVENT_LOCKED_AFTER_START', (t) => t.err.eventLocked],
  ['EVENT_HAS_LOGGED_STUDY', (t) => t.err.eventHasLoggedStudy],
  ['FORBIDDEN_TIMEZONE_EDIT', (t) => t.err.forbiddenTimezone],
  ['EVENT_HAS_PARTICIPANTS', (t) => t.calendar.errEventHasParticipants],
  ['PUBLIC_EVENT_REQUIRES_SHARED_LESSON', (t) => t.calendar.errPublicLesson],
  ['NOT_EVENT_PARTICIPANT', (t) => t.calendar.errNotParticipant],
  ['EVENT_START_WINDOW_CLOSED', (t) => t.calendar.errWindowClosed],
  ['EVENT_NOT_ACCESSIBLE', (t) => t.calendar.errNotAccessible],
  ['EVENT_NOT_FOUND', (t) => t.calendar.eventNotFound],
  ['LESSON_NOT_ACCESSIBLE', (t) => t.calendar.errLessonAccess],
  ['SUBJECT_LESSON_MISMATCH', (t) => t.calendar.errSubjectMismatch],
  ['INVALID_EVENT_TITLE', (t) => t.calendar.errTitle],
  ['INVALID_EVENT_NOTES', (t) => t.calendar.errNotes],
  ['INVALID_EVENT_WINDOW', (t) => t.calendar.errWindow],
  ['INVALID_EVENT_DURATION', (t) => t.calendar.errDuration],
];

/** Returns true when an error message contains a known calendar RPC/trigger code. */
export function isCalendarErrorCode(error: string | null | undefined): boolean {
  const upper = error?.trim().toUpperCase() ?? '';
  if (!upper) return false;
  return CALENDAR_ERROR_MAP.some(([code]) => upper.includes(code));
}

/**
 * Maps Supabase/PLpgSQL calendar error codes to Persian copy, preserving the
 * raw error after the fallback sentence for unknown failures (never silent).
 */
export function formatCalendarError(
  error: string | null | undefined,
  fallback: string,
  t: TranslationDict
): string {
  const raw = error?.trim() ?? '';
  const upper = raw.toUpperCase();
  if (!upper) return fallback;
  for (const [code, select] of CALENDAR_ERROR_MAP) {
    if (upper.includes(code)) return select(t);
  }
  return `${fallback} — ${raw}`;
}
