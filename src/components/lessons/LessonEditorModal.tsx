import { useEffect, useRef, useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import type { LessonRow, SubjectRow as SubjectModel } from '@/types/database';
import { useAuth } from '@/contexts/AuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import {
  dateToJalaliParts,
  formatExamDate,
  formatLocaleNumber,
  getJalaliMonthLength,
  JALALI_MONTH_NAMES_FA,
  jalaliPartsToDate,
  normalizeDigits,
  parseValidDate,
} from '@/lib/dates';
import { formatSupabaseError, requireSupabase } from '@/lib/supabase';
import { lessonFormSchema, subjectFormSchema } from '@/lib/validation';

export interface LessonEditorModalProps {
  open: boolean;
  lesson: LessonRow | null;
  subjects: SubjectModel[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

interface DraftSubject {
  key: string;
  id?: string;
  title: string;
  totalPages: string;
  originalTitle?: string;
  originalTotalPages?: number;
  sortOrder: number;
}

interface JalaliDraft {
  year: string;
  month: number;
  day: string;
  hour: string;
  minute: string;
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function dateToLocalInput(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function buildDefaultJalaliDraft(): JalaliDraft {
  const seed = new Date();
  seed.setDate(seed.getDate() + 14);
  seed.setHours(9, 0, 0, 0);
  const parts = dateToJalaliParts(seed);
  return {
    year: String(parts.year),
    month: parts.month,
    day: String(parts.day),
    hour: pad2(parts.hour),
    minute: pad2(parts.minute),
  };
}

function jalaliDraftToIso(draft: JalaliDraft): string | null {
  const yearNum = Number.parseInt(normalizeDigits(draft.year).trim(), 10);
  const dayNum = Number.parseInt(normalizeDigits(draft.day).trim(), 10);
  const hourNum = Number.parseInt(normalizeDigits(draft.hour).trim() || '0', 10);
  const minNum = Number.parseInt(normalizeDigits(draft.minute).trim() || '0', 10);

  if (
    !Number.isInteger(yearNum) ||
    yearNum < 1300 ||
    yearNum > 1550 ||
    !Number.isInteger(dayNum) ||
    dayNum < 1 ||
    dayNum > 31 ||
    !Number.isInteger(hourNum) ||
    hourNum < 0 ||
    hourNum > 23 ||
    !Number.isInteger(minNum) ||
    minNum < 0 ||
    minNum > 59
  ) {
    return null;
  }

  const maxDay = getJalaliMonthLength(yearNum, draft.month);
  if (dayNum > maxDay) {
    return null;
  }

  return jalaliPartsToDate({
    year: yearNum,
    month: draft.month,
    day: dayNum,
    hour: hourNum,
    minute: minNum,
  }).toISOString();
}

const inputBaseClass =
  'w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-sm text-desk-ink placeholder:text-desk-muted/75 transition-colors focus:border-accent focus:outline-none';

function formatLessonEditorError(error: unknown): string {
  const raw = formatSupabaseError(error);
  const upper = raw.toUpperCase();
  if (upper.includes('LESSON_LIMIT_EXCEEDED')) {
    return 'سقف مجاز تعداد درس‌ها تکمیل شده است.';
  }
  if (upper.includes('SUBJECT_LIMIT_EXCEEDED')) {
    return 'سقف مجاز تعداد سرفصل‌ها برای این درس تکمیل شده است.';
  }
  if (upper.includes('SUBJECT_IN_ACTIVE_EVENT') || upper.includes('LESSON_IN_PUBLIC_EVENT')) {
    return 'این مورد به یک برنامه گروهی فعال یا دارای سابقه متصل است و قابل ویرایش یا حذف نیست.';
  }
  if (upper.includes('LESSON_USED_BY_PUBLIC_EVENT')) {
    return 'این درس به یک برنامه گروهی فعال یا دارای سابقه متصل است و فعلاً نمی‌توان اشتراکش را غیرفعال کرد.';
  }
  if (upper.includes('PUBLIC_EVENT_REQUIRES_SHARED_LESSON')) {
    return 'برای برنامه گروهی عمومی، درس باید مشترک باشد.';
  }
  return raw;
}

export function LessonEditorModal({
  open,
  lesson,
  subjects,
  onClose,
  onSaved,
}: LessonEditorModalProps) {
  const { t } = useSettings();
  const { user, profile } = useAuth();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const createdLessonIdRef = useRef<string | null>(null);

  const [title, setTitle] = useState('');
  const [code, setCode] = useState('');
  const [isShared, setIsShared] = useState(false);

  const [calendarMode, setCalendarMode] = useState<'jalali' | 'gregorian'>('jalali');
  const [hasExamDate, setHasExamDate] = useState(false);
  const [gregorianValue, setGregorianValue] = useState('');
  const [jalaliDraft, setJalaliDraft] = useState<JalaliDraft>(buildDefaultJalaliDraft);

  const [draftSubjects, setDraftSubjects] = useState<DraftSubject[]>([]);
  const [removedSubjectIds, setRemovedSubjectIds] = useState<string[]>([]);

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const lessonRef = useRef(lesson);
  lessonRef.current = lesson;
  const subjectsRef = useRef(subjects);
  subjectsRef.current = subjects;
  const activeLessonId = lesson?.id ?? null;

  useEffect(() => {
    if (!open) return;

    // Seed the form only when the modal opens (or switches lesson), never on
    // parent re-renders while the user is typing.
    const activeLesson = lessonRef.current;
    const activeSubjects = subjectsRef.current;

    createdLessonIdRef.current = null;
    setFormError(null);
    setFieldErrors({});
    setConfirmDelete(false);
    setRemovedSubjectIds([]);
    setCalendarMode('jalali');

    if (activeLesson) {
      setTitle(activeLesson.title);
      setCode(activeLesson.code);
      setIsShared(activeLesson.is_shared);

      const parsed = parseValidDate(activeLesson.exam_at);
      if (parsed) {
        setHasExamDate(true);
        setGregorianValue(dateToLocalInput(parsed));
        const parts = dateToJalaliParts(parsed);
        setJalaliDraft({
          year: String(parts.year),
          month: parts.month,
          day: String(parts.day),
          hour: pad2(parts.hour),
          minute: pad2(parts.minute),
        });
      } else {
        setHasExamDate(false);
        setGregorianValue('');
        setJalaliDraft(buildDefaultJalaliDraft());
      }

      const sorted = [...activeSubjects].sort(
        (a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)
      );
      setDraftSubjects(
        sorted.map((s) => ({
          key: s.id,
          id: s.id,
          title: s.title,
          totalPages: String(s.total_pages),
          originalTitle: s.title,
          originalTotalPages: s.total_pages,
          sortOrder: s.sort_order,
        }))
      );
    } else {
      setTitle('');
      setCode('');
      setIsShared(false);
      setHasExamDate(false);
      setGregorianValue('');
      setJalaliDraft(buildDefaultJalaliDraft());
      setDraftSubjects([]);
    }
  }, [open, activeLessonId]);

  const computeExamIso = (): { iso: string | null; invalid: boolean } => {
    if (!hasExamDate) return { iso: null, invalid: false };
    if (calendarMode === 'gregorian') {
      if (!gregorianValue.trim()) return { iso: null, invalid: false };
      const d = new Date(gregorianValue);
      if (Number.isNaN(d.getTime())) return { iso: null, invalid: true };
      return { iso: d.toISOString(), invalid: false };
    }
    const iso = jalaliDraftToIso(jalaliDraft);
    if (!iso) return { iso: null, invalid: true };
    return { iso, invalid: false };
  };

  const handleSwitchCalendar = (nextMode: 'jalali' | 'gregorian') => {
    if (nextMode === calendarMode) return;
    if (hasExamDate) {
      const current = computeExamIso();
      const parsed = current.iso ? parseValidDate(current.iso) : null;
      if (parsed) {
        if (nextMode === 'gregorian') {
          setGregorianValue(dateToLocalInput(parsed));
        } else {
          const parts = dateToJalaliParts(parsed);
          setJalaliDraft({
            year: String(parts.year),
            month: parts.month,
            day: String(parts.day),
            hour: pad2(parts.hour),
            minute: pad2(parts.minute),
          });
        }
      }
    }
    setCalendarMode(nextMode);
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next.exam_at;
      return next;
    });
  };

  const handleEnableExamDate = () => {
    const seed = new Date();
    seed.setDate(seed.getDate() + 14);
    seed.setHours(9, 0, 0, 0);
    setGregorianValue(dateToLocalInput(seed));
    const parts = dateToJalaliParts(seed);
    setJalaliDraft({
      year: String(parts.year),
      month: parts.month,
      day: String(parts.day),
      hour: pad2(parts.hour),
      minute: pad2(parts.minute),
    });
    setHasExamDate(true);
  };

  const handleAddSubjectRow = () => {
    const maxSort = draftSubjects.reduce((m, row) => Math.max(m, row.sortOrder), 0);
    setDraftSubjects((prev) => [
      ...prev,
      {
        key: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: '',
        totalPages: '20',
        sortOrder: maxSort + 10,
      },
    ]);
  };

  const handleRemoveSubjectRow = (target: DraftSubject) => {
    setDraftSubjects((prev) => prev.filter((row) => row.key !== target.key));
    if (target.id) {
      setRemovedSubjectIds((prev) => [...prev, target.id!]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const nextFieldErrors: Record<string, string> = {};
    const examCheck = computeExamIso();
    if (examCheck.invalid) {
      nextFieldErrors.exam_at = 'تاریخ یا ساعت واردشده معتبر نیست.';
    }

    const lessonResult = lessonFormSchema.safeParse({
      title,
      code,
      is_shared: lesson?.is_default ? true : isShared,
      exam_at: examCheck.iso,
    });

    if (!lessonResult.success) {
      for (const issue of lessonResult.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (key === 'title') {
          nextFieldErrors.title = 'نام درس باید بین ۱ تا ۸۰ حرف باشد.';
        } else if (key === 'code') {
          nextFieldErrors.code = 'کد درس نباید بیشتر از ۸ کاراکتر باشد.';
        } else if (key === 'exam_at') {
          nextFieldErrors.exam_at = 'تاریخ امتحان معتبر نیست.';
        } else {
          nextFieldErrors[key] = issue.message;
        }
      }
    }

    const validatedSubjects: Array<{
      draft: DraftSubject;
      title: string;
      total_pages: number;
    }> = [];

    for (const draft of draftSubjects) {
      const subjRes = subjectFormSchema.safeParse({
        title: draft.title,
        total_pages: draft.totalPages,
      });
      if (!subjRes.success) {
        const issuePath = String(subjRes.error.issues[0]?.path[0] ?? '');
        nextFieldErrors[`subject-${draft.key}`] =
          issuePath === 'total_pages'
            ? 'تعداد صفحه باید عددی بین ۱ تا ۵۰۰۰ باشد.'
            : 'عنوان سرفصل باید بین ۱ تا ۱۲۰ حرف باشد.';
      } else {
        validatedSubjects.push({
          draft,
          title: subjRes.data.title,
          total_pages: subjRes.data.total_pages,
        });
      }
    }

    if (Object.keys(nextFieldErrors).length > 0 || !lessonResult.success) {
      setFieldErrors(nextFieldErrors);
      return;
    }

    if (!user) {
      setFormError('برای ذخیره باید وارد حساب شوید.');
      return;
    }

    setSaving(true);
    try {
      const supabase = requireSupabase();
      let lessonId = lesson?.id ?? createdLessonIdRef.current;

      if (lessonId) {
        const updatePayload = lesson?.is_default
          ? {
              title: lessonResult.data.title,
              code: lessonResult.data.code,
              exam_at: lessonResult.data.exam_at,
            }
          : {
              title: lessonResult.data.title,
              code: lessonResult.data.code,
              is_shared: lessonResult.data.is_shared,
              exam_at: lessonResult.data.exam_at,
            };

        const { data: updatedLesson, error: updateErr } = await supabase
          .from('lessons')
          .update(updatePayload)
          .eq('id', lessonId)
          .select('id');

        if (updateErr) throw updateErr;
        if (!updatedLesson || updatedLesson.length === 0) {
          throw new Error(
            'ذخیره درس انجام نشد (۰ ردیف به‌روزرسانی شد؛ دسترسی یا وجود درس را بررسی کنید).'
          );
        }
      } else {
        const { data: inserted, error: insertErr } = await supabase
          .from('lessons')
          .insert({
            title: lessonResult.data.title,
            code: lessonResult.data.code,
            is_default: false,
            is_shared: lessonResult.data.is_shared,
            created_by: user.id,
            exam_at: lessonResult.data.exam_at,
            sort_order: 100,
          })
          .select('id')
          .single();

        if (insertErr) throw insertErr;
        lessonId = inserted.id;
        createdLessonIdRef.current = lessonId;
      }

      if (removedSubjectIds.length > 0) {
        const { data: deletedSubjects, error: delErr } = await supabase
          .from('subjects')
          .delete()
          .in('id', removedSubjectIds)
          .select('id');
        if (delErr) throw delErr;
        if (!deletedSubjects || deletedSubjects.length === 0) {
          throw new Error(
            'حذف سرفصل انجام نشد (۰ ردیف حذف شد؛ دسترسی خود را بررسی کنید).'
          );
        }
        if (deletedSubjects.length < removedSubjectIds.length) {
          throw new Error(
            `فقط ${formatLocaleNumber(deletedSubjects.length, 'fa')} از ${formatLocaleNumber(removedSubjectIds.length, 'fa')} سرفصل حذف شد؛ صفحه را دوباره باز کنید.`
          );
        }
      }

      for (const item of validatedSubjects) {
        if (item.draft.id) {
          const changed =
            item.title !== item.draft.originalTitle ||
            item.total_pages !== item.draft.originalTotalPages;
          if (!changed) continue;

          const { data: updatedSubject, error: updSubjErr } = await supabase
            .from('subjects')
            .update({
              title: item.title,
              total_pages: item.total_pages,
            })
            .eq('id', item.draft.id)
            .select('id');
          if (updSubjErr) throw updSubjErr;
          if (!updatedSubject || updatedSubject.length === 0) {
            throw new Error(
              `ویرایش سرفصل «${item.title}» انجام نشد (۰ ردیف تغییر کرد؛ دسترسی خود را بررسی کنید).`
            );
          }
        }
      }

      const newSubjects = validatedSubjects
        .filter((item) => !item.draft.id)
        .map((item, idx) => ({
          lesson_id: lessonId!,
          title: item.title,
          total_pages: item.total_pages,
          sort_order: item.draft.sortOrder || (idx + 1) * 10,
        }));

      if (newSubjects.length > 0) {
        const { error: insSubjErr } = await supabase
          .from('subjects')
          .insert(newSubjects);
        if (insSubjErr) throw insSubjErr;
      }

      await onSaved();
      onClose();
    } catch (err) {
      setFormError(formatLessonEditorError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLesson = async () => {
    if (!lesson || lesson.is_default) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }

    setFormError(null);
    setDeleting(true);
    try {
      const supabase = requireSupabase();
      const { data: deletedLesson, error } = await supabase
        .from('lessons')
        .delete()
        .eq('id', lesson.id)
        .select('id');
      if (error) throw error;
      if (!deletedLesson || deletedLesson.length === 0) {
        throw new Error(
          'حذف درس انجام نشد (۰ ردیف حذف شد؛ دسترسی یا وجود درس را بررسی کنید).'
        );
      }
      await onSaved();
      onClose();
    } catch (err) {
      setFormError(formatLessonEditorError(err));
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  const previewIso = hasExamDate ? computeExamIso().iso : null;
  const jalaliYearNum = Number.parseInt(normalizeDigits(jalaliDraft.year), 10);
  const maxJalaliDay =
    Number.isInteger(jalaliYearNum) && jalaliYearNum >= 1300 && jalaliYearNum <= 1550
      ? getJalaliMonthLength(jalaliYearNum, jalaliDraft.month)
      : 31;

  const canDelete = Boolean(
    lesson &&
      !lesson.is_default &&
      user &&
      (lesson.created_by === user.id || profile?.is_admin)
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="lesson-editor-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving && !deleting) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !saving && !deleting) {
          onClose();
        }
      }}
      className="glass-panel m-auto max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-xl overflow-hidden rounded-2xl border-desk-line-strong bg-desk-elevated p-0 text-desk-ink opacity-100 open:flex open:flex-col"
    >
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-desk-line bg-desk-bg/45 px-4 py-3.5 sm:px-5">
          <h2
            id="lesson-editor-title"
            className="truncate text-base font-semibold text-desk-ink sm:text-lg"
          >
            {lesson ? t.lessons.editLesson : t.lessons.addLesson}
          </h2>

          <button
            type="button"
            disabled={saving || deleting}
            onClick={onClose}
            aria-label={t.app.close}
            className="pressable inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-desk-line bg-desk-surface/70 text-desk-muted transition-colors hover:border-desk-line-strong hover:text-desk-ink disabled:opacity-50"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5">
          {formError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-400/30 bg-rose-500/12 px-3.5 py-2.5 text-xs font-medium text-rose-200"
            >
              <span className="break-words">{formError}</span>
            </div>
          )}

          {/* Title & Code */}
          <div className="grid gap-3 sm:grid-cols-[1fr_7.5rem]">
            <div className="space-y-1.5">
              <label
                htmlFor="lesson-title-input"
                className="block text-xs font-medium text-desk-muted"
              >
                {t.lessons.lessonTitle}
              </label>
              <input
                id="lesson-title-input"
                type="text"
                dir="auto"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                placeholder="مثلاً: شبکه‌های کامپیوتری"
                className={`${inputBaseClass} h-11`}
              />
              {fieldErrors.title && (
                <p className="text-xs text-rose-300">{fieldErrors.title}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="lesson-code-input"
                className="block text-xs font-medium text-desk-muted"
              >
                {t.lessons.lessonCode}
              </label>
              <input
                id="lesson-code-input"
                type="text"
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                maxLength={8}
                placeholder="اختیاری"
                className={`${inputBaseClass} font-telemetry h-11 uppercase`}
              />
              {fieldErrors.code && (
                <p className="text-xs text-rose-300">{fieldErrors.code}</p>
              )}
            </div>
          </div>

          {/* Share with group toggle (custom lessons only) */}
          {!lesson?.is_default && (
            <button
              type="button"
              role="checkbox"
              aria-checked={isShared}
              onClick={() => setIsShared((prev) => !prev)}
              className={`pressable flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-start transition-colors ${
                isShared
                  ? 'border-accent/40 bg-accent-soft/60 text-desk-ink'
                  : 'border-desk-line bg-desk-bg/55 text-desk-ink hover:border-desk-line-strong hover:bg-desk-surface/75'
              }`}
            >
              <div className="min-w-0">
                <span className="block text-sm font-medium">
                  {t.lessons.shareToggle}
                </span>
                <span className="block text-xs text-desk-muted">
                  وقتی خاموش است فقط برای خودت دیده می‌شود.
                </span>
              </div>
              <span
                className={`flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                  isShared
                    ? 'border-accent bg-accent text-accent-ink'
                    : 'border-desk-line-strong bg-desk-bg/70'
                }`}
              >
                {isShared && <Check className="size-3.5 stroke-[2.75]" aria-hidden="true" />}
              </span>
            </button>
          )}

          {/* Exam Date & Time Picker (Jalali default + Gregorian toggle) */}
          <div className="space-y-3 border-t border-desk-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-desk-muted">
                {t.lessons.examDate}
              </span>

              <div className="flex flex-wrap items-center gap-2">
                {hasExamDate && (
                  <div className="inline-flex items-center gap-0.5 rounded-full border border-desk-line bg-desk-bg/65 p-0.5">
                    <button
                      type="button"
                      onClick={() => handleSwitchCalendar('jalali')}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                        calendarMode === 'jalali'
                          ? 'bg-accent-soft text-accent'
                          : 'text-desk-muted hover:text-desk-ink'
                      }`}
                    >
                      {t.lessons.jalaliMode}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchCalendar('gregorian')}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                        calendarMode === 'gregorian'
                          ? 'bg-accent-soft text-accent'
                          : 'text-desk-muted hover:text-desk-ink'
                      }`}
                    >
                      {t.lessons.gregorianMode}
                    </button>
                  </div>
                )}

                {hasExamDate ? (
                  <button
                    type="button"
                    onClick={() => {
                      setHasExamDate(false);
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next.exam_at;
                        return next;
                      });
                    }}
                    className="pressable min-h-8 rounded-full border border-desk-line bg-desk-bg/65 px-3 text-xs font-medium text-desk-muted transition-colors hover:border-desk-line-strong hover:text-desk-ink"
                  >
                    {t.lessons.clearExam}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleEnableExamDate}
                    className="pressable min-h-8 rounded-full border border-desk-line bg-desk-bg/65 px-3 text-xs font-medium text-desk-ink transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent"
                  >
                    + {t.lessons.examDate}
                  </button>
                )}
              </div>
            </div>

            {hasExamDate && calendarMode === 'gregorian' && (
              <input
                type="datetime-local"
                dir="ltr"
                value={gregorianValue}
                onChange={(e) => setGregorianValue(e.target.value)}
                className={`${inputBaseClass} font-telemetry h-11`}
              />
            )}

            {hasExamDate && calendarMode === 'jalali' && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <label className="space-y-1.5">
                  <span className="block text-xs text-desk-muted">سال</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={jalaliDraft.year}
                    onChange={(e) =>
                      setJalaliDraft((prev) => ({ ...prev, year: e.target.value }))
                    }
                    className={`${inputBaseClass} font-telemetry h-10 px-2.5 text-center`}
                  />
                </label>

                <label className="col-span-1 space-y-1.5 sm:col-span-2">
                  <span className="block text-xs text-desk-muted">ماه</span>
                  <select
                    value={jalaliDraft.month}
                    onChange={(e) =>
                      setJalaliDraft((prev) => ({
                        ...prev,
                        month: Number.parseInt(e.target.value, 10),
                      }))
                    }
                    className={`${inputBaseClass} h-10 px-2.5`}
                  >
                    {JALALI_MONTH_NAMES_FA.map((name, index) => (
                      <option key={name} value={index + 1}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="block text-xs text-desk-muted">
                    روز (۱ تا {formatLocaleNumber(maxJalaliDay, 'fa')})
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={jalaliDraft.day}
                    onChange={(e) =>
                      setJalaliDraft((prev) => ({ ...prev, day: e.target.value }))
                    }
                    className={`${inputBaseClass} font-telemetry h-10 px-2.5 text-center`}
                  />
                </label>

                <div className="space-y-1.5">
                  <span className="block text-xs text-desk-muted">ساعت</span>
                  <div className="flex items-center gap-1" dir="ltr">
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="ساعت"
                      maxLength={2}
                      value={jalaliDraft.hour}
                      onChange={(e) =>
                        setJalaliDraft((prev) => ({ ...prev, hour: e.target.value }))
                      }
                      className={`${inputBaseClass} font-telemetry h-10 px-1 text-center`}
                    />
                    <span className="font-telemetry text-desk-muted">:</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="دقیقه"
                      maxLength={2}
                      value={jalaliDraft.minute}
                      onChange={(e) =>
                        setJalaliDraft((prev) => ({ ...prev, minute: e.target.value }))
                      }
                      className={`${inputBaseClass} font-telemetry h-10 px-1 text-center`}
                    />
                  </div>
                </div>
              </div>
            )}

            {previewIso && (
              <p className="text-xs tabular-nums text-desk-muted">
                {formatExamDate(previewIso, 'fa', { withTime: true, withYear: true })}
              </p>
            )}
            {fieldErrors.exam_at && (
              <p className="text-xs text-rose-300">{fieldErrors.exam_at}</p>
            )}
          </div>

          {/* Subjects list */}
          <div className="space-y-3 border-t border-desk-line pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-desk-muted">
                سرفصل‌ها و صفحات
              </span>
              <button
                type="button"
                onClick={handleAddSubjectRow}
                className="pressable inline-flex min-h-9 items-center gap-1.5 rounded-full border border-desk-line bg-desk-bg/65 px-3 text-xs font-medium text-desk-ink transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{t.lessons.addSubject}</span>
              </button>
            </div>

            {draftSubjects.length === 0 ? (
              <p className="rounded-xl border border-dashed border-desk-line bg-desk-bg/35 px-3 py-5 text-center text-xs text-desk-muted">
                {t.lessons.emptySubjects}
              </p>
            ) : (
              <div className="space-y-2">
                {draftSubjects.map((row) => (
                  <div key={row.key} className="space-y-1">
                    <div className="grid grid-cols-[1fr_4.75rem_2.5rem] gap-2">
                      <input
                        type="text"
                        dir="auto"
                        value={row.title}
                        placeholder={t.lessons.subjectTitle}
                        onChange={(e) => {
                          const value = e.target.value;
                          setDraftSubjects((prev) =>
                            prev.map((item) =>
                              item.key === row.key ? { ...item, title: value } : item
                            )
                          );
                        }}
                        className={`${inputBaseClass} h-10 min-w-0 px-2.5`}
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        aria-label={t.lessons.totalPages}
                        value={row.totalPages}
                        placeholder="20"
                        onChange={(e) => {
                          const value = e.target.value;
                          setDraftSubjects((prev) =>
                            prev.map((item) =>
                              item.key === row.key
                                ? { ...item, totalPages: value }
                                : item
                            )
                          );
                        }}
                        className={`${inputBaseClass} font-telemetry h-10 px-2 text-center`}
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveSubjectRow(row)}
                        aria-label={t.app.delete}
                        title={t.app.delete}
                        className="pressable inline-flex size-10 items-center justify-center rounded-xl border border-desk-line bg-desk-bg/65 text-desk-muted transition-colors hover:border-rose-400/40 hover:bg-rose-500/12 hover:text-rose-200"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                    {fieldErrors[`subject-${row.key}`] && (
                      <p className="text-xs text-rose-300">
                        {fieldErrors[`subject-${row.key}`]}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-desk-line bg-desk-bg/45 px-4 py-3 sm:px-5">
          <div>
            {canDelete && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving || deleting}
                  onClick={() => void handleDeleteLesson()}
                  className={`pressable inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                    confirmDelete
                      ? 'border-rose-400/50 bg-rose-500/20 font-semibold text-rose-100 hover:bg-rose-500/30'
                      : 'border-desk-line bg-desk-surface/65 text-desk-muted hover:border-rose-400/35 hover:bg-rose-500/10 hover:text-rose-200'
                  }`}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  <span>
                    {deleting
                      ? '...'
                      : confirmDelete
                        ? t.lessons.confirmDelete
                        : t.app.delete}
                  </span>
                </button>
                {confirmDelete && (
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                    className="pressable min-h-10 rounded-xl border border-desk-line bg-desk-surface/65 px-3 text-xs text-desk-muted transition-colors hover:border-desk-line-strong hover:text-desk-ink"
                  >
                    {t.app.cancel}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving || deleting}
              onClick={onClose}
              className="pressable min-h-10 rounded-xl border border-desk-line bg-desk-surface/65 px-4 text-xs font-medium text-desk-ink transition-colors hover:border-desk-line-strong hover:bg-desk-elevated disabled:opacity-50"
            >
              {t.app.cancel}
            </button>
            <button
              type="submit"
              disabled={saving || deleting}
              className="pressable min-h-10 rounded-xl bg-accent px-5 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {saving ? '...' : t.app.save}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
