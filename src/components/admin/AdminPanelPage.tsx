import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import {
  dateToJalaliParts,
  formatExamDate,
  formatGregorianDate,
  formatJalaliDate,
  formatLocaleNumber,
  getJalaliMonthLength,
  JALALI_MONTH_NAMES_FA,
  jalaliPartsToDate,
  normalizeDigits,
  parseValidDate,
} from '@/lib/dates';
import { formatSupabaseError, requireSupabase } from '@/lib/supabase';
import {
  INVITE_CODE_MAX_LENGTH,
  inviteCodeSchema,
  lessonFormSchema,
  subjectFormSchema,
} from '@/lib/validation';
import type { LessonRow, SubjectRow } from '@/types/database';

function mapAdminError(error: unknown): string {
  const raw = formatSupabaseError(error);
  const upper = raw.toUpperCase();
  if (upper.includes('INVALID_INVITE_FORMAT') || upper.includes('INVALID_INVITE_CODE_FORMAT')) {
    return 'کد دعوت باید بین ۴ تا ۶۴ کاراکتر و بدون فاصله باشد.';
  }
  if (upper.includes('AVATAR_ORIGIN_NOT_CONFIGURED')) {
    return 'آدرس پایه پروژه برای آپلود آواتار در تنظیمات سرور ثبت نشده است.';
  }
  if (upper.includes('SUBJECT_IN_ACTIVE_EVENT')) {
    return 'این سرفصل به یک برنامه گروهی فعال یا دارای سابقه متصل است و قابل حذف نیست.';
  }
  if (upper.includes('LESSON_LIMIT_EXCEEDED')) {
    return 'سقف مجاز تعداد درس‌ها تکمیل شده است.';
  }
  if (upper.includes('SUBJECT_LIMIT_EXCEEDED')) {
    return 'سقف مجاز تعداد سرفصل‌ها برای این درس تکمیل شده است.';
  }
  return raw;
}

function toLocalDateTimeInput(iso: string | null): string {
  const d = parseValidDate(iso);
  if (!d) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface JalaliDraft {
  year: string;
  month: number;
  day: string;
  hour: string;
  minute: string;
}

function isoToJalaliDraft(iso: string | null): JalaliDraft {
  const base = parseValidDate(iso) ?? new Date();
  const parts = dateToJalaliParts(base);
  return {
    year: String(parts.year),
    month: parts.month,
    day: String(parts.day),
    hour: String(parts.hour).padStart(2, '0'),
    minute: String(parts.minute).padStart(2, '0'),
  };
}

function jalaliDraftToIso(draft: JalaliDraft): string | null {
  const year = Number.parseInt(normalizeDigits(draft.year), 10);
  const day = Number.parseInt(normalizeDigits(draft.day), 10);
  const hour = Number.parseInt(normalizeDigits(draft.hour), 10);
  const minute = Number.parseInt(normalizeDigits(draft.minute), 10);
  if (
    !Number.isInteger(year) ||
    year < 1300 ||
    year > 1500 ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > 31 ||
    !Number.isInteger(hour) ||
    hour < 0 ||
    hour > 23 ||
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  const maxDay = getJalaliMonthLength(year, draft.month);
  const clampedDay = Math.min(day, maxDay);
  const date = jalaliPartsToDate({
    year,
    month: draft.month,
    day: clampedDay,
    hour,
    minute,
  });
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function SubjectEditorRow({
  subject,
  onChanged,
}: {
  subject: SubjectRow;
  onChanged: () => Promise<void>;
}) {
  const { t } = useSettings();
  const [title, setTitle] = useState(subject.title);
  const [totalPages, setTotalPages] = useState(String(subject.total_pages));
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTitle(subject.title);
    setTotalPages(String(subject.total_pages));
  }, [subject.title, subject.total_pages]);

  const handleSave = async () => {
    setNotice(null);
    setError(null);
    const parsed = subjectFormSchema.safeParse({
      title,
      total_pages: totalPages,
    });
    if (!parsed.success) {
      setError('عنوان یا تعداد صفحه معتبر نیست.');
      return;
    }
    setSaving(true);
    try {
      const supabase = requireSupabase();
      const { data: updatedRows, error: updateErr } = await supabase
        .from('subjects')
        .update({
          title: parsed.data.title,
          total_pages: parsed.data.total_pages,
        })
        .eq('id', subject.id)
        .select('id');
      if (updateErr) throw updateErr;
      if (!updatedRows || updatedRows.length === 0) {
        throw new Error(
          'هیچ ردیفی به‌روزرسانی نشد. دسترسی ویرایش این سرفصل رد شده است.'
        );
      }
      await onChanged();
      setNotice(t.profile.savedNotice);
    } catch (err) {
      setError(mapAdminError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const supabase = requireSupabase();
      const { data: deletedRows, error: delErr } = await supabase
        .from('subjects')
        .delete()
        .eq('id', subject.id)
        .select('id');
      if (delErr) throw delErr;
      if (!deletedRows || deletedRows.length === 0) {
        throw new Error('هیچ سرفصلی حذف نشد. دسترسی حذف رد شده است.');
      }
      await onChanged();
    } catch (err) {
      setError(mapAdminError(err));
      setSaving(false);
      setConfirmDelete(false);
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-desk-line bg-desk-bg/45 p-2.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <input
          type="text"
          dir="auto"
          aria-label={t.lessons.subjectTitle}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setNotice(null);
            setError(null);
          }}
          className="min-h-10 w-full min-w-0 flex-1 rounded-xl border border-desk-line bg-desk-bg/70 px-3 text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none sm:max-w-md"
        />
        <div className="flex items-center gap-2">
          <input
            type="text"
            inputMode="numeric"
            dir="ltr"
            aria-label={t.lessons.totalPages}
            value={totalPages}
            onChange={(e) => {
              setTotalPages(e.target.value);
              setNotice(null);
              setError(null);
            }}
            className="font-telemetry min-h-10 w-20 rounded-xl border border-desk-line bg-desk-bg/70 px-2.5 text-center text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
          />
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            aria-label={t.app.save}
            className="pressable inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-desk-line-strong bg-desk-elevated/80 text-desk-ink transition-colors hover:border-accent/50 hover:bg-accent-soft disabled:opacity-50"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleDelete()}
            onBlur={() => setConfirmDelete(false)}
            aria-label={confirmDelete ? t.app.confirm : t.app.delete}
            className={`pressable inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${
              confirmDelete
                ? 'border-rose-400/50 bg-rose-500/20 text-desk-ink'
                : 'border-desk-line bg-desk-elevated/70 text-desk-muted hover:border-rose-400/40 hover:bg-rose-500/10 hover:text-rose-200'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {confirmDelete && <span>{t.lessons.confirmDelete}</span>}
          </button>
        </div>
      </div>

      {confirmDelete && (
        <p
          role="alert"
          className="flex items-start gap-1.5 rounded-lg border border-rose-400/35 bg-rose-500/10 px-2.5 py-2 text-xs text-desk-ink"
        >
          <AlertTriangle
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300"
            aria-hidden="true"
          />
          <span>
            هشدار: حذف این سرفصل، رکوردهای پیشرفت همه اعضای گروه را برای آن
            به‌صورت آبشاری و دائمی حذف می‌کند.
          </span>
        </p>
      )}
      {error && (
        <p role="alert" className="px-1 text-xs text-rose-300">
          {error}
        </p>
      )}
      {notice && !error && (
        <p className="flex items-center gap-1 px-1 text-xs font-medium text-accent">
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}
    </div>
  );
}

function AdminLessonCard({
  lesson,
  subjects,
  onChanged,
}: {
  lesson: LessonRow;
  subjects: SubjectRow[];
  onChanged: () => Promise<void>;
}) {
  const { t } = useSettings();
  const [expanded, setExpanded] = useState(lesson.is_default);
  const [title, setTitle] = useState(lesson.title);
  const [code, setCode] = useState(lesson.code);
  const [hasExam, setHasExam] = useState(Boolean(lesson.exam_at));
  const [calendarMode, setCalendarMode] = useState<'jalali' | 'gregorian'>(
    'jalali'
  );
  const [gregorianInput, setGregorianInput] = useState(
    toLocalDateTimeInput(lesson.exam_at)
  );
  const [jalaliDraft, setJalaliDraft] = useState<JalaliDraft>(() =>
    isoToJalaliDraft(lesson.exam_at)
  );

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newSubjectTitle, setNewSubjectTitle] = useState('');
  const [newSubjectPages, setNewSubjectPages] = useState('20');
  const [addingSubject, setAddingSubject] = useState(false);
  const [subjectError, setSubjectError] = useState<string | null>(null);

  useEffect(() => {
    setTitle(lesson.title);
    setCode(lesson.code);
    setHasExam(Boolean(lesson.exam_at));
    setGregorianInput(toLocalDateTimeInput(lesson.exam_at));
    setJalaliDraft(isoToJalaliDraft(lesson.exam_at));
  }, [lesson.id, lesson.title, lesson.code, lesson.exam_at]);

  const resolvedExamIso = useMemo(() => {
    if (!hasExam) return null;
    if (calendarMode === 'jalali') {
      return jalaliDraftToIso(jalaliDraft);
    }
    if (!gregorianInput) return null;
    const d = new Date(gregorianInput);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }, [hasExam, calendarMode, jalaliDraft, gregorianInput]);

  const switchCalendar = (next: 'jalali' | 'gregorian') => {
    if (next === calendarMode) return;
    if (resolvedExamIso) {
      if (next === 'jalali') setJalaliDraft(isoToJalaliDraft(resolvedExamIso));
      else setGregorianInput(toLocalDateTimeInput(resolvedExamIso));
    }
    setCalendarMode(next);
  };

  const handleSaveLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);

    if (hasExam && !resolvedExamIso) {
      setError('تاریخ یا ساعت امتحان معتبر نیست.');
      return;
    }

    const parsed = lessonFormSchema.safeParse({
      title,
      code,
      is_shared: lesson.is_shared,
      exam_at: resolvedExamIso,
    });
    if (!parsed.success) {
      setError('نام درس معتبر نیست یا کد بیش از ۸ کاراکتر است.');
      return;
    }

    setSaving(true);
    try {
      const supabase = requireSupabase();
      const { data: updatedRows, error: updateErr } = await supabase
        .from('lessons')
        .update({
          title: parsed.data.title,
          code: parsed.data.code,
          exam_at: parsed.data.exam_at,
        })
        .eq('id', lesson.id)
        .select('id');
      if (updateErr) throw updateErr;
      if (!updatedRows || updatedRows.length === 0) {
        throw new Error(
          'هیچ درسی به‌روزرسانی نشد. دسترسی ویرایش این درس رد شده است.'
        );
      }
      await onChanged();
      setNotice(t.profile.savedNotice);
    } catch (err) {
      setError(mapAdminError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubjectError(null);
    const parsed = subjectFormSchema.safeParse({
      title: newSubjectTitle,
      total_pages: newSubjectPages,
    });
    if (!parsed.success) {
      setSubjectError('عنوان سرفصل یا تعداد صفحه معتبر نیست.');
      return;
    }

    setAddingSubject(true);
    try {
      const supabase = requireSupabase();
      const maxSort = subjects.reduce(
        (max, s) => Math.max(max, s.sort_order),
        0
      );
      const { error: insertErr } = await supabase.from('subjects').insert({
        lesson_id: lesson.id,
        title: parsed.data.title,
        total_pages: parsed.data.total_pages,
        sort_order: maxSort + 10,
      });
      if (insertErr) throw insertErr;
      setNewSubjectTitle('');
      setNewSubjectPages('20');
      await onChanged();
    } catch (err) {
      setSubjectError(mapAdminError(err));
    } finally {
      setAddingSubject(false);
    }
  };

  const jalaliYearNum = Number.parseInt(normalizeDigits(jalaliDraft.year), 10);
  const maxJalaliDay =
    Number.isInteger(jalaliYearNum) && jalaliYearNum >= 1300
      ? getJalaliMonthLength(jalaliYearNum, jalaliDraft.month)
      : 31;

  return (
    <article className="glass-panel overflow-hidden rounded-2xl">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-start transition-colors hover:bg-desk-elevated/35"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          {lesson.code && (
            <span className="font-telemetry inline-flex items-center rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
              {lesson.code}
            </span>
          )}
          <span dir="auto" className="truncate text-sm font-semibold text-desk-ink">
            {lesson.title}
          </span>
          <span className="inline-flex items-center rounded-full border border-desk-line bg-desk-elevated px-2.5 py-0.5 text-xs font-medium text-desk-muted">
            {lesson.is_default ? t.lessons.defaultBadge : t.lessons.sharedBadge}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <span className="hidden text-xs text-desk-muted sm:inline">
            {formatExamDate(lesson.exam_at, 'fa', {
              withTime: false,
              withYear: true,
            })}
          </span>
          <ChevronDown
            className={`h-4 w-4 text-desk-muted transition-transform duration-150 ${
              expanded ? 'rotate-180 text-desk-ink' : ''
            }`}
            aria-hidden="true"
          />
        </div>
      </button>

      {expanded && (
        <div className="space-y-5 border-t border-desk-line bg-desk-bg/35 p-5">
          <form onSubmit={(e) => void handleSaveLesson(e)} className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="block w-full max-w-md space-y-1.5">
                <span className="text-xs font-medium text-desk-muted">
                  {t.lessons.lessonTitle}
                </span>
                <input
                  type="text"
                  dir="auto"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setNotice(null);
                    setError(null);
                  }}
                  maxLength={80}
                  className="min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
                />
              </label>

              <label className="block w-28 space-y-1.5">
                <span className="text-xs font-medium text-desk-muted">
                  {t.lessons.lessonCode}
                </span>
                <input
                  type="text"
                  dir="ltr"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    setNotice(null);
                    setError(null);
                  }}
                  maxLength={8}
                  placeholder="اختیاری"
                  className="font-telemetry min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-sm uppercase text-desk-ink transition-colors focus:border-accent focus:outline-none"
                />
              </label>
            </div>

            {/* Exam Date & Time Picker (Jalali default, Gregorian optional) */}
            <div className="space-y-3 rounded-xl border border-desk-line bg-desk-elevated/45 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-desk-ink">
                  <Calendar className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  <span>{t.lessons.examDate}</span>
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {hasExam && (
                    <div className="inline-flex items-center gap-1 rounded-full border border-desk-line bg-desk-bg/65 p-1">
                      {(['jalali', 'gregorian'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          aria-pressed={calendarMode === mode}
                          onClick={() => switchCalendar(mode)}
                          className={`pressable min-h-10 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                            calendarMode === mode
                              ? 'border-accent/35 bg-accent-soft text-accent'
                              : 'border-transparent text-desk-muted hover:text-desk-ink'
                          }`}
                        >
                          {mode === 'jalali'
                            ? t.lessons.jalaliMode
                            : t.lessons.gregorianMode}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (hasExam) {
                        setHasExam(false);
                      } else {
                        setHasExam(true);
                        if (!gregorianInput) {
                          const soon = new Date(Date.now() + 7 * 86_400_000);
                          setGregorianInput(toLocalDateTimeInput(soon.toISOString()));
                          setJalaliDraft(isoToJalaliDraft(soon.toISOString()));
                        }
                      }
                      setNotice(null);
                    }}
                    className="pressable min-h-10 rounded-full border border-desk-line-strong bg-desk-bg/65 px-3.5 text-xs font-semibold text-desk-ink transition-colors hover:border-accent/45 hover:bg-accent-soft"
                  >
                    {hasExam ? t.lessons.clearExam : t.admin.setDate}
                  </button>
                </div>
              </div>

              {hasExam && calendarMode === 'gregorian' && (
                <div className="space-y-2">
                  <input
                    type="datetime-local"
                    dir="ltr"
                    value={gregorianInput}
                    onChange={(e) => {
                      setGregorianInput(e.target.value);
                      setNotice(null);
                    }}
                    className="font-telemetry min-h-10 w-full max-w-xs rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
                  />
                  {resolvedExamIso && (
                    <p className="text-xs text-desk-muted">
                      {t.lessons.jalaliMode}:{' '}
                      <span className="text-desk-ink">
                        {formatJalaliDate(resolvedExamIso, {
                          withTime: true,
                          withYear: true,
                        })}
                      </span>
                    </p>
                  )}
                </div>
              )}

              {hasExam && calendarMode === 'jalali' && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-end gap-2.5">
                    <label className="block w-24 space-y-1">
                      <span className="text-xs text-desk-muted">سال شمسی</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        value={jalaliDraft.year}
                        onChange={(e) => {
                          setJalaliDraft((d) => ({ ...d, year: e.target.value }));
                          setNotice(null);
                        }}
                        className="font-telemetry min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-2.5 text-center text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
                      />
                    </label>

                    <label className="block w-32 space-y-1">
                      <span className="text-xs text-desk-muted">ماه</span>
                      <select
                        value={jalaliDraft.month}
                        onChange={(e) => {
                          const month = Number(e.target.value);
                          setJalaliDraft((d) => ({ ...d, month }));
                          setNotice(null);
                        }}
                        className="min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-2.5 text-xs text-desk-ink transition-colors focus:border-accent focus:outline-none"
                      >
                        {JALALI_MONTH_NAMES_FA.map((name, idx) => (
                          <option key={name} value={idx + 1}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block w-24 space-y-1">
                      <span className="text-xs text-desk-muted">
                        روز (۱–{formatLocaleNumber(maxJalaliDay, 'fa')})
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        value={jalaliDraft.day}
                        onChange={(e) => {
                          setJalaliDraft((d) => ({ ...d, day: e.target.value }));
                          setNotice(null);
                        }}
                        className="font-telemetry min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-2.5 text-center text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
                      />
                    </label>

                    <label className="block w-20 space-y-1">
                      <span className="text-xs text-desk-muted">ساعت</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        value={jalaliDraft.hour}
                        onChange={(e) => {
                          setJalaliDraft((d) => ({ ...d, hour: e.target.value }));
                          setNotice(null);
                        }}
                        className="font-telemetry min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-2.5 text-center text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
                      />
                    </label>

                    <label className="block w-20 space-y-1">
                      <span className="text-xs text-desk-muted">دقیقه</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        value={jalaliDraft.minute}
                        onChange={(e) => {
                          setJalaliDraft((d) => ({
                            ...d,
                            minute: e.target.value,
                          }));
                          setNotice(null);
                        }}
                        className="font-telemetry min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-2.5 text-center text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
                      />
                    </label>
                  </div>

                  {resolvedExamIso && (
                    <p className="text-xs text-desk-muted">
                      {t.lessons.gregorianMode}:{' '}
                      <span className="font-telemetry text-desk-ink">
                        {formatGregorianDate(resolvedExamIso, {
                          withTime: true,
                          withYear: true,
                        })}
                      </span>
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="pressable inline-flex min-h-10 items-center gap-2 rounded-full bg-accent px-5 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.app.save}</span>
              </button>
              {notice && (
                <span className="flex items-center gap-1 text-xs font-medium text-accent">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  {notice}
                </span>
              )}
              {error && (
                <span
                  role="alert"
                  className="flex items-center gap-1.5 text-xs text-rose-300"
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {error}
                </span>
              )}
            </div>
          </form>

          {/* Subjects CRUD */}
          <div className="space-y-3 border-t border-desk-line pt-4">
            <h3 className="text-xs font-semibold text-desk-muted">
              سرفصل‌ها و تعداد صفحه
            </h3>

            <div className="space-y-2">
              {subjects.map((subject) => (
                <SubjectEditorRow
                  key={subject.id}
                  subject={subject}
                  onChanged={onChanged}
                />
              ))}
              {subjects.length === 0 && (
                <p className="rounded-xl border border-dashed border-desk-line-strong bg-desk-bg/40 px-4 py-3 text-xs text-desk-muted">
                  {t.lessons.emptySubjects}
                </p>
              )}
            </div>

            <form
              onSubmit={(e) => void handleAddSubject(e)}
              className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center"
            >
              <input
                type="text"
                dir="auto"
                placeholder={t.lessons.subjectTitle}
                value={newSubjectTitle}
                onChange={(e) => {
                  setNewSubjectTitle(e.target.value);
                  setSubjectError(null);
                }}
                className="min-h-10 w-full min-w-0 flex-1 rounded-xl border border-dashed border-desk-line-strong bg-desk-bg/50 px-3 text-sm text-desk-ink placeholder:text-desk-muted transition-colors focus:border-solid focus:border-accent focus:outline-none sm:max-w-md"
              />
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  aria-label={t.lessons.totalPages}
                  placeholder="20"
                  value={newSubjectPages}
                  onChange={(e) => {
                    setNewSubjectPages(e.target.value);
                    setSubjectError(null);
                  }}
                  className="font-telemetry min-h-10 w-20 rounded-xl border border-dashed border-desk-line-strong bg-desk-bg/50 px-2.5 text-center text-sm text-desk-ink transition-colors focus:border-solid focus:border-accent focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={addingSubject}
                  className="pressable inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-4 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-accent-ink disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.lessons.addSubject}</span>
                </button>
              </div>
            </form>
            {subjectError && (
              <p role="alert" className="text-xs text-rose-300">
                {subjectError}
              </p>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

export function AdminPanelPage() {
  const { t } = useSettings();
  const { profile } = useAuth();
  const { lessons, subjectsByLesson, refreshLessons } = useStudyLive();

  const [newCode, setNewCode] = useState('');
  const [showInvite, setShowInvite] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [rotateNotice, setRotateNotice] = useState<string | null>(null);
  const [rotateError, setRotateError] = useState<string | null>(null);

  const managedLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.is_default === true)
        .sort((a, b) => a.sort_order - b.sort_order || a.code.localeCompare(b.code)),
    [lessons]
  );

  // Strict admin guard: never render admin controls or invite rotation UI for non-admins.
  if (!profile?.is_admin) {
    return (
      <section className="mx-auto flex w-full max-w-lg flex-col items-center justify-center px-4 py-16 text-center">
        <div className="glass-panel w-full space-y-4 rounded-2xl border border-rose-400/35 p-8">
          <span className="mx-auto inline-flex items-center rounded-full border border-rose-400/35 bg-rose-500/10 px-3 py-1 text-xs font-semibold text-desk-ink">
            {t.stamps.accessDenied}
          </span>
          <h1 className="font-display-tight text-2xl font-bold text-desk-ink">
            {t.admin.heading}
          </h1>
          <p className="text-xs leading-relaxed text-desk-muted">
            {t.admin.forbidden}
          </p>
        </div>
      </section>
    );
  }

  const handleRotateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setRotateNotice(null);
    setRotateError(null);
    const parsed = inviteCodeSchema.safeParse(newCode);
    if (!parsed.success) {
      setRotateError(
        parsed.error.issues[0]?.message ??
          'کد دعوت باید بین ۴ تا ۶۴ کاراکتر و بدون فاصله باشد.'
      );
      return;
    }

    setRotating(true);
    try {
      const supabase = requireSupabase();
      const { data, error: rpcError } = await supabase.rpc(
        'admin_rotate_invite_code',
        { p_new_code: parsed.data }
      );
      if (rpcError) throw rpcError;
      const stamped = data?.updated_at
        ? ` (${formatExamDate(data.updated_at, 'fa', { withTime: true })})`
        : '';
      setRotateNotice(`${t.admin.inviteRotatedNotice}${stamped}`);
      setNewCode('');
      setShowInvite(false);
    } catch (err) {
      setRotateError(mapAdminError(err));
    } finally {
      setRotating(false);
    }
  };

  return (
    <section className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6">
      <header className="glass-panel space-y-1.5 rounded-2xl px-5 py-4 sm:px-6">
        <h1 className="font-display-tight text-2xl font-bold text-desk-ink sm:text-3xl">
          {t.admin.heading}
        </h1>
        <p className="text-xs text-desk-muted">{t.admin.subtitle}</p>
      </header>

      {/* Invite Code Rotation */}
      <div className="glass-panel space-y-4 rounded-2xl p-5 sm:p-6">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-desk-ink">
            <KeyRound className="h-4 w-4 text-accent" aria-hidden="true" />
            <span>{t.admin.inviteSection}</span>
          </h2>
          <p className="text-xs text-desk-muted">
            کد دعوت فقط هنگام ثبت‌نام اعضای جدید بررسی می‌شود. تغییر کد، بقیه را خارج نمی‌کند.
          </p>
        </div>

        <form
          onSubmit={(e) => void handleRotateInvite(e)}
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <label className="block w-full max-w-md space-y-1.5">
            <span className="text-xs font-medium text-desk-muted">
              {t.admin.newInviteCode}
            </span>
            <div dir="ltr" className="relative">
              <input
                type={showInvite ? 'text' : 'password'}
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                placeholder="INVITE-CODE-2026"
                value={newCode}
                onChange={(e) => {
                  setNewCode(e.target.value);
                  setRotateNotice(null);
                  setRotateError(null);
                }}
                maxLength={INVITE_CODE_MAX_LENGTH}
                className="font-telemetry min-h-11 w-full rounded-xl border border-desk-line bg-desk-bg/65 ps-3.5 pe-11 text-sm uppercase text-desk-ink placeholder:text-desk-muted transition-colors focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                disabled={rotating}
                aria-label={showInvite ? 'مخفی کردن کد دعوت' : 'نمایش کد دعوت'}
                aria-pressed={showInvite}
                onClick={() => setShowInvite((prev) => !prev)}
                className="pressable absolute inset-y-0 end-1 my-auto flex h-9 w-9 items-center justify-center rounded-lg text-desk-muted transition-colors hover:text-desk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
              >
                {showInvite ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </label>
          <button
            type="submit"
            disabled={rotating}
            className="pressable inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-5 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.admin.rotateInviteBtn}</span>
          </button>
        </form>

        {rotateNotice && (
          <p className="flex items-start gap-2 rounded-xl border border-accent/35 bg-accent-soft px-3.5 py-2.5 text-xs font-medium text-accent">
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{rotateNotice}</span>
          </p>
        )}
        {rotateError && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-desk-ink"
          >
            <AlertTriangle
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300"
              aria-hidden="true"
            />
            <span className="break-words">{rotateError}</span>
          </p>
        )}
      </div>

      {/* Default Core Lessons */}
      <div className="space-y-3">
        <div className="space-y-1 px-1">
          <h2 className="text-sm font-semibold text-desk-ink">
            {t.admin.defaultLessonsSection}
          </h2>
          <p className="text-xs text-desk-muted">{t.admin.sharedNote}</p>
        </div>

        {managedLessons.length === 0 ? (
          <div className="glass-panel rounded-2xl px-5 py-8 text-center text-xs text-desk-muted">
            {t.lessons.emptyLessons}
          </div>
        ) : (
          <div className="space-y-3">
            {managedLessons.map((lesson) => (
              <AdminLessonCard
                key={lesson.id}
                lesson={lesson}
                subjects={subjectsByLesson[lesson.id] ?? []}
                onChanged={refreshLessons}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
