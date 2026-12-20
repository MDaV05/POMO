import { useState } from 'react';
import { AlertTriangle, Edit3, Play, Plus, Trash2, X } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import {
  MAX_CUSTOM_RULES,
  MAX_RULE_MESSAGE_LENGTH,
  MAX_RULE_TITLE_LENGTH,
  PERSIAN_WEEKDAY_ORDER,
  TRIGGER_VARIABLE_TOKENS,
  createCustomRuleId,
  parseTimeToMinutes,
  type CustomReminderRule,
} from '@/lib/notificationPrefs';
import {
  buildCustomRulePreviewCandidate,
  type RoastCandidate,
} from '@/lib/roastEngine';
import type {
  LessonRow,
  SubjectProgressRow,
  SubjectRow,
} from '@/types/database';

interface RuleDraft {
  id: string | null;
  enabled: boolean;
  title: string;
  message: string;
  time: string;
  days: number[];
  lessonId: string | null;
}

function emptyDraft(): RuleDraft {
  return {
    id: null,
    enabled: true,
    title: '',
    message: '',
    time: '20:00',
    days: [6, 0, 1, 2, 3], // Sat–Wed default
    lessonId: null,
  };
}

export interface CustomRuleEditorCardProps {
  rules: CustomReminderRule[];
  lessons: LessonRow[];
  subjectsByLesson: Record<string, SubjectRow[]>;
  progressBySubject: Record<string, SubjectProgressRow>;
  userDisplayName?: string;
  onChange: (nextRules: CustomReminderRule[]) => void;
  onTest: (candidate: RoastCandidate) => void;
}

export function CustomRuleEditorCard({
  rules,
  lessons,
  subjectsByLesson,
  progressBySubject,
  userDisplayName,
  onChange,
  onTest,
}: CustomRuleEditorCardProps) {
  const { t } = useSettings();
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const openCreate = () => {
    if (rules.length >= MAX_CUSTOM_RULES) return;
    setFormError(null);
    setDraft(emptyDraft());
  };

  const openEdit = (rule: CustomReminderRule) => {
    setFormError(null);
    setDraft({
      id: rule.id,
      enabled: rule.enabled,
      title: rule.title,
      message: rule.message,
      time: rule.time,
      days: [...rule.days],
      lessonId: rule.lessonId,
    });
  };

  const toggleDay = (day: number) => {
    if (!draft) return;
    const exists = draft.days.includes(day);
    const nextDays = exists
      ? draft.days.filter((d) => d !== day)
      : [...draft.days, day];
    setDraft({ ...draft, days: nextDays });
  };

  const formatTokenInsertion = (current: string, token: string): string =>
    `${current}${current && !current.endsWith(' ') ? ' ' : ''}{${token}}`;

  const canInsertVar = (token: string): boolean =>
    Boolean(
      draft &&
        formatTokenInsertion(draft.message, token).length <=
          MAX_RULE_MESSAGE_LENGTH
    );

  const insertVar = (token: string) => {
    if (!draft) return;
    const nextMessage = formatTokenInsertion(draft.message, token);
    if (nextMessage.length > MAX_RULE_MESSAGE_LENGTH) return;
    setDraft({
      ...draft,
      message: nextMessage,
    });
  };

  const handleCommitDraft = () => {
    if (!draft) return;
    const title = draft.title.trim();
    const message = draft.message.trim();
    const validTime = parseTimeToMinutes(draft.time) !== null;
    if (!title || !message || !validTime || draft.days.length === 0) {
      setFormError(t.notifStudio.ruleValidationError);
      return;
    }

    const nextRule: CustomReminderRule = {
      id: draft.id ?? createCustomRuleId(),
      enabled: draft.enabled,
      title: title.slice(0, MAX_RULE_TITLE_LENGTH),
      message: message.slice(0, MAX_RULE_MESSAGE_LENGTH),
      time: draft.time.trim(),
      days: Array.from(new Set(draft.days)).sort((a, b) => a - b),
      lessonId: draft.lessonId,
    };

    if (draft.id) {
      onChange(rules.map((r) => (r.id === draft.id ? nextRule : r)));
    } else {
      onChange([...rules, nextRule]);
    }
    setDraft(null);
    setFormError(null);
  };

  const handleToggleRule = (id: string) => {
    onChange(
      rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
    );
  };

  const handleDeleteRule = (id: string) => {
    onChange(rules.filter((r) => r.id !== id));
    if (draft?.id === id) {
      setDraft(null);
    }
  };

  const handleTestRule = (rule: CustomReminderRule) => {
    const candidate = buildCustomRulePreviewCandidate(
      rule,
      lessons,
      subjectsByLesson,
      progressBySubject,
      userDisplayName
    );
    onTest(candidate);
  };

  return (
    <section className="glass-panel space-y-4 rounded-2xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-desk-ink">
            {t.notifStudio.customRulesSection}
          </h2>
          <p className="text-xs text-desk-muted">
            {t.notifStudio.customRulesHint}
          </p>
        </div>
        <button
          type="button"
          disabled={rules.length >= MAX_CUSTOM_RULES}
          onClick={openCreate}
          className="pressable inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          <span>{t.notifStudio.addRuleBtn}</span>
        </button>
      </div>

      {draft && (
        <div className="space-y-4 rounded-2xl border border-accent/30 bg-desk-elevated/55 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-desk-ink">
              {draft.id ? t.notifStudio.editRuleTitle : t.notifStudio.newRuleTitle}
            </h3>
            <button
              type="button"
              aria-label={t.app.close}
              onClick={() => {
                setDraft(null);
                setFormError(null);
              }}
              className="pressable inline-flex min-h-10 min-w-10 items-center justify-center rounded-full border border-desk-line bg-desk-bg/65 text-desk-muted transition-colors hover:border-desk-line-strong hover:text-desk-ink"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_9.5rem]">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-desk-muted">
                {t.notifStudio.ruleTitleLabel}
              </span>
              <input
                type="text"
                dir="auto"
                maxLength={MAX_RULE_TITLE_LENGTH}
                placeholder={t.notifStudio.ruleTitlePlaceholder}
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className="min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-xs text-desk-ink placeholder:text-desk-muted transition-colors focus:border-accent focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-desk-muted">
                {t.notifStudio.ruleTimeLabel}
              </span>
              <input
                type="time"
                value={draft.time}
                onChange={(e) => setDraft({ ...draft, time: e.target.value })}
                className="font-telemetry min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-desk-muted">
              {t.notifStudio.ruleDaysLabel}
            </span>
            <div className="grid grid-cols-7 gap-1.5">
              {PERSIAN_WEEKDAY_ORDER.map((day) => {
                const selected = draft.days.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleDay(day)}
                    className={`pressable min-h-10 rounded-xl border text-xs font-semibold transition-colors ${
                      selected
                        ? 'border-accent bg-accent text-accent-ink'
                        : 'border-desk-line bg-desk-bg/55 text-desk-muted hover:border-desk-line-strong hover:text-desk-ink'
                    }`}
                  >
                    {t.notifStudio.weekdayShort[String(day)]}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block max-w-md space-y-1.5">
            <span className="text-xs font-medium text-desk-muted">
              {t.notifStudio.ruleLessonLabel}
            </span>
            <select
              value={draft.lessonId ?? ''}
              onChange={(e) =>
                setDraft({ ...draft, lessonId: e.target.value || null })
              }
              className="min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-xs text-desk-ink transition-colors focus:border-accent focus:outline-none"
            >
              <option value="">{t.calendar.noLesson}</option>
              {lessons.map((lesson) => (
                <option key={lesson.id} value={lesson.id}>
                  {lesson.title || lesson.code}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-desk-muted">
              {t.notifStudio.ruleMessageLabel}
            </span>
            <textarea
              dir="auto"
              rows={2}
              maxLength={MAX_RULE_MESSAGE_LENGTH}
              placeholder={t.notifStudio.ruleMessagePlaceholder}
              value={draft.message}
              onChange={(e) => setDraft({ ...draft, message: e.target.value })}
              className="w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 py-2.5 text-xs leading-relaxed text-desk-ink placeholder:text-desk-muted transition-colors focus:border-accent focus:outline-none"
            />
          </label>

          <div className="flex flex-wrap gap-2">
            {TRIGGER_VARIABLE_TOKENS.custom_rule.map((token) => (
              <button
                key={token}
                type="button"
                disabled={!canInsertVar(token)}
                onClick={() => insertVar(token)}
                className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full border border-desk-line bg-desk-bg/65 px-3 text-xs text-desk-ink transition-colors hover:border-accent/50 hover:bg-accent-soft disabled:opacity-40"
              >
                <span>{t.notifStudio.varLabels[token] ?? token}</span>
                <span className="font-telemetry text-accent">
                  {`\u2066{${token}}\u2069`}
                </span>
              </button>
            ))}
          </div>

          {formError && (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-desk-ink"
            >
              <AlertTriangle
                className="size-3.5 shrink-0 text-rose-300"
                aria-hidden="true"
              />
              <span>{formError}</span>
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setFormError(null);
              }}
              className="pressable min-h-10 rounded-full border border-desk-line-strong bg-desk-bg/65 px-4 text-xs font-medium text-desk-muted transition-colors hover:text-desk-ink"
            >
              {t.app.cancel}
            </button>
            <button
              type="button"
              onClick={handleCommitDraft}
              className="pressable min-h-10 rounded-full bg-accent px-5 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90"
            >
              {t.app.confirm}
            </button>
          </div>
        </div>
      )}

      {rules.length === 0 && !draft ? (
        <p className="rounded-xl border border-dashed border-desk-line-strong bg-desk-bg/40 px-4 py-8 text-center text-xs text-desk-muted">
          {t.notifStudio.noRules}
        </p>
      ) : (
        <ul className="space-y-2.5">
          {rules.map((rule) => {
            const lesson = rule.lessonId
              ? lessons.find((l) => l.id === rule.lessonId)
              : null;
            const daysText = PERSIAN_WEEKDAY_ORDER.filter((d) =>
              rule.days.includes(d)
            )
              .map((d) => t.notifStudio.weekdayShort[String(d)])
              .join('، ');
            return (
              <li
                key={rule.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-desk-line bg-desk-bg/50 px-4 py-3.5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-telemetry inline-flex items-center rounded-full border border-accent/25 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                      {rule.time}
                    </span>
                    <span className="text-sm font-semibold text-desk-ink">
                      {rule.title}
                    </span>
                    {lesson && (
                      <span className="inline-flex items-center rounded-full border border-desk-line bg-desk-elevated px-2.5 py-0.5 text-xs text-desk-muted">
                        {lesson.code || lesson.title}
                      </span>
                    )}
                  </div>
                  <p dir="rtl" className="text-xs leading-relaxed text-desk-muted">
                    {rule.message}
                  </p>
                  <p className="text-xs text-desk-muted">{daysText}</p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={rule.enabled}
                    onClick={() => handleToggleRule(rule.id)}
                    className={`pressable min-h-10 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                      rule.enabled
                        ? 'border-accent bg-accent text-accent-ink'
                        : 'border-desk-line bg-desk-elevated text-desk-muted hover:border-desk-line-strong hover:text-desk-ink'
                    }`}
                  >
                    {rule.enabled
                      ? t.notifStudio.enabledLabel
                      : t.notifStudio.disabledBadge}
                  </button>
                  <button
                    type="button"
                    aria-label={t.notifStudio.testBtn}
                    onClick={() => handleTestRule(rule)}
                    className="pressable inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border border-desk-line bg-desk-elevated/70 text-desk-ink transition-colors hover:border-accent/45 hover:bg-accent-soft"
                  >
                    <Play className="size-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={t.app.edit}
                    onClick={() => openEdit(rule)}
                    className="pressable inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border border-desk-line bg-desk-elevated/70 text-desk-ink transition-colors hover:border-accent/45 hover:bg-accent-soft"
                  >
                    <Edit3 className="size-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={t.notifStudio.deleteRuleBtn}
                    onClick={() => handleDeleteRule(rule.id)}
                    className="pressable inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border border-desk-line bg-desk-elevated/70 text-desk-muted transition-colors hover:border-rose-400/40 hover:bg-rose-500/10 hover:text-rose-200"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
