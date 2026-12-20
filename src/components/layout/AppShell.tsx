import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  BellOff,
  BookOpen,
  CalendarDays,
  Check,
  Eye,
  EyeOff,
  MoreHorizontal,
  Radio,
  RefreshCw,
  Shield,
  Timer,
  Trophy,
  User,
  X,
} from 'lucide-react';
import { PomoLogo } from '@/components/layout/PomoLogo';
import { useAuth } from '@/contexts/AuthContext';
import { SCENE_IDS, useSettings, type SceneId } from '@/contexts/SettingsContext';
import { useStudyLive } from '@/contexts/StudyLiveContext';
import { formatIncidentCopy } from '@/lib/i18n';
import { isThreeThirtyThree } from '@/lib/timeAtmosphere';

interface NavItem {
  to: string;
  label: string;
  icon: typeof Timer;
  end?: boolean;
}

const SCENE_SWATCH: Record<SceneId, string> = {
  dusk: '#e5b567',
  starlit: '#a79cf7',
  noir: '#edeae0',
};

export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { t, scene, setScene, lightsOut, toggleLightsOut, now } = useSettings();
  const { profile, updateProfile } = useAuth();
  const {
    activeBanner,
    dismissBanner,
    error: liveError,
    refreshAll,
  } = useStudyLive();

  const [muteError, setMuteError] = useState<string | null>(null);
  const [savingMute, setSavingMute] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [sceneMenuOpen, setSceneMenuOpen] = useState(false);

  const moreContainerRef = useRef<HTMLDivElement | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const sceneContainerRef = useRef<HTMLDivElement | null>(null);
  const sceneButtonRef = useRef<HTMLButtonElement | null>(null);
  const sceneOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const primaryMobileNav: NavItem[] = [
    { to: '/', label: t.nav.desk, icon: Timer, end: true },
    { to: '/lessons', label: t.nav.lessons, icon: BookOpen },
    { to: '/calendar', label: t.nav.calendar, icon: CalendarDays },
    { to: '/leaderboard', label: t.nav.leaderboard, icon: Trophy },
  ];

  const overflowMobileNav: NavItem[] = [
    { to: '/feed', label: t.nav.feed, icon: Radio },
    { to: '/profile', label: t.nav.profile, icon: User },
    ...(profile?.is_admin
      ? [{ to: '/admin', label: t.nav.admin, icon: Shield }]
      : []),
  ];

  const navItems: NavItem[] = [...primaryMobileNav, ...overflowMobileNav];

  const isOverflowRouteActive = overflowMobileNav.some(
    (item) => pathname === item.to || pathname.startsWith(`${item.to}/`)
  );

  // Close popovers on route change.
  useEffect(() => {
    setMoreOpen(false);
    setSceneMenuOpen(false);
  }, [pathname]);

  // Close mobile "More" popover on outside pointerdown or Escape.
  useEffect(() => {
    if (!moreOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        moreContainerRef.current &&
        target instanceof Node &&
        !moreContainerRef.current.contains(target)
      ) {
        setMoreOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMoreOpen(false);
        moreButtonRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreOpen]);

  // Close scene switcher popover on outside pointerdown or Escape, and focus active option on open.
  useEffect(() => {
    if (!sceneMenuOpen) return;

    const activeIdx = Math.max(0, SCENE_IDS.indexOf(scene));
    window.requestAnimationFrame(() => {
      sceneOptionRefs.current[activeIdx]?.focus();
    });

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        sceneContainerRef.current &&
        target instanceof Node &&
        !sceneContainerRef.current.contains(target)
      ) {
        setSceneMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSceneMenuOpen(false);
        sceneButtonRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [sceneMenuOpen, scene]);

  const handleSceneMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = sceneOptionRefs.current;
    const count = SCENE_IDS.length;
    if (count === 0) return;
    const currentIndex = items.findIndex((el) => el === document.activeElement);
    let nextIndex = -1;

    switch (event.key) {
      case 'ArrowDown':
        nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % count;
        break;
      case 'ArrowUp':
        nextIndex = currentIndex < 0 ? count - 1 : (currentIndex - 1 + count) % count;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = count - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    items[nextIndex]?.focus();
  };

  const formattedBanner = activeBanner
    ? activeBanner.source === 'incident' && activeBanner.incident
      ? formatIncidentCopy(
          activeBanner.incident,
          profile?.hostility_mode ?? 'passive_aggressive'
        )
      : activeBanner.stamp && activeBanner.message
        ? {
            stamp: activeBanner.stamp,
            message: activeBanner.message,
          }
        : null
    : null;

  const bannerCtaLabel = activeBanner?.ctaLabel ?? null;
  const bannerCtaPath = activeBanner?.ctaPath ?? null;

  const deadHourWhisper = isThreeThirtyThree(now);

  const handleToggleAlertsMuted = async () => {
    if (!profile || savingMute) return;
    setMuteError(null);
    setSavingMute(true);
    const { error } = await updateProfile({ alerts_muted: !profile.alerts_muted });
    setSavingMute(false);
    if (error) {
      setMuteError(error);
    } else if (!profile.alerts_muted) {
      dismissBanner();
    }
  };

  const handleErrorRetry = () => {
    if (liveError) {
      setMuteError(null);
      void refreshAll();
    } else if (muteError) {
      void handleToggleAlertsMuted();
    }
  };

  return (
    <div className="relative min-h-dvh w-full flex flex-col bg-desk-bg text-desk-ink">
      {/* Layered atmospheric gradient & subtle starfield backdrop */}
      <div className="scene-backdrop" aria-hidden="true" />

      {/* Gentle repeating static grain tile rendered once globally */}
      <div className="overlay-grain" aria-hidden="true" />

      {/* Floating elevated alert/roast toast — never pushes <header> down or covers page headings */}
      {formattedBanner && (
        <div
          role="alert"
          className="incident-banner-inverted animate-banner-in fixed bottom-[calc(72px+env(safe-area-inset-bottom))] md:bottom-6 inset-x-3 sm:inset-x-auto sm:end-4 z-[60] max-w-sm rounded-2xl p-3.5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-2">
                <span className="stamp stamp-inverted shrink-0">
                  {formattedBanner.stamp}
                </span>
              </div>
              <p dir="rtl" className="text-[13px] font-medium leading-relaxed text-desk-ink">
                {formattedBanner.message}
              </p>
              {bannerCtaLabel && bannerCtaPath && (
                <div className="pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      dismissBanner();
                      navigate(bannerCtaPath);
                    }}
                    className="min-h-9 px-3.5 rounded-xl bg-accent text-accent-ink text-xs font-semibold whitespace-nowrap pressable hover:opacity-90"
                  >
                    {bannerCtaLabel}
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={dismissBanner}
              aria-label={t.feed.dismissBanner}
              className="shrink-0 min-w-9 min-h-9 rounded-xl inline-flex items-center justify-center border border-desk-line bg-desk-bg/40 text-desk-muted hover:text-desk-ink hover:border-desk-line-strong pressable"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Slim translucent pinned top bar */}
      <header className="sticky top-0 z-30 w-full border-b border-desk-line bg-desk-bg/65 backdrop-blur-md safe-top">
        <div className="w-full min-h-[52px] px-3 sm:px-4 flex items-center justify-between gap-2">
          {/* Brand + inline desktop nav */}
          <div className="lights-out-rail flex items-center gap-3 lg:gap-5 min-w-0 flex-1">
            <NavLink
              to="/"
              end
              aria-label={t.app.name}
              title={t.app.name}
              className="inline-flex items-center justify-center min-w-10 min-h-10 rounded-full hover:bg-desk-elevated/60 shrink-0 pressable transition-colors duration-150"
            >
              <PomoLogo size={30} />
            </NavLink>

            <nav
              aria-label="منوی اصلی"
              className="hidden md:flex items-center gap-0.5 lg:gap-1 min-w-0 overflow-x-auto"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      `inline-flex items-center gap-1.5 min-h-9 px-2.5 lg:px-3 rounded-full text-[13px] whitespace-nowrap pressable transition-colors duration-150 ${
                        isActive
                          ? 'bg-accent-soft text-accent font-semibold'
                          : 'text-desk-muted font-medium hover:text-desk-ink hover:bg-desk-elevated/60'
                      }`
                    }
                  >
                    <Icon
                      className="hidden lg:block w-3.5 h-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
          </div>

          {/* End utility controls — Lights Out stays crisp at full opacity */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="lights-out-rail flex items-center gap-1.5">
              {/* Compact scene switcher popover */}
              <div ref={sceneContainerRef} className="relative">
                <button
                  ref={sceneButtonRef}
                  type="button"
                  onClick={() => setSceneMenuOpen((prev) => !prev)}
                  aria-haspopup="menu"
                  aria-expanded={sceneMenuOpen}
                  aria-controls="scene-switcher-menu"
                  aria-label={`${t.scene.label}: ${t.scene[scene]}`}
                  title={`${t.scene.label}: ${t.scene[scene]}`}
                  className="min-w-11 min-h-11 lg:min-w-0 lg:px-3 rounded-full border border-desk-line bg-desk-surface/70 hover:bg-desk-elevated text-desk-ink inline-flex items-center justify-center gap-2 text-xs font-medium whitespace-nowrap pressable transition-colors duration-150"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-white/25"
                    style={{ backgroundColor: SCENE_SWATCH[scene] }}
                    aria-hidden="true"
                  />
                  <span className="hidden lg:inline">{t.scene[scene]}</span>
                </button>

                {sceneMenuOpen && (
                  <div
                    id="scene-switcher-menu"
                    role="menu"
                    aria-label={t.scene.label}
                    onKeyDown={handleSceneMenuKeyDown}
                    className="absolute top-full end-0 mt-2 min-w-[168px] rounded-2xl glass-panel p-1.5 z-50 rtl:origin-top-left ltr:origin-top-right transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] starting:opacity-0 starting:-translate-y-1 starting:scale-[0.97]"
                  >
                    {SCENE_IDS.map((id, idx) => {
                      const active = id === scene;
                      return (
                        <button
                          key={id}
                          ref={(el) => {
                            sceneOptionRefs.current[idx] = el;
                          }}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          tabIndex={active ? 0 : -1}
                          onClick={() => {
                            setScene(id);
                            setSceneMenuOpen(false);
                            sceneButtonRef.current?.focus();
                          }}
                          className={`w-full flex items-center justify-between gap-2.5 min-h-10 px-3 rounded-xl text-xs whitespace-nowrap pressable transition-colors duration-150 ${
                            active
                              ? 'bg-accent-soft text-accent font-semibold'
                              : 'text-desk-ink font-medium hover:bg-desk-elevated/80'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-white/25"
                              style={{ backgroundColor: SCENE_SWATCH[id] }}
                              aria-hidden="true"
                            />
                            <span>{t.scene[id]}</span>
                          </span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {profile && (
                <button
                  type="button"
                  onClick={() => void handleToggleAlertsMuted()}
                  disabled={savingMute}
                  aria-label={
                    profile.alerts_muted
                      ? t.telemetry.unmuteAlerts
                      : t.telemetry.muteAlerts
                  }
                  aria-pressed={profile.alerts_muted}
                  title={
                    profile.alerts_muted
                      ? t.telemetry.unmuteAlerts
                      : t.telemetry.muteAlerts
                  }
                  className={`min-w-11 min-h-11 rounded-full border inline-flex items-center justify-center pressable transition-colors duration-150 ${
                    profile.alerts_muted
                      ? 'border-accent/40 bg-accent-soft text-accent'
                      : 'border-desk-line bg-desk-surface/70 text-desk-muted hover:text-desk-ink hover:bg-desk-elevated'
                  }`}
                >
                  {profile.alerts_muted ? (
                    <BellOff className="w-4 h-4" />
                  ) : (
                    <Bell className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>

            {/* Lights Out toggle remains outside .lights-out-rail so it is always findable */}
            <button
              type="button"
              onClick={toggleLightsOut}
              aria-pressed={lightsOut}
              aria-label={lightsOut ? t.timer.lightsOn : t.timer.lightsOut}
              title={lightsOut ? t.timer.lightsOn : t.timer.lightsOut}
              className={`min-w-11 min-h-11 sm:min-w-0 sm:px-3.5 rounded-full border inline-flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap pressable transition-colors duration-150 ${
                lightsOut
                  ? 'border-accent bg-accent text-accent-ink'
                  : 'border-desk-line bg-desk-surface/70 text-desk-ink hover:bg-desk-elevated'
              }`}
            >
              {lightsOut ? (
                <Eye className="w-4 h-4 shrink-0" />
              ) : (
                <EyeOff className="w-4 h-4 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {lightsOut ? t.timer.lightsOn : t.timer.lightsOut}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Loud sync or mute error banner cleanly below <header> */}
      {(liveError || muteError) && (
        <div
          role="alert"
          className="relative z-20 w-full border-b border-accent/40 bg-desk-elevated/95 backdrop-blur-md px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <span className="stamp stamp-inverted shrink-0">
              {t.stamps.runtimeFault}
            </span>
            <span className="text-xs text-desk-ink break-words min-w-0">
              {liveError || muteError}
            </span>
          </div>
          <button
            type="button"
            disabled={!liveError && savingMute}
            onClick={handleErrorRetry}
            className="shrink-0 min-h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-accent text-accent-ink text-xs font-semibold pressable hover:opacity-90"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t.app.retry}
          </button>
        </div>
      )}

      {/* Workspace canvas + conditional 03:33 whisper footer — clears mobile bottom nav */}
      <div className="relative z-10 flex-1 flex flex-col w-full pb-[calc(60px+max(0.5rem,env(safe-area-inset-bottom)))] md:pb-0">
        <main className="flex-1 w-full">{children}</main>

        {/* Quiet 03:33 AM whisper lives cleanly at the bottom */}
        {deadHourWhisper && (
          <footer className="lights-out-rail w-full border-t border-desk-line bg-desk-surface/60 backdrop-blur-sm px-3 py-2 text-center">
            <p className="text-xs text-desk-muted">{t.telemetry.whisper333}</p>
          </footer>
        )}
      </div>

      {/* Fixed translucent mobile bottom nav bar (4 primary tabs + "بیشتر" overflow) */}
      <nav
        aria-label="منوی پایین"
        className="md:hidden lights-out-rail fixed bottom-0 inset-x-0 z-30 border-t border-desk-line bg-desk-elevated/90 backdrop-blur-lg shadow-[0_-12px_36px_rgba(0,0,0,0.35)] safe-bottom"
      >
        <div className="flex items-center gap-1 px-1.5 pt-1 min-h-[52px]">
          {primaryMobileNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={`m-${item.to}`}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `min-w-0 flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 px-1 rounded-xl text-xs whitespace-nowrap pressable transition-colors duration-150 ${
                    isActive
                      ? 'bg-accent-soft text-accent font-semibold'
                      : 'text-desk-muted font-medium hover:text-desk-ink'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate max-w-full leading-tight">{item.label}</span>
              </NavLink>
            );
          })}

          <div ref={moreContainerRef} className="relative min-w-0 flex-1 flex">
            {moreOpen && (
              <div
                id="mobile-more-menu"
                aria-label={t.nav.more}
                className="absolute bottom-full end-0 mb-2 min-w-[180px] rounded-2xl glass-panel p-1.5 rtl:origin-bottom-left ltr:origin-bottom-right transition-[opacity,transform] duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)] starting:opacity-0 starting:translate-y-1 starting:scale-[0.97]"
              >
                {overflowMobileNav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={`mm-${item.to}`}
                      to={item.to}
                      end={item.end}
                      onClick={() => setMoreOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 min-h-[44px] px-3.5 rounded-xl text-[13px] whitespace-nowrap pressable transition-colors duration-150 ${
                          isActive
                            ? 'bg-accent-soft text-accent font-semibold'
                            : 'text-desk-ink font-medium hover:bg-desk-elevated/80'
                        }`
                      }
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>
            )}

            <button
              ref={moreButtonRef}
              type="button"
              aria-expanded={moreOpen}
              aria-controls="mobile-more-menu"
              onClick={() => setMoreOpen((prev) => !prev)}
              className={`min-w-0 flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 px-1 rounded-xl text-xs whitespace-nowrap pressable transition-colors duration-150 ${
                moreOpen || isOverflowRouteActive
                  ? 'bg-accent-soft text-accent font-semibold'
                  : 'text-desk-muted font-medium hover:text-desk-ink'
              }`}
            >
              <MoreHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full leading-tight">{t.nav.more}</span>
            </button>
          </div>
        </div>
      </nav>
    </div>
  );
}
