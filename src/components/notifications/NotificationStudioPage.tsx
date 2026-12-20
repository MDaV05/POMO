import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Check,
  RotateCcw,
  Save,
} from 'lucide-react';
import { CustomRuleEditorCard } from '@/components/notifications/CustomRuleEditorCard';
import { NotificationTriggerCard } from '@/components/notifications/NotificationTriggerCard';
import { BrowserNotificationToggle } from '@/components/social/BrowserNotificationToggle';
import { useAuth } from '@/contexts/AuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import {
  ROAST_TRIGGER_KINDS,
  createDefaultNotificationPrefs,
  validateNotificationPrefs,
  type NotificationPrefs,
} from '@/lib/notificationPrefs';
import type { RoastCandidate } from '@/lib/roastEngine';
import type { HostilityMode } from '@/types/database';

export function NotificationStudioPage() {
  const { t } = useSettings();
  const { profile, updateProfile } = useAuth();
  const {
    lessons,
    subjectsByLesson,
    progressBySubject,
    notificationPrefs,
    notificationPrefsLoading,
    notificationPrefsError,
    saveNotificationPrefs,
    testNotificationBanner,
  } = useStudyLive();

  const [draft, setDraft] = useState<NotificationPrefs>(notificationPrefs);
  const [saving, setSaving] = useState(false);
  const [muteSaving, setMuteSaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(notificationPrefs),
    [draft, notificationPrefs]
  );

  // Sync incoming Realtime updates from another device only when there are no local edits.
  useEffect(() => {
    if (!isDirty) {
      setDraft(notificationPrefs);
    }
  }, [notificationPrefs, isDirty]);

  const hostilityMode: HostilityMode =
    profile?.hostility_mode ?? 'passive_aggressive';
  const alertsMuted = Boolean(profile?.alerts_muted);

  const handleSave = async () => {
    setLocalError(null);
    setSavedNotice(false);
    const cleanedDraft: NotificationPrefs = {
      ...draft,
      triggers: Object.fromEntries(
        Object.entries(draft.triggers).map(([kind, pref]) => [
          kind,
          {
            ...pref,
            customMessages: pref.customMessages
              .map((msg) => msg.trim())
              .filter((msg) => msg.length > 0),
          },
        ])
      ) as NotificationPrefs['triggers'],
    };
    const validated = validateNotificationPrefs(cleanedDraft);
    if (!validated.ok) {
      setLocalError(t.notifStudio.validationError);
      return;
    }
    setSaving(true);
    const { error } = await saveNotificationPrefs(validated.data);
    setSaving(false);
    if (error) {
      setLocalError(error);
      return;
    }
    setDraft(validated.data);
    setSavedNotice(true);
    setConfirmReset(false);
  };

  const handleResetAll = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setDraft(createDefaultNotificationPrefs());
    setConfirmReset(false);
    setSavedNotice(false);
    setLocalError(null);
  };

  const handleToggleMute = async () => {
    if (!profile || muteSaving) return;
    setMuteSaving(true);
    setLocalError(null);
    const { error } = await updateProfile({ alerts_muted: !alertsMuted });
    setMuteSaving(false);
    if (error) {
      setLocalError(error);
    }
  };

  const handleTest = (candidate: RoastCandidate) => {
    setLocalError(null);
    const { error } = testNotificationBanner(candidate);
    if (error) {
      setLocalError(error);
    }
  };

  const activeError = localError || notificationPrefsError;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6 sm:px-6">
      {/* Header */}
      <header className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4 sm:px-6">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display-tight text-2xl font-bold text-desk-ink sm:text-3xl">
              {t.notifStudio.heading}
            </h1>
            {isDirty && (
              <span className="inline-flex items-center rounded-full border border-accent/35 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                {t.notifStudio.unsavedBadge}
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed text-desk-muted">
            {t.notifStudio.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={saving || notificationPrefsLoading}
            onClick={handleResetAll}
            className={`pressable inline-flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-xs font-medium transition-colors disabled:opacity-50 ${
              confirmReset
                ? 'border-rose-400/50 bg-rose-500/15 text-desk-ink'
                : 'border-desk-line-strong bg-desk-elevated/80 text-desk-muted hover:border-accent/40 hover:text-desk-ink'
            }`}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>
              {confirmReset
                ? t.notifStudio.confirmResetAll
                : t.notifStudio.resetAllBtn}
            </span>
          </button>

          <button
            type="button"
            disabled={saving || notificationPrefsLoading || !isDirty}
            onClick={() => void handleSave()}
            className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full bg-accent px-5 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            <Save className="size-3.5" aria-hidden="true" />
            <span>{saving ? t.notifStudio.savingBtn : t.notifStudio.saveBtn}</span>
          </button>
        </div>
      </header>

      {activeError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-400/35 bg-rose-500/10 p-4 text-xs text-desk-ink"
        >
          <AlertTriangle
            className="mt-0.5 size-4 shrink-0 text-rose-300"
            aria-hidden="true"
          />
          <span className="break-words">{activeError}</span>
        </div>
      )}

      {savedNotice && !isDirty && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-accent/35 bg-accent-soft px-4 py-3 text-xs font-semibold text-accent"
        >
          <Check className="size-4 shrink-0" aria-hidden="true" />
          <span>{t.notifStudio.savedNotice}</span>
        </div>
      )}

      {/* Global delivery & timing */}
      <section className="glass-panel divide-y divide-desk-line overflow-hidden rounded-2xl">
        <div className="bg-desk-elevated/45 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-desk-ink">
            {t.notifStudio.globalSection}
          </h2>
        </div>

        <div className="flex items-center justify-between gap-3 p-5">
          <p className="text-xs font-semibold text-desk-ink">
            {t.profile.alertsMutedLabel}
          </p>
          <button
            type="button"
            role="switch"
            aria-checked={alertsMuted}
            disabled={muteSaving}
            onClick={() => void handleToggleMute()}
            className={`pressable inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-xs font-semibold transition-colors disabled:opacity-50 ${
              alertsMuted
                ? 'border-desk-line bg-desk-elevated text-desk-muted hover:border-desk-line-strong hover:text-desk-ink'
                : 'border-accent bg-accent text-accent-ink'
            }`}
          >
            {alertsMuted ? (
              <BellOff className="size-4" aria-hidden="true" />
            ) : (
              <Bell className="size-4" aria-hidden="true" />
            )}
            <span>{alertsMuted ? t.profile.mutedBadge : t.stamps.live}</span>
          </button>
        </div>

        <BrowserNotificationToggle />

        <div className="flex items-center justify-between gap-3 p-5">
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-semibold text-desk-ink">
              {t.notifStudio.suppressStudyingLabel}
            </p>
            <p className="text-xs text-desk-muted">
              {t.notifStudio.suppressStudyingHint}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={draft.suppressWhileStudying}
            onClick={() => {
              setSavedNotice(false);
              setDraft({
                ...draft,
                suppressWhileStudying: !draft.suppressWhileStudying,
              });
            }}
            className={`pressable min-h-10 shrink-0 rounded-full border px-4 text-xs font-semibold transition-colors ${
              draft.suppressWhileStudying
                ? 'border-accent bg-accent text-accent-ink'
                : 'border-desk-line bg-desk-elevated text-desk-muted hover:border-desk-line-strong hover:text-desk-ink'
            }`}
          >
            {draft.suppressWhileStudying
              ? t.notifStudio.enabledLabel
              : t.notifStudio.disabledBadge}
          </button>
        </div>

        <div className="space-y-3.5 p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-semibold text-desk-ink">
                {t.notifStudio.quietHoursLabel}
              </p>
              <p className="text-xs text-desk-muted">
                {t.notifStudio.quietHoursHint}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.quietHours.enabled}
              onClick={() => {
                setSavedNotice(false);
                setDraft({
                  ...draft,
                  quietHours: {
                    ...draft.quietHours,
                    enabled: !draft.quietHours.enabled,
                  },
                });
              }}
              className={`pressable min-h-10 shrink-0 rounded-full border px-4 text-xs font-semibold transition-colors ${
                draft.quietHours.enabled
                  ? 'border-accent bg-accent text-accent-ink'
                  : 'border-desk-line bg-desk-elevated text-desk-muted hover:border-desk-line-strong hover:text-desk-ink'
              }`}
            >
              {draft.quietHours.enabled
                ? t.notifStudio.enabledLabel
                : t.notifStudio.disabledBadge}
            </button>
          </div>

          {draft.quietHours.enabled && (
            <div className="grid max-w-md grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-desk-muted">
                  {t.notifStudio.quietStart}
                </span>
                <input
                  type="time"
                  value={draft.quietHours.start}
                  onChange={(e) => {
                    setSavedNotice(false);
                    setDraft({
                      ...draft,
                      quietHours: { ...draft.quietHours, start: e.target.value },
                    });
                  }}
                  className="font-telemetry min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-desk-muted">
                  {t.notifStudio.quietEnd}
                </span>
                <input
                  type="time"
                  value={draft.quietHours.end}
                  onChange={(e) => {
                    setSavedNotice(false);
                    setDraft({
                      ...draft,
                      quietHours: { ...draft.quietHours, end: e.target.value },
                    });
                  }}
                  className="font-telemetry min-h-10 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3 text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
                />
              </label>
            </div>
          )}
        </div>
      </section>

      {/* Built-in 5 triggers editor */}
      <section className="space-y-3">
        <div className="space-y-1 px-1">
          <h2 className="text-sm font-semibold text-desk-ink">
            {t.notifStudio.triggersSection}
          </h2>
          <p className="text-xs text-desk-muted">
            {t.notifStudio.triggersHint}
          </p>
        </div>

        <div className="space-y-3">
          {ROAST_TRIGGER_KINDS.map((kind) => (
            <NotificationTriggerCard
              key={kind}
              kind={kind}
              pref={draft.triggers[kind]}
              hostilityMode={hostilityMode}
              onChange={(nextTrigger) => {
                setSavedNotice(false);
                setDraft({
                  ...draft,
                  triggers: {
                    ...draft.triggers,
                    [kind]: nextTrigger,
                  },
                });
              }}
              onTest={handleTest}
            />
          ))}
        </div>
      </section>

      {/* Custom recurring reminder rules */}
      <CustomRuleEditorCard
        rules={draft.customRules}
        lessons={lessons}
        subjectsByLesson={subjectsByLesson}
        progressBySubject={progressBySubject}
        userDisplayName={profile?.display_name}
        onChange={(customRules) => {
          setSavedNotice(false);
          setDraft({ ...draft, customRules });
        }}
        onTest={handleTest}
      />
    </div>
  );
}
