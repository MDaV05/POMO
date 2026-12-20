import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Check,
  LogOut,
  RefreshCw,
  Save,
  Shield,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import { BrowserNotificationToggle } from '@/components/social/BrowserNotificationToggle';
import {
  ActivityStrip24h,
  AvatarPortrait,
  NightTitleBadge,
} from '@/components/social/FriendProfileDrawer';
import { useAuth } from '@/contexts/AuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { formatDurationMinutes, formatLocaleNumber } from '@/lib/dates';
import {
  AVATAR_DEFAULT_SIZE,
  AVATAR_MAX_BYTES,
  ditherImageFileToBlob,
  sanitizeAvatarUrl,
} from '@/lib/dither';
import { formatSupabaseError, requireSupabase } from '@/lib/supabase';
import { getNightTitle } from '@/lib/timeAtmosphere';
import { displayNameSchema } from '@/lib/validation';
import type {
  HostilityMode,
  ProfileTelemetryResult,
} from '@/types/database';

const HOSTILITY_MODES: HostilityMode[] = [
  'quiet',
  'passive_aggressive',
  'unhinged',
];

const AVATAR_PUBLIC_PREFIX = '/storage/v1/object/public/avatars/';

function extractOwnAvatarObjectPath(
  url: string | null | undefined,
  userId: string
): string | null {
  const sanitized = sanitizeAvatarUrl(url);
  if (!sanitized) return null;
  try {
    const parsed = new URL(sanitized);
    if (!parsed.pathname.startsWith(AVATAR_PUBLIC_PREFIX)) return null;
    const objectPath = parsed.pathname.slice(AVATAR_PUBLIC_PREFIX.length);
    return objectPath.startsWith(`${userId}/`) ? objectPath : null;
  } catch {
    return null;
  }
}

function formatAvatarUploadError(err: unknown): string {
  const message = formatSupabaseError(err);
  if (message.includes('AVATAR_ORIGIN_NOT_CONFIGURED')) {
    return 'دامنه ذخیره‌سازی تصاویر روی سرور تنظیم نشده است. با مدیر سیستم تماس بگیرید.';
  }
  if (message.includes('INVALID_AVATAR_ORIGIN')) {
    return 'آدرس تصویر معتبر نیست؛ تصویر باید از همین پروژه سوپابیس بارگذاری شود.';
  }
  return message;
}

export function ProfileSettingsPage() {
  const { t } = useSettings();
  const { user, profile, updateProfile, refreshProfile, signOut } = useAuth();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const [displayName, setDisplayName] = useState(profile?.display_name ?? '');
  const [nameSaving, setNameSaving] = useState(false);
  const [nameNotice, setNameNotice] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [avatarSizeBytes, setAvatarSizeBytes] = useState<number | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarNotice, setAvatarNotice] = useState<string | null>(null);

  const [prefSaving, setPrefSaving] = useState(false);
  const [prefError, setPrefError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const [telemetry, setTelemetry] = useState<ProfileTelemetryResult | null>(null);
  const [telemetryLoading, setTelemetryLoading] = useState(false);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(profile?.display_name ?? '');
  }, [profile?.display_name]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const loadOwnTelemetry = useCallback(async (userId: string) => {
    setTelemetryLoading(true);
    setTelemetryError(null);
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
      setTelemetryError(formatSupabaseError(err));
      setTelemetry(null);
    } finally {
      setTelemetryLoading(false);
    }
  }, [t.err.unknown]);

  useEffect(() => {
    if (!user?.id) {
      setTelemetry(null);
      setTelemetryError(null);
      setTelemetryLoading(false);
      return;
    }

    let cancelled = false;
    setTelemetryLoading(true);
    setTelemetryError(null);

    (async () => {
      try {
        const supabase = requireSupabase();
        const { data, error: rpcError } = await supabase.rpc(
          'get_profile_telemetry',
          { p_target_user_id: user.id }
        );
        if (cancelled) return;
        if (rpcError) throw rpcError;
        if (!data) throw new Error(t.err.unknown);
        setTelemetry(data);
      } catch (err) {
        if (cancelled) return;
        setTelemetryError(formatSupabaseError(err));
        setTelemetry(null);
      } finally {
        if (!cancelled) setTelemetryLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id, t.err.unknown]);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setNameNotice(null);
    setNameError(null);
    const parsed = displayNameSchema.safeParse(displayName);
    if (!parsed.success) {
      setNameError('نام نمایشی باید بین ۱ تا ۴۰ کاراکتر باشد.');
      return;
    }
    setNameSaving(true);
    const { error: updateErr } = await updateProfile({
      display_name: parsed.data,
    });
    if (updateErr) {
      setNameError(updateErr);
    } else {
      setNameNotice(t.profile.savedNotice);
    }
    setNameSaving(false);
  };

  const handleAvatarSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;

    setAvatarError(null);
    setAvatarNotice(null);
    setAvatarUploading(true);

    const previousAvatarUrl = profile?.avatar_url ?? null;

    try {
      const blob = await ditherImageFileToBlob(file, AVATAR_DEFAULT_SIZE);
      setAvatarSizeBytes(blob.size);

      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
      const objectUrl = URL.createObjectURL(blob);
      previewUrlRef.current = objectUrl;
      setAvatarPreviewUrl(objectUrl);

      if (blob.size > AVATAR_MAX_BYTES) {
        const kb = formatLocaleNumber(Number((blob.size / 1024).toFixed(1)), 'fa');
        throw new Error(`حجم عکس بیشتر از ۵۰ کیلوبایت است (${kb} کیلوبایت).`);
      }

      const supabase = requireSupabase();
      const ext = blob.type === 'image/webp' ? 'webp' : 'png';
      const contentType = ext === 'webp' ? 'image/webp' : 'image/png';
      const path = `${user.id}/avatar.${ext}`;
      const { error: uploadErr } = await supabase.storage
        .from('avatars')
        .upload(path, blob, {
          contentType,
          upsert: true,
        });
      if (uploadErr) throw uploadErr;

      const { data: pubData } = supabase.storage
        .from('avatars')
        .getPublicUrl(path);
      if (!pubData?.publicUrl) {
        throw new Error('آدرس عمومی تصویر دریافت نشد.');
      }

      const versionedUrl = new URL(pubData.publicUrl);
      versionedUrl.searchParams.set('v', String(Date.now()));
      const finalAvatarUrl = versionedUrl.toString();

      const { data: updatedRows, error: profileErr } = await supabase
        .from('profiles')
        .update({ avatar_url: finalAvatarUrl })
        .eq('id', user.id)
        .select('id');
      if (profileErr) throw profileErr;
      if (!updatedRows || updatedRows.length === 0) {
        throw new Error('به‌روزرسانی پروفایل انجام نشد.');
      }

      const oldObjectPath = extractOwnAvatarObjectPath(
        previousAvatarUrl,
        user.id
      );
      if (oldObjectPath && oldObjectPath !== path) {
        try {
          const { error: removeErr } = await supabase.storage
            .from('avatars')
            .remove([oldObjectPath]);
          if (removeErr) {
            console.warn(
              '[ProfileSettingsPage] Failed to remove old avatar object:',
              removeErr
            );
          }
        } catch (cleanupErr) {
          console.warn(
            '[ProfileSettingsPage] Failed to remove old avatar object:',
            cleanupErr
          );
        }
      }

      await refreshProfile();
      setAvatarNotice(t.profile.savedNotice);
    } catch (err) {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
      setAvatarPreviewUrl(null);
      setAvatarSizeBytes(null);
      setAvatarError(formatAvatarUploadError(err));
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleUpdatePref = async (patch: {
    hostility_mode?: HostilityMode;
    alerts_muted?: boolean;
  }) => {
    setPrefSaving(true);
    setPrefError(null);
    const { error: err } = await updateProfile(patch);
    if (err) setPrefError(err);
    setPrefSaving(false);
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const nightTitleKey = telemetry
    ? getNightTitle(telemetry.graveyard_ratio, telemetry.total_minutes)
    : 'daywalker';

  const currentHostility: HostilityMode =
    profile?.hostility_mode ?? 'passive_aggressive';
  const alertsMuted = Boolean(profile?.alerts_muted);
  const safeProfileAvatarUrl = sanitizeAvatarUrl(profile?.avatar_url);
  const avatarSrc = avatarPreviewUrl ?? safeProfileAvatarUrl;

  const ratioValue = telemetry
    ? Math.max(
        0,
        Math.min(100, Number.isFinite(telemetry.graveyard_ratio) ? telemetry.graveyard_ratio : 0)
      )
    : 0;
  const ratioDisplay = `${Number(ratioValue.toFixed(1))}%`;

  return (
    <section className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6 sm:px-6">
      <header className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-4 sm:px-6">
        <h1 className="font-display-tight text-2xl font-bold text-desk-ink sm:text-3xl">
          {t.profile.heading}
        </h1>
        {profile?.is_admin && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.nav.admin}</span>
          </span>
        )}
      </header>

      {/* Profile Identity + Avatar */}
      <div className="glass-panel grid grid-cols-1 divide-y divide-desk-line overflow-hidden rounded-2xl md:grid-cols-2 md:divide-x md:divide-x-reverse md:divide-y-0">
        <div className="flex flex-col justify-between gap-5 p-5 sm:p-6">
          <div className="flex items-center gap-4">
            <AvatarPortrait
              src={avatarSrc}
              allowLocalBlob={Boolean(avatarPreviewUrl)}
              displayName={profile?.display_name ?? ''}
              username={profile?.username ?? ''}
              size="xl"
              className="shadow-sm"
            />
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="text-sm font-semibold text-desk-ink">
                {t.profile.avatarLabel}
              </p>
              <p className="text-xs leading-relaxed text-desk-muted">
                {t.profile.avatarHint}
              </p>
              {avatarSizeBytes !== null && (
                <p className="inline-flex items-center rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">
                  {formatLocaleNumber(
                    Number((avatarSizeBytes / 1024).toFixed(1)),
                    'fa'
                  )}{' '}
                  از ۵۰ کیلوبایت
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void handleAvatarSelected(e)}
              className="sr-only"
              id="pomo-avatar-input"
            />
            <button
              type="button"
              disabled={avatarUploading || !user}
              onClick={() => fileInputRef.current?.click()}
              className="pressable inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-desk-line-strong bg-desk-elevated/80 px-5 text-xs font-semibold text-desk-ink transition-colors hover:border-accent/50 hover:bg-accent-soft disabled:opacity-50"
            >
              <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {avatarUploading ? t.app.loading : t.profile.uploadAvatar}
              </span>
            </button>

            {avatarError && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-desk-ink"
              >
                <AlertTriangle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300"
                  aria-hidden="true"
                />
                <span className="break-words">{avatarError}</span>
              </p>
            )}
            {avatarNotice && !avatarError && (
              <p className="flex items-center gap-1.5 text-xs font-medium text-accent">
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{avatarNotice}</span>
              </p>
            )}
          </div>
        </div>

        <form
          onSubmit={(e) => void handleSaveName(e)}
          className="flex flex-col justify-between gap-5 p-5 sm:p-6"
        >
          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-desk-muted">
                {t.profile.displayNameLabel}
              </span>
              <input
                type="text"
                dir="auto"
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  setNameNotice(null);
                  setNameError(null);
                }}
                maxLength={40}
                className="min-h-11 w-full rounded-xl border border-desk-line bg-desk-bg/65 px-3.5 text-sm text-desk-ink transition-colors focus:border-accent focus:outline-none"
              />
            </label>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-desk-muted">
                {t.auth.username}
              </span>
              <div className="font-telemetry flex min-h-11 items-center rounded-xl border border-desk-line bg-desk-bg/40 px-3.5 text-sm text-desk-muted">
                @{profile?.username ?? '—'}
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="submit"
              disabled={nameSaving}
              className="pressable inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-accent px-5 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.app.save}</span>
            </button>

            {nameNotice && (
              <p className="flex items-center gap-1.5 text-xs font-medium text-accent">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {nameNotice}
              </p>
            )}
            {nameError && (
              <p
                role="alert"
                className="flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2 text-xs text-desk-ink"
              >
                <AlertTriangle
                  className="h-3.5 w-3.5 shrink-0 text-rose-300"
                  aria-hidden="true"
                />
                {nameError}
              </p>
            )}
          </div>
        </form>
      </div>

      {/* Own Telemetry Card */}
      <div className="glass-panel space-y-5 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h2 className="text-sm font-semibold text-desk-ink">
            {t.profile.activity24h}
          </h2>
          {telemetry && (
            <NightTitleBadge
              graveyardRatio={telemetry.graveyard_ratio}
              totalMinutes={telemetry.total_minutes}
              label={t.nightTitles[nightTitleKey]}
            />
          )}
        </div>

        {telemetryLoading && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 animate-pulse-soft rounded-xl border border-desk-line bg-desk-bg/50"
              />
            ))}
          </div>
        )}

        {!telemetryLoading && telemetryError && user && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-400/35 bg-rose-500/10 p-3.5 text-xs"
          >
            <span className="flex items-center gap-2 text-desk-ink">
              <AlertTriangle
                className="h-4 w-4 shrink-0 text-rose-300"
                aria-hidden="true"
              />
              <span className="break-words">{telemetryError}</span>
            </span>
            <button
              type="button"
              onClick={() => void loadOwnTelemetry(user.id)}
              className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full border border-desk-line-strong bg-desk-elevated px-4 text-xs font-medium text-desk-ink transition-colors hover:border-accent/45 hover:bg-accent-soft"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.app.retry}</span>
            </button>
          </div>
        )}

        {!telemetryLoading && !telemetryError && telemetry && (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-desk-line bg-desk-bg/50 p-3.5">
                <dt className="text-xs text-desk-muted">
                  {t.profile.graveyardRatio}
                </dt>
                <dd
                  className={`font-display-timer mt-1.5 text-2xl ${
                    ratioValue > 0 ? 'text-accent' : 'text-desk-ink'
                  }`}
                >
                  {ratioDisplay}
                </dd>
              </div>
              <div className="rounded-xl border border-desk-line bg-desk-bg/50 p-3.5">
                <dt className="text-xs text-desk-muted">
                  {t.profile.totalVerified}
                </dt>
                <dd
                  dir="rtl"
                  className="mt-1.5 text-2xl leading-snug tabular-nums text-desk-ink"
                >
                  {formatDurationMinutes(telemetry.total_minutes)}
                </dd>
              </div>
              <div className="rounded-xl border border-desk-line bg-desk-bg/50 p-3.5">
                <dt className="text-xs text-desk-muted">
                  {t.profile.streakDays}
                </dt>
                <dd className="font-display-timer mt-1.5 text-2xl text-desk-ink">
                  {telemetry.streak_days}
                </dd>
              </div>
              <div className="rounded-xl border border-desk-line bg-desk-bg/50 p-3.5">
                <dt className="text-xs text-desk-muted">
                  {t.profile.afkCount}
                </dt>
                <dd
                  className={`font-display-timer mt-1.5 text-2xl ${
                    telemetry.afk_count > 0 ? 'text-desk-ink' : 'text-desk-muted'
                  }`}
                >
                  {telemetry.afk_count}
                </dd>
              </div>
            </dl>

            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-desk-line bg-desk-bg/50 p-3.5">
                <dt className="text-xs text-desk-muted">
                  {t.calendar.statsHosted}
                </dt>
                <dd className="font-display-timer mt-1.5 text-2xl text-desk-ink">
                  {formatLocaleNumber(telemetry.hosted_events ?? 0, 'fa')}
                </dd>
              </div>
              <div className="rounded-xl border border-desk-line bg-desk-bg/50 p-3.5">
                <dt className="text-xs text-desk-muted">
                  {t.calendar.statsJoined}
                </dt>
                <dd className="font-display-timer mt-1.5 text-2xl text-desk-ink">
                  {formatLocaleNumber(telemetry.joined_events ?? 0, 'fa')}
                </dd>
              </div>
              <div className="rounded-xl border border-desk-line bg-desk-bg/50 p-3.5">
                <dt className="text-xs text-desk-muted">
                  {t.calendar.statsEventMinutes}
                </dt>
                <dd className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="font-display-timer text-2xl text-desk-ink">
                    {formatLocaleNumber(
                      telemetry.event_verified_minutes ?? 0,
                      'fa'
                    )}
                  </span>
                  <span className="text-xs text-desk-muted">دقیقه</span>
                </dd>
              </div>
            </dl>

            <ActivityStrip24h
              histogram={telemetry.hourly_histogram}
              caption={t.profile.activity24h}
            />
          </div>
        )}
      </div>

      {/* Hostility Dial & Notification Preferences */}
      <div className="glass-panel divide-y divide-desk-line overflow-hidden rounded-2xl">
        <div className="space-y-3.5 p-5">
          <div>
            <p className="text-sm font-semibold text-desk-ink">
              {t.feed.hostilityLabel}
            </p>
            <p className="mt-0.5 text-xs text-desk-muted">
              {t.hostilityDesc[currentHostility]}
            </p>
          </div>
          <div
            role="radiogroup"
            aria-label={t.feed.hostilityLabel}
            className="grid grid-cols-1 gap-1.5 rounded-2xl border border-desk-line bg-desk-bg/55 p-1.5 sm:grid-cols-3"
          >
            {HOSTILITY_MODES.map((mode) => {
              const selected = currentHostility === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={prefSaving}
                  onClick={() => void handleUpdatePref({ hostility_mode: mode })}
                  className={`pressable min-h-11 rounded-xl px-3.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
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
        </div>

        <div className="flex items-center justify-between gap-3 p-5">
          <p className="text-xs font-semibold text-desk-ink">
            {t.profile.alertsMutedLabel}
          </p>
          <button
            type="button"
            role="switch"
            aria-checked={alertsMuted}
            disabled={prefSaving}
            onClick={() => void handleUpdatePref({ alerts_muted: !alertsMuted })}
            className={`pressable inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-xs font-semibold transition-colors disabled:opacity-50 ${
              alertsMuted
                ? 'border-desk-line bg-desk-elevated text-desk-muted hover:border-desk-line-strong hover:text-desk-ink'
                : 'border-accent bg-accent text-accent-ink'
            }`}
          >
            {alertsMuted ? (
              <BellOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Bell className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{alertsMuted ? t.profile.mutedBadge : t.stamps.live}</span>
          </button>
        </div>

        <BrowserNotificationToggle />

        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <p className="text-xs text-desk-muted">{t.notifStudio.subtitle}</p>
          <Link
            to="/notifications"
            className="pressable inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-desk-line-strong bg-desk-elevated/80 px-4 text-xs font-semibold text-desk-ink transition-colors hover:border-accent/50 hover:bg-accent-soft"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            <span>{t.notifStudio.openStudioBtn}</span>
          </Link>
        </div>

        {prefError && (
          <div
            role="alert"
            className="bg-rose-500/10 px-5 py-3 text-xs text-desk-ink"
          >
            {prefError}
          </div>
        )}
      </div>

      {/* Sign Out */}
      <div className="flex justify-end">
        <button
          type="button"
          disabled={signingOut}
          onClick={() => void handleSignOut()}
          className="pressable inline-flex min-h-11 items-center gap-2 rounded-full border border-desk-line-strong bg-desk-elevated/75 px-6 text-xs font-semibold text-desk-ink transition-colors hover:border-rose-400/45 hover:bg-rose-500/15 disabled:opacity-50"
        >
          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t.nav.signOut}</span>
        </button>
      </div>
    </section>
  );
}
