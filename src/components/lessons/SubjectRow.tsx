import { useEffect, useRef, useState } from 'react';
import { Check, Play } from 'lucide-react';
import type { SubjectProgressRow, SubjectRow as SubjectModel } from '@/types/database';
import { useSettings } from '@/contexts/SettingsContext';
import {
  computeAutoPace,
  formatLocaleNumber,
  normalizeDigits,
} from '@/lib/dates';
import { interpolate } from '@/lib/i18n';
import { pageCountInputSchema } from '@/lib/validation';

export interface SubjectProgressPatch {
  current_page: number;
  is_done: boolean;
}

export interface SubjectRowProps {
  subject: SubjectModel;
  progress?: SubjectProgressRow | null;
  examAt?: string | null;
  compact?: boolean;
  onUpdate: (
    subjectId: string,
    patch: SubjectProgressPatch
  ) => Promise<{ error: string | null }>;
  onStartFocus?: (lessonId: string, subjectId: string) => void;
}

function clampPage(value: number, total: number): number {
  return Math.max(0, Math.min(total, Math.floor(value)));
}

export function SubjectRow({
  subject,
  progress,
  examAt,
  compact = false,
  onUpdate,
  onStartFocus,
}: SubjectRowProps) {
  const { t, now } = useSettings();
  const committedPage = progress?.is_done
    ? subject.total_pages
    : clampPage(progress?.current_page ?? 0, subject.total_pages);
  const committedDone = Boolean(progress?.is_done);

  const [draftPage, setDraftPage] = useState(committedPage);
  const [draftDone, setDraftDone] = useState(committedDone);
  const [inputText, setInputText] = useState(String(committedPage));
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const draggingRef = useRef(false);
  const lastCommittedRef = useRef({ page: committedPage, done: committedDone });

  useEffect(() => {
    lastCommittedRef.current = { page: committedPage, done: committedDone };
    if (!draggingRef.current && !isInputFocused) {
      setDraftPage(committedPage);
      setDraftDone(committedDone);
      setInputText(String(committedPage));
    }
  }, [committedPage, committedDone, isInputFocused]);

  const commitPatch = async (nextPageRaw: number, nextDone: boolean) => {
    const nextPage = nextDone
      ? subject.total_pages
      : clampPage(nextPageRaw, subject.total_pages);
    const prev = lastCommittedRef.current;

    if (nextPage === prev.page && nextDone === prev.done) {
      setInputText(String(nextPage));
      return;
    }

    setErrorMsg(null);
    setDraftPage(nextPage);
    setDraftDone(nextDone);
    setInputText(String(nextPage));
    setSaving(true);

    try {
      const result = await onUpdate(subject.id, {
        current_page: nextPage,
        is_done: nextDone,
      });
      if (result.error) {
        setDraftPage(prev.page);
        setDraftDone(prev.done);
        setInputText(String(prev.page));
        setErrorMsg(result.error);
      } else {
        lastCommittedRef.current = { page: nextPage, done: nextDone };
      }
    } catch (err) {
      setDraftPage(prev.page);
      setDraftDone(prev.done);
      setInputText(String(prev.page));
      setErrorMsg(err instanceof Error ? err.message : t.err.unknown);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleDone = () => {
    const nextDone = !draftDone;
    const nextPage = nextDone ? subject.total_pages : draftPage;
    void commitPatch(nextPage, nextDone);
  };

  const handleRangeChange = (rawValue: string) => {
    const parsed = Number.parseInt(rawValue, 10);
    if (Number.isNaN(parsed)) return;
    const nextPage = clampPage(parsed, subject.total_pages);
    setDraftPage(nextPage);
    setInputText(String(nextPage));
    setDraftDone(nextPage >= subject.total_pages);
    setErrorMsg(null);
  };

  const handleRangeCommit = (rawValue?: string) => {
    draggingRef.current = false;
    const targetPage =
      rawValue !== undefined
        ? clampPage(Number.parseInt(rawValue, 10) || 0, subject.total_pages)
        : draftPage;
    const targetDone = targetPage >= subject.total_pages;
    void commitPatch(targetPage, targetDone);
  };

  const handleNumericCommit = () => {
    setIsInputFocused(false);
    const trimmed = normalizeDigits(inputText).trim();
    if (trimmed === '') {
      setInputText(String(draftPage));
      return;
    }

    const parsed = pageCountInputSchema.safeParse(trimmed);
    if (!parsed.success) {
      setErrorMsg('عدد صفحه معتبر نیست (۰ تا ۵۰۰۰).');
      setInputText(String(draftPage));
      return;
    }

    const clamped = clampPage(parsed.data, subject.total_pages);
    const nextDone = clamped >= subject.total_pages;
    void commitPatch(clamped, nextDone);
  };

  const pct =
    subject.total_pages > 0
      ? Math.round((draftPage / subject.total_pages) * 100)
      : 0;

  const pace = computeAutoPace(subject.total_pages, draftPage, examAt, now);
  const paceLabel = (() => {
    if (draftDone || pace.status === 'done') {
      return {
        text: t.lessons.paceDone,
        title: t.lessons.paceDone,
        isDone: true,
      };
    }
    switch (pace.status) {
      case 'on_track':
        return {
          text: `${formatLocaleNumber(pace.pagesPerDay, 'fa')} ص/روز`,
          title: interpolate(t.lessons.paceOnTrack, {
            pages: formatLocaleNumber(pace.pagesPerDay, 'fa'),
            days: formatLocaleNumber(pace.daysLeft, 'fa'),
          }),
          isDone: false,
        };
      case 'today':
        return {
          text: interpolate(t.lessons.paceToday, {
            pages: formatLocaleNumber(pace.pagesLeft, 'fa'),
          }),
          title: interpolate(t.lessons.paceToday, {
            pages: formatLocaleNumber(pace.pagesLeft, 'fa'),
          }),
          isDone: false,
        };
      case 'passed':
        return {
          text: interpolate(t.lessons.pacePassed, {
            pages: formatLocaleNumber(pace.pagesLeft, 'fa'),
          }),
          title: interpolate(t.lessons.pacePassed, {
            pages: formatLocaleNumber(pace.pagesLeft, 'fa'),
          }),
          isDone: false,
        };
      case 'no_exam':
        return {
          text: interpolate(t.lessons.paceNoExam, {
            pages: formatLocaleNumber(pace.pagesLeft, 'fa'),
          }),
          title: interpolate(t.lessons.paceNoExam, {
            pages: formatLocaleNumber(pace.pagesLeft, 'fa'),
          }),
          isDone: false,
        };
      default:
        return null;
    }
  })();

  return (
    <div
      className={`rounded-xl border border-transparent transition-colors hover:border-desk-line hover:bg-desk-elevated/55 ${
        compact ? 'px-2.5 py-2.5' : 'px-3 py-3'
      }`}
    >
      <div className="flex items-start gap-2.5">
        {/* Checkbox button with comfortable hit area; check glyph never mirrors in RTL */}
        <button
          type="button"
          role="checkbox"
          aria-checked={draftDone}
          aria-label={`${t.lessons.markDone}: ${subject.title}`}
          disabled={saving}
          onClick={handleToggleDone}
          className={`flex shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-desk-elevated/80 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50 min-h-10 min-w-10`}
        >
          <span
            className={`flex size-5 items-center justify-center rounded-md border transition-colors ${
              draftDone
                ? 'border-accent bg-accent text-accent-ink'
                : 'border-desk-line-strong bg-desk-bg/65 text-transparent hover:border-accent/60'
            }`}
          >
            {draftDone && <Check className="size-3.5 stroke-[2.75]" aria-hidden="true" />}
          </span>
        </button>

        {/* Content column cleanly aligned with the subject title */}
        <div className="min-w-0 flex-1 space-y-2">
          {/* Row 1: Title + quiet status badge + Focus play button */}
          <div className="flex items-start gap-2">
            <span
              dir="auto"
              className={`min-w-0 flex-1 break-words pt-1 text-sm font-medium leading-snug ${
                draftDone
                  ? 'text-desk-muted line-through decoration-desk-muted/60'
                  : 'text-desk-ink'
              }`}
            >
              {subject.title}
            </span>

            <div className="flex shrink-0 items-center gap-1.5">
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${
                  draftDone
                    ? 'border-accent/25 bg-accent-soft text-accent'
                    : 'border-desk-line bg-desk-surface/70 text-desk-muted'
                }`}
              >
                {draftDone ? t.lessons.doneBadge : t.stamps.open}
              </span>

              {onStartFocus && (
                <button
                  type="button"
                  onClick={() => onStartFocus(subject.lesson_id, subject.id)}
                  aria-label={`${t.timer.focus}: ${subject.title}`}
                  title={t.timer.focus}
                  className="pressable inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-lg border border-desk-line bg-desk-bg/65 text-desk-muted transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent"
                >
                  <Play className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Inline page counter + spacious pace pill */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-desk-line bg-desk-bg/65 px-2 transition-colors focus-within:border-accent">
              <span className="sr-only">
                {t.lessons.pagesProgress}: {subject.title}
              </span>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                value={inputText}
                aria-label={`${t.lessons.pagesProgress}: ${subject.title}`}
                disabled={saving}
                onFocus={(e) => {
                  setIsInputFocused(true);
                  e.currentTarget.select();
                }}
                onChange={(e) => {
                  setInputText(e.target.value);
                  setErrorMsg(null);
                }}
                onBlur={handleNumericCommit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    setInputText(String(lastCommittedRef.current.page));
                    setErrorMsg(null);
                    e.currentTarget.blur();
                  }
                }}
                className="h-full w-11 bg-transparent text-center text-xs font-medium tabular-nums text-desk-ink focus:outline-none disabled:opacity-50"
              />
              <span className="whitespace-nowrap text-xs tabular-nums text-desk-muted">
                از {formatLocaleNumber(subject.total_pages, 'fa')}
              </span>
            </label>

            {paceLabel && (
              <span
                title={paceLabel.title}
                className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs tabular-nums ${
                  paceLabel.isDone
                    ? 'border-accent/25 bg-accent-soft text-accent'
                    : 'border-desk-line bg-desk-surface/70 text-desk-muted'
                }`}
              >
                {paceLabel.text}
              </span>
            )}
          </div>

          {/* Row 3: Visible accent progress track + RTL scrub slider */}
          <div className="relative flex h-5 items-center">
            <div className="relative h-2 w-full overflow-hidden rounded-full bg-desk-line">
              <div
                className="absolute inset-y-0 start-0 rounded-full bg-accent transition-[width] duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
            <input
              type="range"
              dir="rtl"
              min={0}
              max={subject.total_pages}
              step={1}
              value={draftPage}
              disabled={saving}
              style={{ '--slider-pct': `${pct}%` } as React.CSSProperties}
              aria-label={`${subject.title} ${t.lessons.pagesProgress}`}
              aria-valuetext={`${formatLocaleNumber(draftPage, 'fa')} از ${formatLocaleNumber(subject.total_pages, 'fa')}`}
              onPointerDown={() => {
                draggingRef.current = true;
              }}
              onChange={(e) => handleRangeChange(e.target.value)}
              onPointerUp={(e) => handleRangeCommit(e.currentTarget.value)}
              onPointerCancel={() => handleRangeCommit()}
              onKeyUp={(e) => {
                if (
                  e.key === 'ArrowLeft' ||
                  e.key === 'ArrowRight' ||
                  e.key === 'ArrowUp' ||
                  e.key === 'ArrowDown' ||
                  e.key === 'Home' ||
                  e.key === 'End' ||
                  e.key === 'PageUp' ||
                  e.key === 'PageDown'
                ) {
                  handleRangeCommit(e.currentTarget.value);
                }
              }}
              onBlur={() => {
                if (draggingRef.current) {
                  handleRangeCommit();
                }
              }}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 focus-visible:opacity-100"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-rose-400/30 bg-rose-500/12 px-2.5 py-1.5 text-xs font-medium text-rose-200"
            >
              {errorMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
