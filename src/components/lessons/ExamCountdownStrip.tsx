import type { LessonRow } from '@/types/database';
import { useSettings } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import {
  formatExamDate,
  formatLocaleNumber,
  getExamCountdown,
  parseValidDate,
} from '@/lib/dates';

export interface ExamCountdownStripProps {
  lessons?: LessonRow[];
  compact?: boolean;
  onSelectLesson?: (lessonId: string) => void;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const THREE_DAYS_MS = 3 * ONE_DAY_MS;

export function ExamCountdownStrip({
  lessons,
  compact = false,
  onSelectLesson,
}: ExamCountdownStripProps) {
  const { t, now } = useSettings();
  const { lessons: liveLessons } = useStudyLive();
  const source = lessons ?? liveLessons;

  const entries = source
    .map((lesson) => {
      const date = parseValidDate(lesson.exam_at);
      if (!date) return null;
      return {
        lesson,
        timestamp: date.getTime(),
        countdown: getExamCountdown(date, now),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => {
      if (a.countdown.isPassed !== b.countdown.isPassed) {
        return a.countdown.isPassed ? 1 : -1;
      }
      if (!a.countdown.isPassed) {
        return a.timestamp - b.timestamp;
      }
      return b.timestamp - a.timestamp;
    });

  const visibleEntries = compact ? entries.slice(0, 4) : entries;
  if (visibleEntries.length === 0) {
    return null;
  }

  const nearestUpcomingId =
    visibleEntries.find((entry) => !entry.countdown.isPassed)?.lesson.id ?? null;

  return (
    <section aria-label={t.lessons.examCountdownTitle} className="space-y-2.5">
      {!compact && (
        <div className="flex items-center justify-between gap-3 border-b border-desk-line pb-2.5">
          <h2 className="text-sm font-semibold text-desk-ink">
            {t.lessons.examCountdownTitle}
          </h2>
          <span className="rounded-full border border-desk-line bg-desk-surface px-2 py-0.5 text-xs text-desk-muted tabular-nums">
            {formatLocaleNumber(visibleEntries.length, 'fa')}
          </span>
        </div>
      )}

      <div
        className={
          compact
            ? 'grid grid-cols-1 gap-2'
            : 'flex gap-3 overflow-x-auto snap-x snap-mandatory pb-1 md:grid md:grid-cols-2 lg:grid-cols-4 md:overflow-visible md:pb-0'
        }
      >
        {visibleEntries.map(({ lesson, countdown }) => {
          const isNearest = !countdown.isPassed && lesson.id === nearestUpcomingId;
          const isCritical = !countdown.isPassed && countdown.totalMs <= ONE_DAY_MS;
          const isUrgent = !countdown.isPassed && countdown.totalMs <= THREE_DAYS_MS;
          const dateLabel = formatExamDate(lesson.exam_at, 'fa', { withTime: true });
          const countdownLabel = countdown.isPassed
            ? t.lessons.examPassed
            : countdown.label;

          const cardTone = countdown.isPassed
            ? 'border-desk-line bg-desk-surface/65 text-desk-muted opacity-80'
            : isNearest
              ? 'border-accent/70 bg-desk-surface text-desk-ink ring-1 ring-accent/25'
              : 'border-desk-line bg-desk-surface text-desk-ink';

          const cellClasses = [
            compact
              ? 'group flex min-h-11 w-full flex-col gap-2 rounded-xl border p-3 text-start transition-colors'
              : 'group flex min-h-11 min-w-[224px] shrink-0 snap-start flex-col justify-between gap-3 rounded-xl border p-4 text-start transition-colors md:min-w-0',
            cardTone,
            onSelectLesson
              ? 'cursor-pointer pressable hover:border-desk-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
              : '',
          ]
            .filter(Boolean)
            .join(' ');

          const codeBadgeClasses = [
            'font-telemetry inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-xs font-semibold uppercase',
            isNearest
              ? 'border-accent/40 bg-accent-soft text-accent'
              : 'border-desk-line bg-desk-elevated/70 text-desk-muted',
          ].join(' ');

          const urgencyBadge = countdown.isPassed ? (
            <span className="inline-flex shrink-0 items-center rounded-full border border-desk-line bg-desk-elevated/70 px-2 py-0.5 text-xs font-medium text-desk-muted">
              {t.stamps.passed}
            </span>
          ) : isNearest && isUrgent ? (
            <span
              className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                isCritical
                  ? 'bg-accent text-accent-ink'
                  : 'border border-accent/35 bg-accent-soft text-accent'
              }`}
            >
              {t.stamps.urgent}
            </span>
          ) : null;

          const body = compact ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {lesson.code && (
                    <span dir="ltr" className={codeBadgeClasses}>
                      {lesson.code}
                    </span>
                  )}
                  {urgencyBadge}
                </div>

                {!countdown.isPassed && (
                  <div
                    dir="rtl"
                    className={`font-sans text-sm font-semibold leading-snug tabular-nums whitespace-nowrap ${
                      isNearest ? 'text-accent' : 'text-desk-ink'
                    }`}
                  >
                    {countdownLabel}
                  </div>
                )}
              </div>

              <p
                dir="auto"
                className="font-sans text-xs font-medium leading-relaxed break-words"
              >
                {lesson.title}
              </p>

              <div className="text-xs text-desk-muted tabular-nums">
                {dateLabel}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                {lesson.code && (
                  <span dir="ltr" className={codeBadgeClasses}>
                    {lesson.code}
                  </span>
                )}

                {urgencyBadge}
              </div>

              <div className="min-w-0 space-y-1.5">
                {countdown.isPassed ? (
                  <div className="text-xl font-semibold leading-tight text-desk-muted">
                    {countdownLabel}
                  </div>
                ) : (
                  <div
                    dir="rtl"
                    className={`font-sans text-2xl font-bold leading-tight tabular-nums whitespace-nowrap ${
                      isNearest ? 'text-accent' : 'text-desk-ink'
                    }`}
                  >
                    {countdownLabel}
                  </div>
                )}
                <p
                  dir="auto"
                  className="font-sans text-xs font-medium leading-relaxed break-words"
                >
                  {lesson.title}
                </p>
              </div>

              <div className="border-t border-desk-line pt-2.5 text-xs text-desk-muted tabular-nums">
                {dateLabel}
              </div>
            </>
          );

          if (onSelectLesson) {
            return (
              <button
                key={lesson.id}
                type="button"
                onClick={() => onSelectLesson(lesson.id)}
                className={cellClasses}
              >
                {body}
              </button>
            );
          }

          return (
            <article key={lesson.id} className={cellClasses}>
              {body}
            </article>
          );
        })}
      </div>
    </section>
  );
}
