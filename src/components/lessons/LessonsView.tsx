import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Pencil, Play, Plus, RefreshCw } from 'lucide-react';
import type { LessonRow, SubjectRow as SubjectModel } from '@/types/database';
import { useAuth } from '@/contexts/AuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import { formatLocaleNumber, getExamCountdown } from '@/lib/dates';
import { ExamCountdownStrip } from '@/components/lessons/ExamCountdownStrip';
import { LessonCard } from '@/components/lessons/LessonCard';
import { LessonEditorModal } from '@/components/lessons/LessonEditorModal';
import { SubjectRow } from '@/components/lessons/SubjectRow';

export interface LessonsViewProps {
  compact?: boolean;
  onStartFocusForLesson?: (lessonId: string, subjectId?: string) => void;
}

const ALL_FILTER_KEY = '__all__';
const EMPTY_SUBJECTS: SubjectModel[] = [];

export function LessonsView({
  compact = false,
  onStartFocusForLesson,
}: LessonsViewProps) {
  const { t, now } = useSettings();
  const { user, profile } = useAuth();
  const {
    lessons,
    subjectsByLesson,
    progressBySubject,
    loading,
    error,
    refreshLessons,
    refreshAll,
    upsertSubjectProgress,
  } = useStudyLive();

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingLesson, setEditingLesson] = useState<LessonRow | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [selectedCompactId, setSelectedCompactId] = useState<string>(ALL_FILTER_KEY);
  const highlightTimerRef = useRef<number | null>(null);

  const editorSubjects = useMemo(
    () =>
      editingLesson
        ? subjectsByLesson[editingLesson.id] ?? EMPTY_SUBJECTS
        : EMPTY_SUBJECTS,
    [editingLesson, subjectsByLesson]
  );

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const canEditLesson = (lesson: LessonRow): boolean => {
    if (lesson.is_default) return Boolean(profile?.is_admin);
    return Boolean(user && lesson.created_by === user.id);
  };

  const sortedLessons = [...lessons].sort(
    (a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)
  );

  const defaultLessons = sortedLessons.filter((l) => l.is_default);
  const sharedLessons = sortedLessons.filter((l) => !l.is_default && l.is_shared);
  const privateLessons = sortedLessons.filter(
    (l) => !l.is_default && !l.is_shared && user && l.created_by === user.id
  );

  useEffect(() => {
    if (!compact) return;
    if (selectedCompactId === ALL_FILTER_KEY) return;
    if (!sortedLessons.some((l) => l.id === selectedCompactId)) {
      setSelectedCompactId(ALL_FILTER_KEY);
    }
  }, [compact, selectedCompactId, sortedLessons]);

  const handleOpenCreate = () => {
    setEditingLesson(null);
    setEditorOpen(true);
  };

  const handleOpenEdit = (lesson: LessonRow) => {
    setEditingLesson(lesson);
    setEditorOpen(true);
  };

  const handleSelectExamLesson = (lessonId: string) => {
    setHighlightedId(lessonId);
    const el = document.getElementById(`lesson-${lessonId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedId(null);
    }, 1800);
  };

  const renderSkeleton = (count: number) => (
    <div
      className={compact ? 'space-y-3' : 'grid gap-4 lg:grid-cols-2'}
      aria-busy="true"
      aria-label={t.app.loading}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="animate-pulse-soft space-y-3 rounded-2xl border border-desk-line bg-desk-surface/75 p-4"
        >
          <div className="h-5 w-20 rounded-md bg-desk-line" />
          <div className="h-5 w-2/3 rounded-md bg-desk-line" />
          <div className="h-2 w-full rounded-full bg-desk-line" />
        </div>
      ))}
    </div>
  );

  const renderErrorBanner = () =>
    error ? (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-400/30 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200"
      >
        <span className="min-w-0 break-words font-medium">{error}</span>
        <button
          type="button"
          onClick={() => void refreshAll()}
          className="pressable inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border border-rose-300/35 bg-rose-500/15 px-3 text-xs font-medium text-rose-100 transition-colors hover:bg-rose-500/25"
        >
          <RefreshCw className="size-3.5" aria-hidden="true" />
          <span>{t.app.retry}</span>
        </button>
      </div>
    ) : null;

  /* ------------------------------------------------------------------------ */
  /*                    Compact Rail Mode (DeskPage Drawer)                   */
  /* ------------------------------------------------------------------------ */
  if (compact) {
    const activeLesson =
      selectedCompactId === ALL_FILTER_KEY
        ? null
        : sortedLessons.find((l) => l.id === selectedCompactId) ?? null;

    const visibleLessons = activeLesson ? [activeLesson] : sortedLessons;

    return (
      <section className="flex flex-col gap-3 text-desk-ink">
        {/* Compact Header */}
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="text-sm font-semibold text-desk-ink">
            {t.lessons.dossierShort}
          </h2>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleOpenCreate}
              className="pressable inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full bg-accent px-3 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{t.lessons.addLesson}</span>
            </button>
            <Link
              to="/lessons"
              className="pressable inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-desk-line bg-desk-surface/70 px-3 text-xs font-medium text-desk-muted transition-colors hover:border-desk-line-strong hover:text-desk-ink"
            >
              <span>{t.lessons.viewAll}</span>
              <ChevronRight className="size-3.5 rtl-flip" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* Rounded Pill Filter Bar */}
        {sortedLessons.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCompactId(ALL_FILTER_KEY)}
              className={`pressable inline-flex min-h-8 shrink-0 items-center rounded-full border px-3 text-xs font-medium transition-colors ${
                selectedCompactId === ALL_FILTER_KEY
                  ? 'border-accent bg-accent text-accent-ink'
                  : 'border-desk-line bg-desk-surface/70 text-desk-muted hover:border-desk-line-strong hover:text-desk-ink'
              }`}
            >
              {t.lessons.viewAll}
            </button>
            {sortedLessons.map((lesson) => {
              const active = selectedCompactId === lesson.id;
              return (
                <button
                  key={lesson.id}
                  type="button"
                  onClick={() => setSelectedCompactId(lesson.id)}
                  dir={lesson.code ? 'ltr' : 'auto'}
                  className={`pressable inline-flex min-h-8 shrink-0 items-center rounded-full border px-3 text-xs font-semibold transition-colors ${
                    lesson.code
                      ? 'font-telemetry uppercase'
                      : 'max-w-[9rem] truncate font-sans'
                  } ${
                    active
                      ? 'border-accent bg-accent text-accent-ink'
                      : 'border-desk-line bg-desk-surface/70 text-desk-muted hover:border-desk-line-strong hover:text-desk-ink'
                  }`}
                >
                  {lesson.code || lesson.title}
                </button>
              );
            })}
          </div>
        )}

        {error && renderErrorBanner()}

        {loading && sortedLessons.length === 0 ? (
          renderSkeleton(3)
        ) : sortedLessons.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-desk-line bg-desk-surface/40 px-4 py-6 text-center text-xs text-desk-muted">
            {t.lessons.emptyLessons}
          </div>
        ) : (
          <div className="space-y-3">
            {visibleLessons.map((lesson) => {
              const subjects = [...(subjectsByLesson[lesson.id] ?? [])].sort(
                (a, b) =>
                  a.sort_order - b.sort_order ||
                  a.created_at.localeCompare(b.created_at)
              );
              const { totalPages, donePages } = subjects.reduce(
                (acc, subj) => {
                  const prog = progressBySubject[subj.id];
                  const done = Boolean(prog?.is_done);
                  const pages = done
                    ? subj.total_pages
                    : Math.max(
                        0,
                        Math.min(subj.total_pages, prog?.current_page ?? 0)
                      );
                  return {
                    totalPages: acc.totalPages + subj.total_pages,
                    donePages: acc.donePages + pages,
                  };
                },
                { totalPages: 0, donePages: 0 }
              );
              const pct =
                totalPages > 0 ? Math.round((donePages / totalPages) * 100) : 0;
              const countdown = getExamCountdown(lesson.exam_at, now);

              return (
                <div
                  key={lesson.id}
                  className="overflow-hidden rounded-2xl border border-desk-line bg-desk-surface/75"
                >
                  {/* Soft lesson sub-header */}
                  <div className="flex items-center justify-between gap-2 border-b border-desk-line/80 bg-desk-elevated/45 px-3 py-2.5">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex min-w-0 items-center gap-2">
                        {lesson.code && (
                          <span
                            dir="ltr"
                            className="font-telemetry shrink-0 rounded-md border border-desk-line-strong bg-desk-bg/65 px-1.5 py-0.5 text-xs font-semibold uppercase text-desk-ink"
                          >
                            {lesson.code}
                          </span>
                        )}
                        <span
                          dir="auto"
                          className="truncate text-xs font-semibold text-desk-ink"
                          title={lesson.title}
                        >
                          {lesson.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-desk-line">
                          <div
                            className="absolute inset-y-0 start-0 rounded-full bg-accent transition-[width] duration-200"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="shrink-0 text-xs tabular-nums text-desk-muted">
                          {formatLocaleNumber(pct, 'fa')}٪
                        </span>
                        {countdown.hasExam && !countdown.isPassed && (
                          <span
                            dir="rtl"
                            className="shrink-0 whitespace-nowrap text-xs tabular-nums text-desk-muted"
                          >
                            {countdown.label}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {onStartFocusForLesson && (
                        <button
                          type="button"
                          onClick={() => onStartFocusForLesson(lesson.id)}
                          aria-label={`${t.timer.focus}: ${lesson.title}`}
                          title={t.timer.focus}
                          className="pressable inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-desk-line bg-desk-bg/65 text-desk-muted transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent"
                        >
                          <Play className="size-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {canEditLesson(lesson) && (
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(lesson)}
                          aria-label={`${t.app.edit}: ${lesson.title}`}
                          title={t.app.edit}
                          className="pressable inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-desk-line bg-desk-bg/65 text-desk-muted transition-colors hover:border-desk-line-strong hover:bg-desk-elevated hover:text-desk-ink"
                        >
                          <Pencil className="size-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Soft rounded SubjectRows */}
                  {subjects.length === 0 ? (
                    <p className="px-3 py-3.5 text-center text-xs text-desk-muted">
                      {t.lessons.emptySubjects}
                    </p>
                  ) : (
                    <div className="space-y-1 p-1.5">
                      {subjects.map((subject) => (
                        <SubjectRow
                          key={subject.id}
                          subject={subject}
                          progress={progressBySubject[subject.id]}
                          examAt={lesson.exam_at}
                          compact
                          onUpdate={upsertSubjectProgress}
                          onStartFocus={onStartFocusForLesson}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <LessonEditorModal
          open={editorOpen}
          lesson={editingLesson}
          subjects={editorSubjects}
          onClose={() => setEditorOpen(false)}
          onSaved={refreshLessons}
        />
      </section>
    );
  }

  /* ------------------------------------------------------------------------ */
  /*                        Full `/lessons` Route View                        */
  /* ------------------------------------------------------------------------ */
  const renderGroup = (
    heading: string,
    groupLessons: LessonRow[],
    emptyText: string
  ) => (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3 border-b border-desk-line pb-2.5">
        <h2 className="text-sm font-semibold text-desk-ink">
          {heading}
        </h2>
        <span className="rounded-full border border-desk-line bg-desk-surface/70 px-2.5 py-0.5 text-xs tabular-nums text-desk-muted">
          {formatLocaleNumber(groupLessons.length, 'fa')}
        </span>
      </div>

      {groupLessons.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-desk-line bg-desk-surface/35 px-4 py-7 text-center text-xs text-desk-muted">
          {emptyText}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          {groupLessons.map((lesson) => (
            <LessonCard
              key={lesson.id}
              lesson={lesson}
              subjects={subjectsByLesson[lesson.id] ?? []}
              progressBySubject={progressBySubject}
              canEdit={canEditLesson(lesson)}
              highlighted={highlightedId === lesson.id}
              onEdit={handleOpenEdit}
              onUpdateProgress={upsertSubjectProgress}
              onStartFocus={onStartFocusForLesson}
            />
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 px-3 py-4 pb-20 sm:px-5 md:pb-10">
      <header className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-4">
        <h1 className="text-2xl font-bold text-desk-ink sm:text-3xl">
          {t.lessons.heading}
        </h1>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full bg-accent px-5 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Plus className="size-4" aria-hidden="true" />
          <span>{t.lessons.addLesson}</span>
        </button>
      </header>

      {renderErrorBanner()}

      <ExamCountdownStrip
        lessons={sortedLessons}
        onSelectLesson={handleSelectExamLesson}
      />

      {loading && sortedLessons.length === 0 ? (
        renderSkeleton(4)
      ) : (
        <div className="space-y-8">
          {renderGroup(t.lessons.sectionCore, defaultLessons, t.lessons.emptyLessons)}
          {renderGroup(t.lessons.sectionShared, sharedLessons, t.lessons.emptyLessons)}
          {renderGroup(t.lessons.sectionMine, privateLessons, t.lessons.emptyLessons)}
        </div>
      )}

      <LessonEditorModal
        open={editorOpen}
        lesson={editingLesson}
        subjects={editorSubjects}
        onClose={() => setEditorOpen(false)}
        onSaved={refreshLessons}
      />
    </div>
  );
}
