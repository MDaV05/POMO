import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import { formatLocaleNumber } from '@/lib/dates';
import type { RoastTriggerKind } from '@/lib/i18n';
import {
  MAX_COOLDOWN_MINUTES,
  MAX_CUSTOM_MESSAGE_LENGTH,
  MAX_CUSTOM_MESSAGES,
  MIN_COOLDOWN_MINUTES,
  THRESHOLD_SPECS,
  TRIGGER_VARIABLE_TOKENS,
  createDefaultTriggerPreference,
  type NotificationMessageMode,
  type TriggerPreference,
} from '@/lib/notificationPrefs';
import {
  buildTriggerPreviewCandidate,
  type RoastCandidate,
} from '@/lib/roastEngine';
import type { HostilityMode } from '@/types/database';

const MESSAGE_MODES: NotificationMessageMode[] = ['default', 'mix', 'replace'];

export interface NotificationTriggerCardProps {
  kind: RoastTriggerKind;
  pref: TriggerPreference;
  hostilityMode: HostilityMode;
  onChange: (next: TriggerPreference) => void;
  onTest: (candidate: RoastCandidate) => void;
}

export function NotificationTriggerCard({
  kind,
  pref,
  hostilityMode,
  onChange,
  onTest,
}: NotificationTriggerCardProps) {
  const { t } = useSettings();
  const [expanded, setExpanded] = useState(false);
  const [newMessage, setNewMessage] = useState('');
  const [previewSeed, setPreviewSeed] = useState(0);
  const [cooldownDraft, setCooldownDraft] = useState(() =>
    String(pref.cooldownMinutes)
  );
  const thresholdSpec = THRESHOLD_SPECS[kind];
  const [thresholdDraft, setThresholdDraft] = useState(() =>
    thresholdSpec ? String(pref.threshold ?? thresholdSpec.defaultValue) : ''
  );

  useEffect(() => {
    setCooldownDraft(String(pref.cooldownMinutes));
  }, [pref.cooldownMinutes]);

  useEffect(() => {
    if (thresholdSpec) {
      setThresholdDraft(String(pref.threshold ?? thresholdSpec.defaultValue));
    }
  }, [pref.threshold, thresholdSpec]);
  const variableTokens = TRIGGER_VARIABLE_TOKENS[kind];
  const preview = buildTriggerPreviewCandidate(
    kind,
    hostilityMode,
    pref,
    previewSeed
  );

  const thresholdLabel =
    kind === 'calendar_event_due'
      ? t.notifStudio.thresholdCalendar
      : kind === 'exam_behind_pace'
        ? t.notifStudio.thresholdExam
        : kind === 'inactivity_afk'
          ? t.notifStudio.thresholdInactivity
          : null;

  const thresholdUnit =
    kind === 'calendar_event_due'
      ? t.notifStudio.minutesUnit
      : kind === 'exam_behind_pace'
        ? t.notifStudio.daysUnit
        : t.notifStudio.hoursUnit;

  const modeLabels: Record<NotificationMessageMode, string> = {
    default: t.notifStudio.modeDefault,
    mix: t.notifStudio.modeMix,
    replace: t.notifStudio.modeReplace,
  };

  const handleAddMessage = () => {
    const clean = newMessage.trim();
    if (!clean || pref.customMessages.length >= MAX_CUSTOM_MESSAGES) return;
    onChange({
      ...pref,
      customMessages: [
        ...pref.customMessages,
        clean.slice(0, MAX_CUSTOM_MESSAGE_LENGTH),
      ],
      messageMode: pref.messageMode === 'default' ? 'mix' : pref.messageMode,
    });
    setNewMessage('');
  };

  const handleUpdateMessage = (index: number, value: string) => {
    const next = pref.customMessages.slice();
    next[index] = value.slice(0, MAX_CUSTOM_MESSAGE_LENGTH);
    onChange({ ...pref, customMessages: next });
  };

  const handleRemoveMessage = (index: number) => {
    onChange({
      ...pref,
      customMessages: pref.customMessages.filter((_, i) => i !== index),
    });
  };

  const formatTokenInsertion = (current: string, token: string): string =>
    `${current}${current && !current.endsWith(' ') ? ' ' : ''}{${token}}`;

  const canInsertVariable = (token: string): boolean =>
    formatTokenInsertion(newMessage, token).length <= MAX_CUSTOM_MESSAGE_LENGTH;

  const handleInsertVariable = (token: string) => {
    setNewMessage((prev) => {
      const next = formatTokenInsertion(prev, token);
      return next.length <= MAX_CUSTOM_MESSAGE_LENGTH ? next : prev;
    });
  };

  return (
    <article className="glass-panel overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-desk-elevated/35">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-desk-ink">
              {t.notifStudio.triggerNames[kind]}
            </h3>
            {pref.customMessages.length > 0 && (
              <span className="inline-flex items-center rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                {formatLocaleNumber(pref.customMessages.length, 'fa')}
              </span>
            )}
          </div>
          <p className="text-xs text-desk-muted">
            {t.notifStudio.triggerDescs[kind]}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={pref.enabled}
            aria-label={t.notifStudio.triggerNames[kind]}
            onClick={() => onChange({ ...pref, enabled: !pref.enabled })}
            className={`pressable min-h-10 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
              pref.enabled
                ? 'border-accent bg-accent text-accent-ink'
                : 'border-desk-line bg-desk-elevated text-desk-muted hover:border-desk-line-strong hover:text-desk-ink'
            }`}
          >
            {pref.enabled ? t.notifStudio.enabledLabel : t.notifStudio.disabledBadge}
          </button>

          <button
            type="button"
            aria-expanded={expanded}
            aria-label={t.notifStudio.triggerNames[kind]}
            onClick={() => setExpanded((prev) => !prev)}
            className="pressable inline-flex min-h-10 min-w-10 items-center justify-center rounded-full border border-desk-line bg-desk-elevated/80 text-desk-ink transition-colors hover:border-accent/40 hover:bg-accent-soft"
          >
            {expanded ? (
              <ChevronUp className="size-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-5 border-t border-desk-line bg-desk-bg/35 p-5">
          {/* Timing & threshold controls */}
          <div className="grid max-w-md grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-desk-muted">
                {t.notifStudio.cooldownLabel} ({t.notifStudio.minutesUnit})
              </span>
              <input
                type="number"
                min={MIN_COOLDOWN_MINUTES}
                max={MAX_COOLDOWN_MINUTES}
                value={cooldownDraft}
                onChange={(e) => {
                  const raw = e.target.value;
                  setCooldownDraft(raw);
                  if (raw.trim() === '') return;
                  const val = Number.parseInt(raw, 10);
                  if (
                    Number.isFinite(val) &&
                    val >= MIN_COOLDOWN_MINUTES &&
                    val <= MAX_COOLDOWN_MINUTES
                  ) {
                    onChange({ ...pref, cooldownMinutes: val });
                  }
                }}
                onBlur={() => {
                  const val = Number.parseInt(cooldownDraft, 10);
                  const clamped = Number.isFinite(val)
                    ? Math.min(
                        MAX_COOLDOWN_MINUTES,
                        Math.max(MIN_COOLDOWN_MINUTES, val)
                      )
                    : MIN_COOLDOWN_MINUTES;
                  setCooldownDraft(String(clamped));
                  if (clamped !== pref.cooldownMinutes) {
                    onChange({ ...pref, cooldownMinutes: clamped });
                  }
                }}
                className="font-telemetry min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
              />
            </label>

            {thresholdSpec && thresholdLabel && (
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-desk-muted">
                  {thresholdLabel} ({thresholdUnit})
                </span>
                <input
                  type="number"
                  min={thresholdSpec.min}
                  max={thresholdSpec.max}
                  value={thresholdDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setThresholdDraft(raw);
                    if (raw.trim() === '') return;
                    const val = Number.parseInt(raw, 10);
                    if (
                      Number.isFinite(val) &&
                      val >= thresholdSpec.min &&
                      val <= thresholdSpec.max
                    ) {
                      onChange({ ...pref, threshold: val });
                    }
                  }}
                  onBlur={() => {
                    const val = Number.parseInt(thresholdDraft, 10);
                    const clamped = Number.isFinite(val)
                      ? Math.min(
                          thresholdSpec.max,
                          Math.max(thresholdSpec.min, val)
                        )
                      : thresholdSpec.defaultValue;
                    setThresholdDraft(String(clamped));
                    if (clamped !== pref.threshold) {
                      onChange({ ...pref, threshold: clamped });
                    }
                  }}
                  className="font-telemetry min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
                />
              </label>
            )}
          </div>

          {/* Message mode */}
          <div className="space-y-2">
            <p className="text-xs font-medium text-desk-muted">
              {t.notifStudio.modeLabel}
            </p>
            <div
              role="radiogroup"
              aria-label={t.notifStudio.modeLabel}
              className="grid grid-cols-1 gap-1.5 rounded-xl border border-desk-line bg-desk-bg/55 p-1 sm:inline-grid sm:grid-cols-3"
            >
              {MESSAGE_MODES.map((mode) => {
                const selected = pref.messageMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onChange({ ...pref, messageMode: mode })}
                    className={`pressable min-h-10 rounded-lg px-4 text-xs font-semibold transition-colors ${
                      selected
                        ? 'bg-accent text-accent-ink'
                        : 'text-desk-muted hover:bg-desk-elevated/60 hover:text-desk-ink'
                    }`}
                  >
                    {modeLabels[mode]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom message lines */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-desk-ink">
                {t.notifStudio.customMessagesLabel}
              </p>
              <span className="text-xs text-desk-muted">
                {t.notifStudio.messagesLimitHint}
              </span>
            </div>

            {pref.customMessages.length === 0 ? (
              <p className="rounded-xl border border-dashed border-desk-line-strong bg-desk-bg/40 px-4 py-3 text-xs text-desk-muted">
                {t.notifStudio.emptyCustomMessages}
              </p>
            ) : (
              <div className="space-y-2">
                {pref.customMessages.map((msg, idx) => (
                  <div key={`${kind}-msg-${idx}`} className="flex items-start gap-2">
                    <textarea
                      dir="auto"
                      rows={2}
                      maxLength={MAX_CUSTOM_MESSAGE_LENGTH}
                      value={msg}
                      onChange={(e) => handleUpdateMessage(idx, e.target.value)}
                      className="min-w-0 flex-1 rounded-xl border border-desk-line bg-desk-bg/65 px-3 py-2.5 text-xs leading-relaxed text-desk-ink transition-colors focus:border-accent focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label={t.notifStudio.removeMessageBtn}
                      onClick={() => handleRemoveMessage(idx)}
                      className="pressable inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl border border-desk-line bg-desk-elevated/70 text-desk-muted transition-colors hover:border-rose-400/40 hover:bg-rose-500/10 hover:text-rose-200"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Variable insertion chips */}
            <div className="space-y-2">
              <p className="text-xs text-desk-muted">
                {t.notifStudio.varsLabel}
              </p>
              <div className="flex flex-wrap gap-2">
                {variableTokens.map((token) => (
                  <button
                    key={token}
                    type="button"
                    disabled={!canInsertVariable(token)}
                    onClick={() => handleInsertVariable(token)}
                    className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full border border-desk-line bg-desk-elevated/80 px-3 text-xs text-desk-ink transition-colors hover:border-accent/50 hover:bg-accent-soft disabled:opacity-40"
                  >
                    <span>{t.notifStudio.varLabels[token] ?? token}</span>
                    <span className="font-telemetry text-accent">
                      {`\u2066{${token}}\u2069`}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {pref.customMessages.length < MAX_CUSTOM_MESSAGES && (
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  dir="auto"
                  maxLength={MAX_CUSTOM_MESSAGE_LENGTH}
                  placeholder={t.notifStudio.customMessagePlaceholder}
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddMessage();
                    }
                  }}
                  className="min-h-10 min-w-0 flex-1 rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-xs text-desk-ink placeholder:text-desk-muted transition-colors focus:border-accent focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!newMessage.trim()}
                  onClick={handleAddMessage}
                  className="pressable inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-4 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-accent-ink disabled:opacity-40"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>{t.notifStudio.addMessageBtn}</span>
                </button>
              </div>
            )}
          </div>

          {/* Live preview + actions */}
          <div className="space-y-2.5 rounded-xl border border-desk-line-strong/70 bg-desk-elevated/55 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-desk-muted">
                {t.notifStudio.previewLabel}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewSeed((s) => s + 1)}
                  className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full border border-desk-line bg-desk-bg/65 px-3.5 text-xs font-medium text-desk-muted transition-colors hover:border-desk-line-strong hover:text-desk-ink"
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  <span>{t.app.retry}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onTest(preview)}
                  className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90"
                >
                  <Play className="size-3.5" aria-hidden="true" />
                  <span>{t.notifStudio.testBtn}</span>
                </button>
              </div>
            </div>
            <p dir="rtl" className="text-xs leading-relaxed text-desk-ink">
              {preview.message}
            </p>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onChange(createDefaultTriggerPreference(kind))}
              className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full border border-desk-line bg-desk-elevated/70 px-4 text-xs font-medium text-desk-muted transition-colors hover:border-desk-line-strong hover:text-desk-ink"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              <span>{t.notifStudio.resetTriggerBtn}</span>
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
