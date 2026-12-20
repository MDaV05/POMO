import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import {
  formatClockInput,
  formatEventDayHeading,
  formatEventTimeRange,
  resolveEventWindowFromDayAndClocks,
} from '@/lib/calendar';
import { formatLocaleNumber, parseValidDate } from '@/lib/dates';
import { calendarEventFormSchema } from '@/lib/validation';
import type { CalendarEventView } from '@/types/database';
import { CalendarClockInput, CalendarMiniDatePicker } from './CalendarPickers';
import { formatCalendarError } from './calendarErrors';

export interface CalendarEventModalProps {
  open: boolean;
  event: CalendarEventView | null;
  onClose: () => void;
  onSaved?: (notice: string) => void;
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-xs text-accent">
      {message}
    </p>
  );
}

/**
 * Edit modal for existing calendar events. Uses the same click-day Jalali grid
 * + 24h clock-box workflow as the inline composer (zero `datetime-local`).
 */
export function CalendarEventModal({
  open,
  event,
  onClose,
  onSaved,
}: CalendarEventModalProps) {
  const { t, now } = useSettings();
  const { lessons, subjectsByLesson, updateCalendarEvent } = useStudyLive();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedDate, setSelectedDate] = useState<Date>(() => now);
  const [startClock, setStartClock] = useState('18:00');
  const [endClock, setEndClock] = useState('19:00');
  const [isPublic, setIsPublic] = useState(false);
  const [lessonId, setLessonId] = useState<string | null>(null);
  const [subjectId, setSubjectId] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && event) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, event]);

  useEffect(() => {
    if (!open || !event) return;
    setFormError(null);
    setFieldErrors({});
    setSaving(false);

    const parsedStart = parseValidDate(event.starts_at) ?? now;
    setTitle(event.title);
    setNotes(event.notes ?? '');
    setSelectedDate(
      new Date(
        parsedStart.getFullYear(),
        parsedStart.getMonth(),
        parsedStart.getDate(),
        12,
        0,
        0,
        0
      )
    );
    setStartClock(formatClockInput(event.starts_at));
    setEndClock(formatClockInput(event.ends_at));
    setIsPublic(event.is_public);
    setLessonId(event.lesson_id);
    setSubjectId(event.subject_id);
    // Re-seed only when opening or switching target event; realtime updates
    // must not overwrite an in-progress edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, event?.id]);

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
  const hiddenSelectedLesson = Boolean(
    lessonId && !lessonOptions.some((lesson) => lesson.id === lessonId)
  );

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
    if (!event) return;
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
        } else if (key === 'starts_at') {
          nextErrors.startClock = t.calendar.errStartClock;
        } else if (key === 'ends_at') {
          nextErrors.endClock = issue.message.includes('مدت برنامه')
            ? t.calendar.errDuration
            : t.calendar.errWindow;
        } else if (key === 'subject_id') {
          nextErrors.subject_id = t.calendar.errSubjectLesson;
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
        return;
      }
    }

    setSaving(true);
    try {
      const { error } = await updateCalendarEvent(event.id, { ...data });
      if (error) {
        setFormError(formatCalendarError(error, t.calendar.errSave, t));
        return;
      }
      onClose();
      onSaved?.(t.calendar.savedNotice);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setFormError(formatCalendarError(message, t.calendar.errSave, t));
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="calendar-event-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !saving) onClose();
      }}
      className="glass-panel m-auto max-h-[90dvh] w-[calc(100vw-1rem)] max-w-xl overflow-hidden rounded-2xl border border-desk-line-strong bg-desk-elevated p-0 text-desk-ink open:flex open:flex-col"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="flex items-center justify-between gap-3 border-b border-desk-line bg-desk-bg/45 px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2
              id="calendar-event-modal-title"
              className="font-display-tight text-base font-semibold text-desk-ink sm:text-lg"
            >
              {t.calendar.editEvent}
            </h2>
            <p dir="rtl" className="mt-0.5 text-xs text-desk-muted">
              {formatEventDayHeading(selectedDate)}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label={t.app.close}
            className="pressable inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-desk-line bg-desk-bg/60 text-desk-ink transition-colors hover:border-desk-line-strong hover:bg-desk-surface disabled:opacity-45"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-accent/45 bg-accent-soft px-3 py-2.5 text-xs text-desk-ink"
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
              htmlFor="calendar-event-title"
              className="block text-xs font-medium text-desk-muted"
            >
              {t.calendar.titleLabel}
            </label>
            <input
              id="calendar-event-title"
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
            <FieldError message={fieldErrors.title} />
          </div>

          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] sm:items-start">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-desk-muted">
                {t.calendar.pickDateHint}
              </p>
              <CalendarMiniDatePicker
                selectedDate={selectedDate}
                referenceDate={now}
                onSelectDate={(nextDate) => {
                  setSelectedDate(nextDate);
                  setFormError(null);
                }}
              />
            </div>

            <div className="space-y-3">
              <CalendarClockInput
                id="calendar-event-start"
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
                id="calendar-event-end"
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

              {windowPreview.ok ? (
                <div
                  dir="rtl"
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-desk-line bg-desk-bg/50 px-3 py-2 text-xs text-desk-muted tabular-nums"
                >
                  <span>
                    {formatEventTimeRange(
                      windowPreview.starts_at,
                      windowPreview.ends_at
                    )}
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
            </div>
          </div>

          <button
            type="button"
            role="checkbox"
            aria-checked={isPublic}
            onClick={handleTogglePublic}
            className="pressable flex min-h-10 w-full items-center justify-between gap-3 rounded-2xl border border-desk-line bg-desk-bg/55 px-3.5 py-3 text-start transition-colors hover:border-desk-line-strong hover:bg-desk-surface/80"
          >
            <div className="min-w-0">
              <span className="block text-sm font-medium text-desk-ink">
                {t.calendar.publicLabel}
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-desk-muted">
                {isPublic ? t.calendar.publicHint : t.calendar.privateHint}
              </span>
            </div>
            <span
              aria-hidden="true"
              className={`flex h-6 w-11 shrink-0 items-center rounded-full border p-0.5 transition-colors ${
                isPublic
                  ? 'justify-end border-accent bg-accent'
                  : 'justify-start border-desk-line-strong bg-desk-elevated'
              }`}
            >
              <span
                className={`size-4 rounded-full transition-colors ${
                  isPublic ? 'bg-accent-ink' : 'bg-desk-muted'
                }`}
              />
            </span>
          </button>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="calendar-event-notes"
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
              id="calendar-event-notes"
              dir="auto"
              rows={2}
              value={notes}
              maxLength={280}
              onChange={(e) => {
                setNotes(e.target.value);
                setFormError(null);
                clearFieldError('notes');
              }}
              className="min-h-16 w-full resize-y rounded-xl border border-desk-line bg-desk-bg/65 px-3 py-2 text-sm leading-relaxed text-desk-ink transition-colors placeholder:text-desk-muted/70 focus:border-accent focus:outline-none"
            />
            <FieldError message={fieldErrors.notes} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="calendar-event-lesson"
                className="block text-xs font-medium text-desk-muted"
              >
                {t.calendar.lessonLabel}
              </label>
              <select
                id="calendar-event-lesson"
                value={lessonId ?? ''}
                onChange={(e) => {
                  const nextLessonId = e.target.value || null;
                  setLessonId(nextLessonId);
                  setSubjectId(null);
                  setFormError(null);
                  clearFieldError('lesson_id');
                  clearFieldError('subject_id');
                }}
                className="min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
              >
                <option value="">{t.calendar.noLesson}</option>
                {hiddenSelectedLesson && lessonId && (
                  <option value={lessonId}>
                    {event?.lesson_title ?? t.calendar.errLessonAccess}
                  </option>
                )}
                {lessonOptions.map((lesson) => (
                  <option key={lesson.id} value={lesson.id}>
                    {lesson.code ? `${lesson.title} — ${lesson.code}` : lesson.title}
                  </option>
                ))}
              </select>
              {hiddenSelectedLesson && (
                <p className="text-xs text-accent">
                  {t.calendar.errPublicLesson}
                </p>
              )}
              <FieldError message={fieldErrors.lesson_id} />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="calendar-event-subject"
                className="block text-xs font-medium text-desk-muted"
              >
                {t.calendar.subjectLabel}
              </label>
              <select
                id="calendar-event-subject"
                value={subjectId ?? ''}
                disabled={!lessonId || subjectOptions.length === 0}
                onChange={(e) => {
                  setSubjectId(e.target.value || null);
                  setFormError(null);
                  clearFieldError('subject_id');
                }}
                className="min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none disabled:opacity-45"
              >
                <option value="">{t.calendar.noSubject}</option>
                {subjectOptions.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.title}
                  </option>
                ))}
              </select>
              <FieldError message={fieldErrors.subject_id} />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-desk-line bg-desk-bg/45 px-4 py-3.5 sm:px-5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="pressable min-h-10 rounded-xl border border-desk-line-strong bg-desk-bg/60 px-4 text-xs font-medium text-desk-ink transition-colors hover:bg-desk-surface disabled:opacity-45"
          >
            {t.app.cancel}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="pressable min-h-10 rounded-full bg-accent px-5 text-xs font-semibold text-accent-ink transition-all hover:brightness-105 disabled:opacity-50"
          >
            {saving ? t.calendar.saving : t.calendar.save}
          </button>
        </div>
      </form>
    </dialog>
  );
}
