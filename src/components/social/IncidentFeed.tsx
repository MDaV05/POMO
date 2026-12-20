import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  BellOff,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { BrowserNotificationToggle } from '@/components/social/BrowserNotificationToggle';
import { useAuth } from '@/contexts/AuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import { formatExamDate, formatLocaleNumber } from '@/lib/dates';
import { formatIncidentCopy, type IncidentDescriptor } from '@/lib/i18n';
import type { HostilityMode, IncidentEventType } from '@/types/database';

const HOSTILITY_MODES: HostilityMode[] = [
  'quiet',
  'passive_aggressive',
  'unhinged',
];

function formatRelativeTime(iso: string, now: Date, nowLabel: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '—';
  const diffSec = Math.max(0, Math.floor((now.getTime() - ts) / 1000));
  if (diffSec < 60) return nowLabel;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${formatLocaleNumber(diffMin, 'fa')} دقیقه پیش`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${formatLocaleNumber(diffHours, 'fa')} ساعت پیش`;
  const diffDays = Math.floor(diffHours / 24);
  return `${formatLocaleNumber(diffDays, 'fa')} روز پیش`;
}

function getBadgeClasses(eventType: IncidentEventType): string {
  switch (eventType) {
    case 'session_verified':
    case 'subject_completed':
      return 'inline-flex items-center rounded-full border border-accent/35 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent whitespace-nowrap';
    case 'session_signal_lost':
    case 'inactivity_threat':
      return 'inline-flex items-center rounded-full border border-dashed border-accent/55 bg-desk-elevated px-2.5 py-0.5 text-xs font-semibold text-desk-ink whitespace-nowrap';
    case 'rank_overtaken':
      return 'inline-flex items-center rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-ink whitespace-nowrap';
    case 'solidarity_ping':
    default:
      return 'inline-flex items-center rounded-full border border-desk-line-strong bg-desk-elevated/80 px-2.5 py-0.5 text-xs font-medium text-desk-muted whitespace-nowrap';
  }
}

export interface IncidentFeedProps {
  compact?: boolean;
  limit?: number;
}

export function IncidentFeed({ compact = false, limit }: IncidentFeedProps) {
  const { t, now } = useSettings();
  const { profile, updateProfile } = useAuth();
  const { incidents, profilesById, loading, error, refreshIncidents } =
    useStudyLive();

  const [savingPref, setSavingPref] = useState(false);
  const [prefError, setPrefError] = useState<string | null>(null);

  const hostilityMode: HostilityMode =
    profile?.hostility_mode ?? 'passive_aggressive';
  const alertsMuted = Boolean(profile?.alerts_muted);

  const enriched = useMemo(() => {
    const slice =
      typeof limit === 'number' && limit >= 0
        ? incidents.slice(0, limit)
        : incidents;
    return slice.map((item) => {
      const actor = item.actor_id ? profilesById[item.actor_id] : undefined;
      const target = item.target_id ? profilesById[item.target_id] : undefined;
      const descriptor: IncidentDescriptor = {
        event_type: item.event_type,
        payload: {
          ...item.payload,
          actor_name:
            actor?.display_name ?? item.payload.actor_name ?? actor?.username,
          actor_username: actor?.username ?? item.payload.actor_username,
          target_name:
            target?.display_name ??
            item.payload.target_name ??
            target?.username,
          target_username: target?.username ?? item.payload.target_username,
        },
      };
      return {
        row: item,
        formatted: formatIncidentCopy(descriptor, hostilityMode),
      };
    });
  }, [incidents, profilesById, limit, hostilityMode]);

  const handleHostilityChange = async (mode: HostilityMode) => {
    if (!profile || mode === hostilityMode) return;
    setSavingPref(true);
    setPrefError(null);
    const { error: updateErr } = await updateProfile({ hostility_mode: mode });
    if (updateErr) setPrefError(updateErr);
    setSavingPref(false);
  };

  const handleToggleMute = async () => {
    if (!profile) return;
    setSavingPref(true);
    setPrefError(null);
    const { error: updateErr } = await updateProfile({
      alerts_muted: !alertsMuted,
    });
    if (updateErr) setPrefError(updateErr);
    setSavingPref(false);
  };

  return (
    <section
      className={
        compact
          ? 'flex min-w-0 flex-col bg-transparent'
          : 'mx-auto w-full max-w-4xl space-y-5 px-4 py-6 sm:px-6'
      }
    >
      <header
        className={
          compact
            ? 'flex items-center justify-between gap-2 border-b border-desk-line bg-desk-surface/70 px-3.5 py-3'
            : 'glass-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-4'
        }
      >
        {compact ? (
          <h2 className="text-xs font-semibold text-desk-ink">{t.feed.heading}</h2>
        ) : (
          <h1 className="font-display-tight text-2xl font-bold text-desk-ink sm:text-3xl">
            {t.feed.heading}
          </h1>
        )}

        {!compact && (
          <button
            type="button"
            onClick={() => void refreshIncidents()}
            disabled={loading}
            className="pressable inline-flex min-h-10 items-center gap-2 rounded-full border border-desk-line-strong bg-desk-bg/60 px-4 text-xs font-medium text-desk-ink transition-colors hover:bg-desk-elevated disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{t.feed.refresh}</span>
          </button>
        )}
      </header>

      {/* Hostility Dial & Mute Toggle (full dispatch view only) */}
      {!compact && profile && (
        <div className="glass-panel space-y-4 rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-desk-ink">
                {t.feed.hostilityLabel}
              </p>
              <p className="text-xs text-desk-muted">
                {t.hostilityDesc[hostilityMode]}
              </p>
            </div>

            <button
              type="button"
              disabled={savingPref}
              aria-pressed={alertsMuted}
              onClick={() => void handleToggleMute()}
              className={`pressable inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-xs font-semibold transition-colors disabled:opacity-50 ${
                alertsMuted
                  ? 'border-desk-line-strong bg-desk-bg/60 text-desk-muted hover:text-desk-ink'
                  : 'border-accent/45 bg-accent-soft text-accent hover:bg-accent/25'
              }`}
            >
              {alertsMuted ? (
                <BellOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {alertsMuted ? t.telemetry.unmuteAlerts : t.telemetry.muteAlerts}
              </span>
            </button>
          </div>

          <div
            role="radiogroup"
            aria-label={t.feed.hostilityLabel}
            className="grid grid-cols-1 gap-1.5 rounded-2xl border border-desk-line bg-desk-bg/60 p-1.5 sm:grid-cols-3 sm:rounded-full"
          >
            {HOSTILITY_MODES.map((mode) => {
              const selected = mode === hostilityMode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={savingPref}
                  onClick={() => void handleHostilityChange(mode)}
                  className={`pressable min-h-10 rounded-xl px-4 text-xs font-semibold transition-colors disabled:opacity-50 sm:rounded-full ${
                    selected
                      ? 'bg-accent text-accent-ink'
                      : 'text-desk-muted hover:bg-desk-elevated/60 hover:text-desk-ink'
                  }`}
                >
                  {t.hostility[mode]}
                </button>
              );
            })}
          </div>

          {prefError && (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-accent/35 bg-accent-soft px-3.5 py-2.5 text-xs text-desk-ink"
            >
              <AlertTriangle
                className="h-3.5 w-3.5 shrink-0 text-accent"
                aria-hidden="true"
              />
              <span>{prefError}</span>
            </p>
          )}

          <div className="space-y-3 border-t border-desk-line pt-4">
            <BrowserNotificationToggle compact />
            <div className="flex justify-end">
              <Link
                to="/notifications"
                className="pressable inline-flex min-h-10 items-center gap-2 rounded-full border border-desk-line-strong bg-desk-bg/60 px-4 text-xs font-semibold text-desk-ink transition-colors hover:bg-desk-elevated"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.notifStudio.openStudioBtn}</span>
              </Link>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/40 bg-desk-surface/90 p-4 text-xs sm:text-sm ${
            compact ? 'm-3' : ''
          }`}
        >
          <span className="flex items-center gap-2 text-desk-ink">
            <AlertTriangle
              className="h-4 w-4 shrink-0 text-accent"
              aria-hidden="true"
            />
            <span className="break-words">{error}</span>
          </span>
          <button
            type="button"
            onClick={() => void refreshIncidents()}
            className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.app.retry}</span>
          </button>
        </div>
      )}

      {loading && enriched.length === 0 && !error && (
        <div
          className={compact ? 'space-y-2 p-2.5' : 'space-y-2.5'}
          aria-live="polite"
          aria-busy="true"
        >
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="space-y-2.5 rounded-xl border border-desk-line bg-desk-surface/75 p-4"
            >
              <div className="h-5 w-24 animate-pulse-soft rounded-full bg-desk-elevated" />
              <div className="h-3.5 w-full max-w-md animate-pulse-soft rounded-full bg-desk-elevated" />
            </div>
          ))}
        </div>
      )}

      {enriched.length === 0 && !loading && !error && (
        <div
          className={`rounded-2xl border border-desk-line bg-desk-surface/70 px-4 py-10 text-center text-xs text-desk-muted ${
            compact ? 'm-3' : ''
          }`}
        >
          {t.feed.empty}
        </div>
      )}

      {enriched.length > 0 && (
        <ol className={compact ? 'space-y-2 p-2.5' : 'space-y-2.5'}>
          {enriched.map(({ row, formatted }) => {
            const isSignalLost = row.event_type === 'session_signal_lost';
            const isOvertake = row.event_type === 'rank_overtaken';
            const absoluteTime = formatExamDate(row.created_at, 'fa', {
              withTime: true,
              withYear: true,
            });
            return (
              <li
                key={row.id}
                className={`space-y-2 rounded-xl border bg-desk-surface/80 transition-colors hover:border-desk-line-strong hover:bg-desk-elevated/65 ${
                  compact ? 'px-3 py-2.5' : 'px-4 py-3.5'
                } ${
                  isOvertake || isSignalLost
                    ? 'border-accent/35'
                    : 'border-desk-line'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={getBadgeClasses(row.event_type)}>
                      {formatted.stamp}
                    </span>
                    {isSignalLost && (
                      <span className="inline-flex items-center rounded-full border border-desk-line bg-desk-bg/60 px-2.5 py-0.5 text-xs text-desk-muted whitespace-nowrap">
                        {t.stamps.silent}
                      </span>
                    )}
                  </div>
                  <time
                    dateTime={row.created_at}
                    title={absoluteTime}
                    className="text-xs text-desk-muted"
                  >
                    {formatRelativeTime(row.created_at, now, t.feed.now)}
                  </time>
                </div>
                <p
                  dir="rtl"
                  className={`${
                    compact ? 'text-xs' : 'text-sm'
                  } leading-relaxed text-desk-ink ${
                    isSignalLost || isOvertake ? 'font-semibold' : ''
                  }`}
                >
                  {formatted.message}
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
