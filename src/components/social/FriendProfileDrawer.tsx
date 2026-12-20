import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  Flame,
  Moon,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import {
  formatDurationMinutes,
  formatExamDate,
  formatLocaleNumber,
} from '@/lib/dates';
import { sanitizeAvatarUrl } from '@/lib/dither';
import { formatSupabaseError, requireSupabase } from '@/lib/supabase';
import { getNightTitle } from '@/lib/timeAtmosphere';
import type {
  NightTitleKey,
  ProfileRow,
  ProfileTelemetryResult,
} from '@/types/database';

/* -------------------------------------------------------------------------- */
/*                     Shared Atmospheric Telemetry Primitives                */
/* -------------------------------------------------------------------------- */

export interface AvatarPortraitProps {
  src: string | null | undefined;
  displayName: string;
  username: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  allowLocalBlob?: boolean;
}

const AVATAR_SIZE_CLASSES: Record<
  NonNullable<AvatarPortraitProps['size']>,
  string
> = {
  xs: 'h-8 w-8 text-xs',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-16 w-16 text-xl',
  xl: 'h-24 w-24 text-2xl',
};

function resolveAvatarSrc(
  src: string | null | undefined,
  allowLocalBlob: boolean
): string | null {
  if (!src) return null;
  if (allowLocalBlob && src.startsWith('blob:')) {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : '';
    if (origin && src.startsWith(`blob:${origin}/`)) {
      return src;
    }
    return null;
  }
  return sanitizeAvatarUrl(src);
}

export function AvatarPortrait({
  src,
  displayName,
  username,
  size = 'md',
  className = '',
  allowLocalBlob = false,
}: AvatarPortraitProps) {
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  const safeSrc = resolveAvatarSrc(src, allowLocalBlob);
  const showImage = Boolean(safeSrc && safeSrc !== brokenSrc);
  const trimmed = displayName.trim() || username.trim() || '؟';
  const monogram = Array.from(trimmed)[0]?.toUpperCase() ?? '؟';

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-full border border-desk-line-strong bg-desk-elevated ${AVATAR_SIZE_CLASSES[size]} ${className}`}
    >
      {showImage ? (
        <img
          src={safeSrc ?? undefined}
          alt={trimmed}
          referrerPolicy="no-referrer"
          onError={() => setBrokenSrc(safeSrc)}
          className="avatar-noir h-full w-full object-cover"
          loading="lazy"
        />
      ) : (
        <span
          className="flex h-full w-full items-center justify-center font-semibold text-desk-ink select-none"
          aria-hidden="true"
        >
          {monogram}
        </span>
      )}
    </div>
  );
}

const NIGHT_TITLE_ICONS: Record<NightTitleKey, typeof Sun> = {
  daywalker: Sun,
  night_owl: Moon,
  insomniac: Flame,
  phantom_4am: Eye,
};

export function NightTitleBadge({
  graveyardRatio,
  totalMinutes,
  label,
}: {
  graveyardRatio: number;
  totalMinutes: number;
  label: string;
}) {
  const key = getNightTitle(graveyardRatio, totalMinutes);
  const Icon = NIGHT_TITLE_ICONS[key];
  const isRare = key === 'phantom_4am' || key === 'insomniac';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
        isRare
          ? 'border-accent/40 bg-accent-soft text-accent'
          : 'border-desk-line-strong bg-desk-elevated/80 text-desk-ink'
      }`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

/**
 * Atmospheric 24-hour focus histogram.
 * Graveyard window (00:00–04:59) renders in scene accent (`var(--accent)`);
 * daytime/evening hours render in muted ink (`var(--ink-muted)`).
 */
export function ActivityStrip24h({
  histogram,
  caption,
}: {
  histogram: number[];
  caption: string;
}) {
  const bins = Array.from({ length: 24 }, (_, hour) => {
    const raw = histogram[hour] ?? 0;
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  });
  const maxMinutes = Math.max(1, ...bins);
  const hasAny = bins.some((v) => v > 0);
  const width = 288;
  const barStep = width / 24;
  const barWidth = 8;
  const chartHeight = 64;
  const labelTicks = [0, 4, 8, 12, 16, 20, 23];

  return (
    <figure className="space-y-2.5">
      <figcaption className="flex items-center justify-between gap-2 text-xs text-desk-muted">
        <span>{caption}</span>
        <span className="font-telemetry rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">
          00–04:59
        </span>
      </figcaption>

      <div className="rounded-2xl border border-desk-line bg-desk-bg/60 p-3.5">
        <div dir="ltr">
          <svg
            viewBox={`0 0 ${width} ${chartHeight + 8}`}
            className="block h-20 w-full overflow-visible"
            role="img"
            aria-label={caption}
          >
            {/* Dashed graveyard bracket frame for hours 0..4 */}
            <rect
              x={0}
              y={0}
              width={barStep * 5 - 1}
              height={chartHeight + 1}
              rx={6}
              fill="var(--accent-soft)"
              fillOpacity={0.35}
              stroke="var(--accent)"
              strokeOpacity={0.45}
              strokeWidth={1}
              strokeDasharray="2 2"
            />
            <line
              x1={0}
              y1={chartHeight + 1}
              x2={width}
              y2={chartHeight + 1}
              stroke="var(--line)"
              strokeWidth={1}
            />
            {bins.map((mins, hour) => {
              const isGraveyard = hour >= 0 && hour <= 4;
              const h =
                mins > 0
                  ? Math.max(4, Math.round((mins / maxMinutes) * (chartHeight - 6)))
                  : 2;
              const x = hour * barStep + (barStep - barWidth) / 2;
              const y = chartHeight - h;
              const fill =
                mins === 0
                  ? 'var(--line)'
                  : isGraveyard
                    ? 'var(--accent)'
                    : 'var(--ink-muted)';
              const fillOpacity = mins > 0 && !isGraveyard ? 0.55 : 1;
              const hourLabel = `${String(hour).padStart(2, '0')}:00`;
              return (
                <rect
                  key={hour}
                  x={x}
                  y={y}
                  width={barWidth}
                  height={h}
                  rx={3}
                  fill={fill}
                  fillOpacity={fillOpacity}
                >
                  <title>
                    {hourLabel} — {formatDurationMinutes(mins)}
                  </title>
                </rect>
              );
            })}
          </svg>

          <div className="font-telemetry mt-2 flex items-center justify-between text-xs text-desk-muted">
            {labelTicks.map((h) => (
              <span key={h} className={h <= 4 ? 'text-accent' : undefined}>
                {String(h).padStart(2, '0')}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-desk-line pt-2.5 text-xs text-desk-muted">
          <div className="flex items-center gap-3.5" dir="ltr">
            <span className="inline-flex items-center gap-1.5 text-accent">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full bg-accent"
                aria-hidden="true"
              />
              <span className="font-telemetry">00–04</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full bg-desk-muted/60"
                aria-hidden="true"
              />
              <span className="font-telemetry">05–23</span>
            </span>
          </div>
          {!hasAny && <span>{formatLocaleNumber(0, 'fa')} دقیقه ثبت‌شده</span>}
        </div>
      </div>
    </figure>
  );
}

export function TelemetryStatsGrid({
  telemetry,
  labels,
}: {
  telemetry: ProfileTelemetryResult;
  labels: {
    graveyardRatio: string;
    totalVerified: string;
    streakDays: string;
    afkCount: string;
  };
}) {
  const ratioValue = Math.max(
    0,
    Math.min(100, Number.isFinite(telemetry.graveyard_ratio) ? telemetry.graveyard_ratio : 0)
  );
  const ratioDisplay = `${Number(ratioValue.toFixed(1))}%`;

  return (
    <dl className="grid grid-cols-2 gap-3">
      <div className="rounded-xl border border-desk-line bg-desk-surface/85 p-3.5">
        <dt className="text-xs text-desk-muted">{labels.graveyardRatio}</dt>
        <dd
          className={`font-display-timer mt-1.5 text-2xl font-semibold ${
            ratioValue > 0 ? 'text-accent' : 'text-desk-ink'
          }`}
        >
          {ratioDisplay}
        </dd>
      </div>
      <div className="rounded-xl border border-desk-line bg-desk-surface/85 p-3.5">
        <dt className="text-xs text-desk-muted">{labels.totalVerified}</dt>
        <dd
          dir="rtl"
          className="mt-1.5 text-2xl font-semibold leading-snug tabular-nums text-desk-ink"
        >
          {formatDurationMinutes(telemetry.total_minutes)}
        </dd>
      </div>
      <div className="rounded-xl border border-desk-line bg-desk-surface/85 p-3.5">
        <dt className="text-xs text-desk-muted">{labels.streakDays}</dt>
        <dd className="font-display-timer mt-1.5 text-2xl font-semibold text-desk-ink">
          {telemetry.streak_days}
        </dd>
      </div>
      <div className="rounded-xl border border-desk-line bg-desk-surface/85 p-3.5">
        <dt className="text-xs text-desk-muted">{labels.afkCount}</dt>
        <dd
          className={`font-display-timer mt-1.5 text-2xl font-semibold ${
            telemetry.afk_count > 0 ? 'text-desk-ink' : 'text-desk-muted'
          }`}
        >
          {telemetry.afk_count}
        </dd>
      </div>
    </dl>
  );
}

/* -------------------------------------------------------------------------- */
/*                            Friend Profile Drawer                           */
/* -------------------------------------------------------------------------- */

export interface FriendProfileDrawerProps {
  profile: ProfileRow | null;
  open: boolean;
  onClose: () => void;
}

export function FriendProfileDrawer({
  profile,
  open,
  onClose,
}: FriendProfileDrawerProps) {
  const { t } = useSettings();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const [telemetry, setTelemetry] = useState<ProfileTelemetryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTelemetry = useCallback(async (userId: string) => {
    setLoading(true);
    setError(null);
    try {
      const supabase = requireSupabase();
      const { data, error: rpcError } = await supabase.rpc(
        'get_profile_telemetry',
        { p_target_user_id: userId }
      );
      if (rpcError) throw rpcError;
      if (!data) throw new Error(t.err.unknown);
      setTelemetry(data);
    } catch (err) {
      setTelemetry(null);
      setError(formatSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [t.err.unknown]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && profile) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, profile]);

  useEffect(() => {
    if (!open || !profile) {
      setTelemetry(null);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setTelemetry(null);

    (async () => {
      try {
        const supabase = requireSupabase();
        const { data, error: rpcError } = await supabase.rpc(
          'get_profile_telemetry',
          { p_target_user_id: profile.id }
        );
        if (cancelled) return;
        if (rpcError) throw rpcError;
        if (!data) throw new Error(t.err.unknown);
        setTelemetry(data);
      } catch (err) {
        if (cancelled) return;
        setError(formatSupabaseError(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, profile, t.err.unknown]);

  const nightTitleKey = telemetry
    ? getNightTitle(telemetry.graveyard_ratio, telemetry.total_minutes)
    : 'daywalker';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
      className="safe-bottom fixed inset-0 m-0 mt-auto max-h-[90dvh] w-full max-w-none overflow-hidden rounded-t-2xl border border-desk-line-strong bg-desk-elevated/95 p-0 text-desk-ink opacity-100 open:flex open:flex-col sm:ms-auto sm:me-0 sm:mt-0 sm:h-dvh sm:max-h-dvh sm:w-full sm:max-w-md sm:rounded-t-none sm:rounded-s-2xl sm:border-y-0 sm:border-e-0 sm:border-s"
    >
      <div className="flex h-full min-h-0 flex-1 flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-desk-line bg-desk-surface/65 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            {profile && (
              <AvatarPortrait
                src={profile.avatar_url}
                displayName={profile.display_name}
                username={profile.username}
                size="lg"
              />
            )}
            <div className="min-w-0 space-y-1.5">
              <h2
                id={titleId}
                dir="auto"
                className="truncate text-lg font-bold text-desk-ink"
              >
                {profile?.display_name ?? t.app.loading}
              </h2>
              {profile && (
                <p className="font-telemetry truncate text-xs text-desk-muted">
                  @{profile.username}
                </p>
              )}
              {telemetry && (
                <div className="pt-0.5">
                  <NightTitleBadge
                    graveyardRatio={telemetry.graveyard_ratio}
                    totalMinutes={telemetry.total_minutes}
                    label={t.nightTitles[nightTitleKey]}
                  />
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.app.close}
            className="pressable inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-full border border-desk-line bg-desk-bg/60 text-desk-ink transition-colors hover:border-desk-line-strong hover:bg-desk-elevated"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {loading && (
            <div className="space-y-4" aria-live="polite" aria-busy="true">
              <div className="grid grid-cols-2 gap-3">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse-soft rounded-xl border border-desk-line bg-desk-surface/75"
                  />
                ))}
              </div>
              <div className="h-32 animate-pulse-soft rounded-2xl border border-desk-line bg-desk-surface/75" />
              <p className="text-center text-xs text-desk-muted">
                {t.app.loading}
              </p>
            </div>
          )}

          {!loading && error && profile && (
            <div
              role="alert"
              className="space-y-3 rounded-2xl border border-accent/40 bg-desk-surface/85 p-4"
            >
              <div className="flex items-start gap-2.5 text-desk-ink">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                  aria-hidden="true"
                />
                <div className="min-w-0 space-y-2">
                  <span className="inline-flex items-center rounded-full border border-dashed border-accent/50 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                    {t.stamps.signalLost}
                  </span>
                  <p className="text-sm break-words text-desk-ink">{error}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadTelemetry(profile.id)}
                className="pressable inline-flex min-h-10 items-center gap-2 rounded-full bg-accent px-4 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.app.retry}</span>
              </button>
            </div>
          )}

          {!loading && !error && telemetry && (
            <>
              <TelemetryStatsGrid
                telemetry={telemetry}
                labels={{
                  graveyardRatio: t.profile.graveyardRatio,
                  totalVerified: t.profile.totalVerified,
                  streakDays: t.profile.streakDays,
                  afkCount: t.profile.afkCount,
                }}
              />

              <ActivityStrip24h
                histogram={telemetry.hourly_histogram}
                caption={t.profile.activity24h}
              />

              {telemetry.total_minutes === 0 ? (
                <p className="rounded-xl border border-dashed border-desk-line-strong bg-desk-surface/50 px-4 py-3 text-center text-xs text-desk-muted">
                  {t.profile.noSessionsYet}
                </p>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-desk-line bg-desk-surface/55 px-4 py-3 text-xs text-desk-muted">
                  <span>{t.profile.lastSession}</span>
                  <span className="font-medium text-desk-ink">
                    {telemetry.last_session_at
                      ? formatExamDate(telemetry.last_session_at, 'fa', {
                          withTime: true,
                          withYear: true,
                        })
                      : '—'}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
