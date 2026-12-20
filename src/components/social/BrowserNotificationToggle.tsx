import { useEffect, useState } from 'react';
import { AlertTriangle, Bell, BellOff } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import {
  getBrowserNotificationPermission,
  isBrowserNotificationEnabled,
  requestBrowserNotificationPermission,
  setBrowserNotificationEnabled,
  type BrowserNotificationPermissionState,
} from '@/lib/roastEngine';

export interface BrowserNotificationToggleProps {
  compact?: boolean;
}

export function BrowserNotificationToggle({
  compact = false,
}: BrowserNotificationToggleProps) {
  const { t } = useSettings();
  const { user } = useAuth();
  const userId = user?.id;
  const [permission, setPermission] =
    useState<BrowserNotificationPermissionState>(() =>
      getBrowserNotificationPermission()
    );
  const [enabled, setEnabled] = useState<boolean>(() =>
    isBrowserNotificationEnabled(undefined, userId)
  );
  const [pending, setPending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      setPermission(getBrowserNotificationPermission());
      setEnabled(isBrowserNotificationEnabled(undefined, userId));
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [userId]);

  const isUnsupported = permission === 'unsupported';
  const isDenied = permission === 'denied';
  const active = !isUnsupported && !isDenied && permission === 'granted' && enabled;

  const handleToggle = async () => {
    if (pending || isUnsupported) return;
    setError(null);

    if (active) {
      setBrowserNotificationEnabled(false, undefined, userId);
      setEnabled(false);
      return;
    }

    setPending(true);
    try {
      const nextPermission = await requestBrowserNotificationPermission();
      setPermission(nextPermission);
      if (nextPermission === 'granted') {
        setBrowserNotificationEnabled(true, undefined, userId);
        setEnabled(true);
      } else {
        setBrowserNotificationEnabled(false, undefined, userId);
        setEnabled(false);
      }
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : t.feed.browserNotifError
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-2.5 p-5'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-semibold text-desk-ink">
            {t.feed.browserNotifTitle}
          </p>
          <p className="text-xs text-desk-muted">{t.feed.browserNotifHint}</p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={active}
          disabled={pending || isUnsupported || isDenied}
          onClick={() => void handleToggle()}
          className={`pressable inline-flex min-h-10 shrink-0 items-center gap-2.5 rounded-full border px-3.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
            active
              ? 'border-accent/60 bg-accent text-accent-ink'
              : 'border-desk-line-strong bg-desk-elevated/70 text-desk-muted hover:bg-desk-elevated hover:text-desk-ink'
          }`}
        >
          <span
            className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 transition-colors ${
              active
                ? 'justify-end border-accent-ink/25 bg-accent-ink/15'
                : 'justify-start border-desk-line-strong bg-desk-bg/80'
            }`}
            aria-hidden="true"
          >
            <span
              className={`h-3.5 w-3.5 rounded-full transition-colors ${
                active ? 'bg-accent-ink' : 'bg-desk-muted'
              }`}
            />
          </span>
          {active ? (
            <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <BellOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{active ? t.feed.browserNotifOn : t.feed.browserNotifOff}</span>
        </button>
      </div>

      {isUnsupported && (
        <p className="flex items-center gap-2 rounded-xl border border-desk-line bg-desk-bg/50 px-3 py-2 text-xs text-desk-muted">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t.feed.browserNotifUnsupported}</span>
        </p>
      )}

      {isDenied && (
        <p
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-accent/35 bg-accent-soft px-3 py-2 text-xs text-desk-ink"
        >
          <AlertTriangle
            className="h-3.5 w-3.5 shrink-0 text-accent"
            aria-hidden="true"
          />
          <span>{t.feed.browserNotifDenied}</span>
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-accent/35 bg-accent-soft px-3 py-2 text-xs text-desk-ink"
        >
          <AlertTriangle
            className="h-3.5 w-3.5 shrink-0 text-accent"
            aria-hidden="true"
          />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
