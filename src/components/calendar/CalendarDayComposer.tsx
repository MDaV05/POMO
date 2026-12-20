import { forwardRef, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Plus } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import {
  buildDefaultClocksForDay,
  formatEventTimeRange,
  resolveEventWindowFromDayAndClocks,
} from '@/lib/calendar';
import { formatLocaleNumber } from '@/lib/dates';
import { calendarEventFormSchema } from '@/lib/validation';
import { CalendarClockInput } from './CalendarPickers';
import { formatCalendarError } from './calendarErrors';

export interface CalendarDayComposerProps {
  selectedDate: Date;
  onCreated: (notice: string) => void;
}

/**
 * Inline quick-add composer anchored directly to whichever day block is
 * selected on the calendar grid. Clicking another day block retargets the
 * date without clearing typed title, clocks, or optional details.
 */
export const CalendarDayComposer = forwardRef<
  HTMLInputElement,
  CalendarDayComposerProps
>(function CalendarDayComposer({ selectedDate, onCreated }, ref) {
  const { t, now } = useSettings();
  const { lessons, subjectsByLesson, createCalendarEvent } = useStudyLive();

  const defaults = useMemo(
    () => buildDefaultClocksForDay(selectedDate, now),
    // Initialize clocks once on mount; changing day block must not clobber typed times.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [title, setTitle] = useState('');
  const [startClock, setStartClock] = useState(defaults.startClock);
  const [endClock, setEndClock] = useState(defaults.endClock);
  const [isPublic, setIsPublic] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [notes, setNotes] = useState('');
  const [lessonId, setLessonId] = useState<string | null>(null);
  const [subjectId, setSubjectId] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const sortedLessons = useMemo(
    () =>
      [...lessons].sort(
        (a, b) =>
          a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)
      ),
    [lessons]
  );

  const publicLessons = useMemo(
    () => sortedLessons.filter((lesson) => lesson.is_default || lesson.is_shared),
    [sortedLessons]
  );

  const lessonOptions = isPublic ? publicLessons : sortedLessons;

  const subjectOptions = useMemo(() => {
    if (!lessonId) return [];
    return [...(subjectsByLesson[lessonId] ?? [])].sort(
      (a, b) =>
        a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)
    );
  }, [lessonId, subjectsByLesson]);

  const windowPreview = useMemo(
    () => resolveEventWindowFromDayAndClocks(selectedDate, startClock, endClock),
    [selectedDate, startClock, endClock]
  );

  const clearFieldError = (key: string) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleTogglePublic = () => {
    const nextPublic = !isPublic;
    setIsPublic(nextPublic);
    setFormError(null);
    if (nextPublic) {
      const currentLesson = sortedLessons.find((l) => l.id === lessonId);
      if (
        currentLesson &&
        !currentLesson.is_default &&
        !currentLesson.is_shared
      ) {
        setLessonId(null);
        setSubjectId(null);
      }
      clearFieldError('lesson_id');
      clearFieldError('subject_id');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const windowResult = resolveEventWindowFromDayAndClocks(
      selectedDate,
      startClock,
      endClock
    );
    if (!windowResult.ok) {
      if (windowResult.error === 'invalid_start_clock') {
        setFieldErrors({ startClock: t.calendar.errStartClock });
      } else if (windowResult.error === 'invalid_end_clock') {
        setFieldErrors({ endClock: t.calendar.errEndClock });
      } else if (windowResult.error === 'same_time') {
        setFieldErrors({ endClock: t.calendar.errSameClock });
      } else if (windowResult.error === 'duration') {
        setFieldErrors({ endClock: t.calendar.errDuration });
      } else {
        setFormError(t.calendar.errWindow);
      }
      return;
    }

    const parsed = calendarEventFormSchema.safeParse({
      title,
      notes,
      starts_at: windowResult.starts_at,
      ends_at: windowResult.ends_at,
      is_public: isPublic,
      lesson_id: lessonId,
      subject_id: subjectId,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key === 'title') {
          nextErrors.title = t.calendar.errTitle;
        } else if (key === 'notes') {
          nextErrors.notes = t.calendar.errNotes;
          setShowDetails(true);
        } else if (key === 'starts_at') {
          nextErrors.startClock = t.calendar.errStartClock;
        } else if (key === 'ends_at') {
          nextErrors.endClock = issue.message.includes('مدت برنامه')
            ? t.calendar.errDuration
            : t.calendar.errWindow;
        } else if (key === 'subject_id') {
          nextErrors.subject_id = t.calendar.errSubjectLesson;
          setShowDetails(true);
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    const data = parsed.data;
    if (data.is_public && data.lesson_id) {
      const selectedLesson = sortedLessons.find((l) => l.id === data.lesson_id);
      if (
        !selectedLesson ||
        (!selectedLesson.is_default && !selectedLesson.is_shared)
      ) {
        setFieldErrors({ lesson_id: t.calendar.errPublicLesson });
        setShowDetails(true);
        return;
      }
    }

    setSaving(true);
    try {
      const { error } = await createCalendarEvent({ ...data });
      if (error) {
        setFormError(formatCalendarError(error, t.calendar.errSave, t));
        return;
      }
      setStartClock(windowResult.startClock);
      setEndClock(windowResult.endClock);
      setTitle('');
      setNotes('');
      setFieldErrors({});
      setFormError(null);
      if (!lessonId && !subjectId) {
        setShowDetails(false);
      }
      onCreated(t.calendar.savedNotice);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setFormError(formatCalendarError(message, t.calendar.errSave, t));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="space-y-3 border-b border-desk-line bg-desk-surface/60 p-4"
      aria-label={t.calendar.addOnSelectedDay}
    >
      <div className="space-y-0.5">
        <h3 className="text-sm font-semibold text-desk-ink">
          {t.calendar.addOnSelectedDay}
        </h3>
        <p className="text-xs text-desk-muted">{t.calendar.pickDateHint}</p>
      </div>

      {formError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-accent/45 bg-accent-soft px-3 py-2 text-xs text-desk-ink"
        >
          <AlertTriangle
            className="mt-0.5 size-3.5 shrink-0 text-accent"
            aria-hidden="true"
          />
          <span dir="rtl" className="min-w-0 break-words">
            {formError}
          </span>
        </div>
      )}

      <div className="space-y-1.5">
        <label
          htmlFor="calendar-compose-title"
          className="block text-xs font-medium text-desk-muted"
        >
          {t.calendar.titleLabel}
        </label>
        <input
          ref={ref}
          id="calendar-compose-title"
          type="text"
          dir="auto"
          value={title}
          maxLength={80}
          onChange={(e) => {
            setTitle(e.target.value);
            setFormError(null);
            clearFieldError('title');
          }}
          className="min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-sm text-desk-ink transition-colors placeholder:text-desk-muted/70 focus:border-accent focus:outline-none"
        />
        {fieldErrors.title && (
          <p role="alert" className="text-xs text-accent">
            {fieldErrors.title}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <CalendarClockInput
          id="calendar-compose-start"
          label={t.calendar.startClock}
          value={startClock}
          error={fieldErrors.startClock}
          disabled={saving}
          onChange={(next) => {
            setStartClock(next);
            setFormError(null);
            clearFieldError('startClock');
            clearFieldError('endClock');
          }}
        />
        <CalendarClockInput
          id="calendar-compose-end"
          label={t.calendar.endClock}
          value={endClock}
          error={fieldErrors.endClock}
          disabled={saving}
          onChange={(next) => {
            setEndClock(next);
            setFormError(null);
            clearFieldError('endClock');
          }}
        />
      </div>

      {windowPreview.ok ? (
        <div
          dir="rtl"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-desk-line bg-desk-bg/50 px-3 py-2 text-xs text-desk-muted tabular-nums"
        >
          <span>
            {formatEventTimeRange(windowPreview.starts_at, windowPreview.ends_at)}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {formatLocaleNumber(windowPreview.durationMinutes, 'fa')} دقیقه
          </span>
          {windowPreview.overnight && (
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">
              {t.calendar.overnightTag}
            </span>
          )}
        </div>
      ) : (
        <p className="text-xs leading-relaxed text-desk-muted">
          {t.calendar.clockHint}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          role="checkbox"
          aria-checked={isPublic}
          onClick={handleTogglePublic}
          className="pressable inline-flex min-h-10 items-center gap-2.5 rounded-full border border-desk-line bg-desk-bg/55 px-3 text-xs font-medium text-desk-ink transition-colors hover:border-desk-line-strong hover:bg-desk-elevated"
        >
          <span
            aria-hidden="true"
            className={`flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 transition-colors ${
              isPublic
                ? 'justify-end border-accent bg-accent'
                : 'justify-start border-desk-line-strong bg-desk-elevated'
            }`}
          >
            <span
              className={`size-3.5 rounded-full transition-colors ${
                isPublic ? 'bg-accent-ink' : 'bg-desk-muted'
              }`}
            />
          </span>
          <span>{t.calendar.publicLabel}</span>
        </button>

        <button
          type="button"
          aria-expanded={showDetails}
          onClick={() => setShowDetails((prev) => !prev)}
          className="pressable inline-flex min-h-10 items-center gap-1 rounded-full border border-desk-line bg-desk-bg/55 px-3 text-xs text-desk-muted transition-colors hover:border-desk-line-strong hover:bg-desk-elevated hover:text-desk-ink"
        >
          <span>
            {showDetails ? t.calendar.hideOptions : t.calendar.moreOptions}
          </span>
          {showDetails ? (
            <ChevronUp className="size-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="size-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {showDetails && (
        <div className="space-y-3 border-t border-desk-line pt-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="calendar-compose-notes"
                className="block text-xs font-medium text-desk-muted"
              >
                {t.calendar.notesLabel}
              </label>
              <span className="font-sans text-xs tabular-nums text-desk-muted">
                {formatLocaleNumber(notes.length, 'fa')} /{' '}
                {formatLocaleNumber(280, 'fa')}
              </span>
            </div>
            <textarea
              id="calendar-compose-notes"
              dir="auto"
              rows={2}
              value={notes}
              maxLength={280}
              onChange={(e) => {
                setNotes(e.target.value);
                setFormError(null);
                clearFieldError('notes');
              }}
              className="min-h-16 w-full resize-y rounded-xl border border-desk-line bg-desk-bg/65 px-3 py-2 text-xs leading-relaxed text-desk-ink transition-colors placeholder:text-desk-muted/70 focus:border-accent focus:outline-none"
            />
            {fieldErrors.notes && (
              <p role="alert" className="text-xs text-accent">
                {fieldErrors.notes}
              </p>
            )}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="calendar-compose-lesson"
                className="block text-xs font-medium text-desk-muted"
              >
                {t.calendar.lessonLabel}
              </label>
              <select
                id="calendar-compose-lesson"
                value={lessonId ?? ''}
                onChange={(e) => {
                  setLessonId(e.target.value || null);
                  setSubjectId(null);
                  setFormError(null);
                  clearFieldError('lesson_id');
                  clearFieldError('subject_id');
                }}
                className="min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-2.5 text-xs text-desk-ink transition-colors focus:border-accent focus:outline-none"
              >
                <option value="">{t.calendar.noLesson}</option>
                {lessonOptions.map((lesson) => (
                  <option key={lesson.id} value={lesson.id}>
                    {lesson.code ? `${lesson.title} — ${lesson.code}` : lesson.title}
                  </option>
                ))}
              </select>
              {fieldErrors.lesson_id && (
                <p role="alert" className="text-xs text-accent">
                  {fieldErrors.lesson_id}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="calendar-compose-subject"
                className="block text-xs font-medium text-desk-muted"
              >
                {t.calendar.subjectLabel}
              </label>
              <select
                id="calendar-compose-subject"
                value={subjectId ?? ''}
                disabled={!lessonId || subjectOptions.length === 0}
                onChange={(e) => {
                  setSubjectId(e.target.value || null);
                  setFormError(null);
                  clearFieldError('subject_id');
                }}
                className="min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-2.5 text-xs text-desk-ink transition-colors focus:border-accent focus:outline-none disabled:opacity-45"
              >
                <option value="">{t.calendar.noSubject}</option>
                {subjectOptions.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.title}
                  </option>
                ))}
              </select>
              {fieldErrors.subject_id && (
                <p role="alert" className="text-xs text-accent">
                  {fieldErrors.subject_id}
                </p>
              )}
            </div>
          </div>

          <p className="text-xs text-desk-muted">
            {isPublic ? t.calendar.publicHint : t.calendar.privateHint}
          </p>
        </div>
      )}

      <button
        type="submit"
        disabled={saving}
        className="pressable inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-accent-ink transition-all hover:brightness-105 disabled:opacity-50"
      >
        <Plus className="size-4 shrink-0" aria-hidden="true" />
        <span>{saving ? t.calendar.creating : t.calendar.save}</span>
      </button>
    </form>
  );
});
