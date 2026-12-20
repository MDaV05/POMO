import { useState } from 'react';
import { ChevronDown, ChevronRight, Pencil, Play } from 'lucide-react';
import type {
  LessonRow,
  SubjectProgressRow,
  SubjectRow as SubjectModel,
} from '@/types/database';
import { useSettings } from '@/contexts/SettingsContext';
import { formatExamDate, formatLocaleNumber, getExamCountdown } from '@/lib/dates';
import { SubjectRow, type SubjectProgressPatch } from '@/components/lessons/SubjectRow';

export interface LessonCardProps {
  lesson: LessonRow;
  subjects: SubjectModel[];
  progressBySubject: Record<string, SubjectProgressRow>;
  canEdit: boolean;
  compact?: boolean;
  highlighted?: boolean;
  onEdit?: (lesson: LessonRow) => void;
  onUpdateProgress: (
    subjectId: string,
    patch: SubjectProgressPatch
  ) => Promise<{ error: string | null }>;
  onStartFocus?: (lessonId: string, subjectId?: string) => void;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const THREE_DAYS_MS = 3 * ONE_DAY_MS;

export function LessonCard({
  lesson,
  subjects,
  progressBySubject,
  canEdit,
  compact = false,
  highlighted = false,
  onEdit,
  onUpdateProgress,
  onStartFocus,
}: LessonCardProps) {
  const { t, now } = useSettings();
  const [expanded, setExpanded] = useState(!compact);

  const sortedSubjects = [...subjects].sort(
    (a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)
  );

  const { totalPages, donePages, doneCount } = sortedSubjects.reduce(
    (acc, subj) => {
      const prog = progressBySubject[subj.id];
      const done = Boolean(prog?.is_done);
      const pages = done
        ? subj.total_pages
        : Math.max(0, Math.min(subj.total_pages, prog?.current_page ?? 0));
      return {
        totalPages: acc.totalPages + subj.total_pages,
        donePages: acc.donePages + pages,
        doneCount: acc.doneCount + (done ? 1 : 0),
      };
    },
    { totalPages: 0, donePages: 0, doneCount: 0 }
  );

  const percent = totalPages > 0 ? Math.round((donePages / totalPages) * 100) : 0;
  const countdown = getExamCountdown(lesson.exam_at, now);
  const examDateLabel = lesson.exam_at
    ? formatExamDate(lesson.exam_at, 'fa', { withTime: false })
    : null;

  const isAllDone = sortedSubjects.length > 0 && doneCount === sortedSubjects.length;
  const isUrgent =
    countdown.hasExam &&
    !countdown.isPassed &&
    !isAllDone &&
    countdown.totalMs <= THREE_DAYS_MS;
  const isCritical =
    countdown.hasExam &&
    !countdown.isPassed &&
    !isAllDone &&
    countdown.totalMs <= ONE_DAY_MS;

  const ownershipLabel = lesson.is_default
    ? t.lessons.defaultBadge
    : lesson.is_shared
      ? t.lessons.sharedBadge
      : t.lessons.privateBadge;

  return (
    <article
      id={`lesson-${lesson.id}`}
      className={`glass-panel scroll-mt-20 overflow-hidden rounded-2xl transition-colors ${
        highlighted ? 'border-accent/60 ring-2 ring-accent/50' : ''
      }`}
    >
      <div className={compact ? 'p-3.5' : 'p-4 sm:p-5'}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {lesson.code && (
                <span
                  dir="ltr"
                  className="font-telemetry inline-flex items-center rounded-md border border-desk-line-strong bg-desk-bg/65 px-2 py-0.5 text-xs font-semibold uppercase text-desk-ink"
                >
                  {lesson.code}
                </span>
              )}
              <span className="inline-flex items-center rounded-full border border-desk-line bg-desk-elevated/60 px-2.5 py-0.5 text-xs text-desk-muted">
                {ownershipLabel}
              </span>
              {isAllDone && (
                <span className="inline-flex items-center rounded-full border border-accent/25 bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">
                  {t.lessons.doneBadge}
                </span>
              )}
              {!isAllDone && countdown.hasExam && (
                <>
                  {countdown.isPassed ? (
                    <span className="inline-flex items-center rounded-full border border-desk-line bg-desk-surface/70 px-2.5 py-0.5 text-xs text-desk-muted">
                      {t.stamps.passed}
                    </span>
                  ) : isUrgent ? (
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                        isCritical
                          ? 'border-accent/40 bg-accent text-accent-ink'
                          : 'border-accent/35 bg-accent-soft text-accent'
                      }`}
                    >
                      {t.stamps.urgent}
                    </span>
                  ) : null}
                  {!countdown.isPassed && (
                    <span
                      dir="rtl"
                      className="whitespace-nowrap text-xs tabular-nums text-desk-muted"
                    >
                      {countdown.label}
                    </span>
                  )}
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              className="flex w-full items-center gap-2 rounded-lg py-0.5 text-start transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              <h3
                dir="auto"
                className="truncate text-base font-semibold leading-snug text-desk-ink sm:text-lg"
              >
                {lesson.title}
              </h3>
            </button>

            {examDateLabel && (
              <p className="text-xs tabular-nums text-desk-muted">
                {examDateLabel}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {onStartFocus && (
              <button
                type="button"
                onClick={() => onStartFocus(lesson.id)}
                aria-label={`${t.timer.focus}: ${lesson.title}`}
                title={t.timer.focus}
                className="pressable inline-flex min-h-9 min-w-9 items-center justify-center rounded-xl border border-desk-line bg-desk-bg/65 text-desk-ink transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent"
              >
                <Play className="size-3.5" aria-hidden="true" />
              </button>
            )}

            {canEdit && onEdit && (
              <button
                type="button"
                onClick={() => onEdit(lesson)}
                aria-label={`${t.app.edit}: ${lesson.title}`}
                title={t.app.edit}
                className="pressable inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-desk-line bg-desk-bg/65 px-2.5 text-xs font-medium text-desk-ink transition-colors hover:border-desk-line-strong hover:bg-desk-elevated"
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                {!compact && <span className="hidden sm:inline">{t.app.edit}</span>}
              </button>
            )}

            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              aria-label={expanded ? t.app.close : lesson.title}
              className="pressable inline-flex min-h-9 min-w-9 items-center justify-center rounded-xl border border-desk-line bg-desk-bg/65 text-desk-muted transition-colors hover:border-desk-line-strong hover:bg-desk-elevated hover:text-desk-ink"
            >
              {expanded ? (
                <ChevronDown className="size-4" aria-hidden="true" />
              ) : (
                <ChevronRight className="size-4 rtl-flip" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Aggregate accent progress meter */}
        <div className="mt-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="tabular-nums text-desk-muted">
              {formatLocaleNumber(donePages, 'fa')} از {formatLocaleNumber(totalPages, 'fa')} صفحه · {formatLocaleNumber(doneCount, 'fa')} از {formatLocaleNumber(sortedSubjects.length, 'fa')} سرفصل
            </span>
            <span className="font-semibold tabular-nums text-desk-ink">
              {formatLocaleNumber(percent, 'fa')}٪
            </span>
          </div>
          <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-desk-line">
            <div
              className="absolute inset-y-0 start-0 rounded-full bg-accent transition-[width] duration-200"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-desk-line bg-desk-bg/35 p-2 sm:p-2.5">
          {sortedSubjects.length === 0 ? (
            <p className="rounded-xl border border-dashed border-desk-line px-4 py-5 text-center text-xs text-desk-muted">
              {t.lessons.emptySubjects}
            </p>
          ) : (
            <div className="space-y-1">
              {sortedSubjects.map((subject) => (
                <SubjectRow
                  key={subject.id}
                  subject={subject}
                  progress={progressBySubject[subject.id]}
                  examAt={lesson.exam_at}
                  compact={compact}
                  onUpdate={onUpdateProgress}
                  onStartFocus={onStartFocus}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
