import { Suspense, lazy, useCallback, useState } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useNavigate,
} from 'react-router-dom';
import { AlertTriangle, LogOut, RotateCcw } from 'lucide-react';
import { MidnightCheckpoint } from '@/components/auth/MidnightCheckpoint';
import { DeskPage, buildFocusUrl } from '@/components/desk/DeskPage';
import { AppShell } from '@/components/layout/AppShell';
import { ErrorBoundary } from '@/components/layout/ErrorBoundary';
import { PomoLogo } from '@/components/layout/PomoLogo';
import { LessonsView } from '@/components/lessons/LessonsView';
import { IncidentFeed } from '@/components/social/IncidentFeed';
import { LeaderboardView } from '@/components/social/LeaderboardView';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { SettingsProvider, useSettings } from '@/contexts/SettingsContext';
import { StudyLiveProvider } from '@/contexts/StudyLiveContext';
import type { CalendarEventView } from '@/types/database';

const AdminPanelPage = lazy(() =>
  import('@/components/admin/AdminPanelPage').then((m) => ({
    default: m.AdminPanelPage,
  }))
);
const CalendarPage = lazy(() =>
  import('@/components/calendar/CalendarPage').then((m) => ({
    default: m.CalendarPage,
  }))
);
const NotificationStudioPage = lazy(() =>
  import('@/components/notifications/NotificationStudioPage').then((m) => ({
    default: m.NotificationStudioPage,
  }))
);
const ProfileSettingsPage = lazy(() =>
  import('@/components/profile/ProfileSettingsPage').then((m) => ({
    default: m.ProfileSettingsPage,
  }))
);

function RouteLoadingFallback() {
  const { t } = useSettings();
  return (
    <div
      aria-busy="true"
      className="flex min-h-[40dvh] w-full items-center justify-center px-4 py-12"
    >
      <div className="glass-panel flex flex-col items-center gap-2 rounded-2xl px-8 py-6">
        <p className="animate-pulse-soft font-sans text-sm text-desk-muted">
          {t.app.loading}
        </p>
      </div>
    </div>
  );
}

function LoadingDeskScreen() {
  const { t } = useSettings();
  return (
    <div className="relative min-h-dvh bg-desk-bg text-desk-ink">
      <div className="scene-backdrop" aria-hidden="true" />
      <div className="overlay-grain" aria-hidden="true" />

      <main
        aria-busy="true"
        className="relative z-10 flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center"
      >
        <div className="glass-panel flex flex-col items-center gap-3 rounded-2xl px-10 py-8">
          <PomoLogo size={56} />
          <p className="animate-pulse-soft font-sans text-sm text-desk-muted">
            {t.app.loading}
          </p>
        </div>
      </main>
    </div>
  );
}

function ProfileLoadErrorScreen({
  error,
  onRetry,
  onSignOut,
}: {
  error: string;
  onRetry: () => Promise<void>;
  onSignOut: () => Promise<void>;
}) {
  const { t } = useSettings();
  const [retrying, setRetrying] = useState(false);

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="relative min-h-dvh bg-desk-bg text-desk-ink">
      <div className="scene-backdrop" aria-hidden="true" />
      <div className="overlay-grain" aria-hidden="true" />

      <main
        role="alert"
        className="relative z-10 mx-auto flex min-h-dvh max-w-xl flex-col items-start justify-center px-4 py-12"
      >
        <div className="glass-panel w-full space-y-5 rounded-2xl p-6 sm:p-8">
          <span className="inline-flex items-center rounded-full border border-accent/40 bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
            {t.stamps.profileError}
          </span>

          <h1 className="font-display-tight flex items-center gap-2.5 text-2xl font-semibold text-desk-ink sm:text-3xl">
            <AlertTriangle className="size-6 shrink-0 text-accent" aria-hidden="true" />
            <span>{t.err.recordReadFail}</span>
          </h1>

          <p className="max-w-prose text-sm text-desk-muted">
            هنوز وارد حسابت هستی اما اطلاعات پروفایل از سرور خوانده نشد. دوباره تلاش کن یا خارج شو.
          </p>

          <pre
            dir="ltr"
            className="font-telemetry w-full overflow-x-auto rounded-xl border border-desk-line bg-desk-bg/65 p-4 text-xs text-desk-ink whitespace-pre-wrap break-words"
          >
            {error}
          </pre>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={retrying}
              onClick={() => {
                void handleRetry();
              }}
              className="pressable inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-5 py-2 font-sans text-sm font-semibold text-accent-ink transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
            >
              <RotateCcw className="size-4 shrink-0" aria-hidden="true" />
              <span>{t.app.retry}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void onSignOut();
              }}
              className="pressable inline-flex min-h-11 items-center gap-2 rounded-xl border border-desk-line-strong bg-desk-elevated/70 px-5 py-2 font-sans text-sm font-semibold text-desk-ink transition-colors hover:border-desk-ink/40 hover:bg-desk-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <LogOut className="size-4 shrink-0 rtl-flip" aria-hidden="true" />
              <span>{t.nav.signOut}</span>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

function AuthenticatedRoutes() {
  const navigate = useNavigate();

  const handleStartFocusForLesson = useCallback(
    (lessonId: string, subjectId?: string) => {
      navigate(buildFocusUrl(lessonId, subjectId));
    },
    [navigate]
  );

  const handleStartFocusForEvent = useCallback(
    (event: CalendarEventView) => {
      navigate(buildFocusUrl(event.lesson_id, event.subject_id, event.id));
    },
    [navigate]
  );

  return (
    <AppShell>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/" element={<DeskPage />} />
          <Route
            path="/lessons"
            element={
              <LessonsView onStartFocusForLesson={handleStartFocusForLesson} />
            }
          />
          <Route
            path="/calendar"
            element={
              <CalendarPage onStartFocusForEvent={handleStartFocusForEvent} />
            }
          />
          <Route path="/leaderboard" element={<LeaderboardView />} />
          <Route path="/feed" element={<IncidentFeed />} />
          <Route path="/notifications" element={<NotificationStudioPage />} />
          <Route path="/profile" element={<ProfileSettingsPage />} />
          <Route path="/admin" element={<AdminPanelPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}

function AppGate() {
  const {
    configured,
    session,
    user,
    profile,
    profileError,
    loading,
    refreshProfile,
    signOut,
  } = useAuth();

  if (loading) {
    return <LoadingDeskScreen />;
  }

  if (configured && session && !profile && profileError) {
    return (
      <ProfileLoadErrorScreen
        error={profileError}
        onRetry={refreshProfile}
        onSignOut={signOut}
      />
    );
  }

  if (!configured || !session || !user || !profile || profile.id !== user.id) {
    return <MidnightCheckpoint />;
  }

  return <AuthenticatedRoutes key={user.id} />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <SettingsProvider>
          <AuthProvider>
            <StudyLiveProvider>
              <AppGate />
            </StudyLiveProvider>
          </AuthProvider>
        </SettingsProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
