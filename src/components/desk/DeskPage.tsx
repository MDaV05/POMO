import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ExamCountdownStrip } from '@/components/lessons/ExamCountdownStrip';
import { LessonsView } from '@/components/lessons/LessonsView';
import { UpcomingTaskStrip } from '@/components/calendar/UpcomingTaskStrip';
import { IncidentFeed } from '@/components/social/IncidentFeed';
import { LeaderboardView } from '@/components/social/LeaderboardView';
import { FocusTimerPanel } from '@/components/timer/FocusTimerPanel';
import { useSettings } from '@/contexts/SettingsContext';
import type { CalendarEventView } from '@/types/database';

type RailTab = 'dossier' | 'rollcall' | 'dispatch';

interface DrawerState {
  open: boolean;
  tab: RailTab;
}

const DRAWER_STORAGE_KEY = 'pomo_desk_drawer_v1';
const DEFAULT_DRAWER_STATE: DrawerState = { open: false, tab: 'dossier' };

function isRailTab(value: unknown): value is RailTab {
  return value === 'dossier' || value === 'rollcall' || value === 'dispatch';
}

function loadDrawerState(): DrawerState {
  try {
    const raw = window.localStorage.getItem(DRAWER_STORAGE_KEY);
    if (!raw) return DEFAULT_DRAWER_STATE;
    const parsed = JSON.parse(raw) as Partial<DrawerState>;
    return {
      open: typeof parsed.open === 'boolean' ? parsed.open : false,
      tab: isRailTab(parsed.tab) ? parsed.tab : 'dossier',
    };
  } catch {
    return DEFAULT_DRAWER_STATE;
  }
}

function saveDrawerState(state: DrawerState): void {
  try {
    window.localStorage.setItem(DRAWER_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota/privacy-mode errors for non-critical layout preference.
  }
}

export function buildFocusUrl(
  lessonId?: string | null,
  subjectId?: string | null,
  eventId?: string | null
): string {
  const params = new URLSearchParams();
  if (lessonId) {
    params.set('lesson', lessonId);
  }
  if (subjectId) {
    params.set('subject', subjectId);
  }
  if (eventId) {
    params.set('event', eventId);
  }
  const query = params.toString();
  return query ? `/?${query}` : '/';
}

export function DeskPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t } = useSettings();
  const [drawerState, setDrawerState] = useState<DrawerState>(loadDrawerState);
  const drawerRef = useRef<HTMLElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef<boolean>(false);

  const { open: drawerOpen, tab: activeTab } = drawerState;

  useEffect(() => {
    saveDrawerState(drawerState);
  }, [drawerState]);

  const closeDrawer = useCallback(() => {
    setDrawerState((prev) => (prev.open ? { ...prev, open: false } : prev));
  }, []);

  const toggleDrawer = useCallback(() => {
    setDrawerState((prev) => ({ ...prev, open: !prev.open }));
  }, []);

  // Move focus into the drawer on open and restore to the dock trigger on close
  useEffect(() => {
    if (drawerOpen && !wasOpenRef.current) {
      window.requestAnimationFrame(() => {
        closeBtnRef.current?.focus();
      });
    } else if (!drawerOpen && wasOpenRef.current) {
      const panelBtn = document.querySelector<HTMLButtonElement>(
        'button[data-desk-panel-trigger="true"]'
      );
      panelBtn?.focus();
    }
    wasOpenRef.current = drawerOpen;
  }, [drawerOpen]);

  useEffect(() => {
    if (!drawerOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        closeDrawer();
        return;
      }

      if (event.key === 'Tab' && drawerRef.current) {
        const focusable = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);

        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (event.shiftKey) {
          if (!active || active === first || !drawerRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !drawerRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [drawerOpen, closeDrawer]);

  const initialLessonId = searchParams.get('lesson');
  const initialSubjectId = searchParams.get('subject');
  const initialEventId = searchParams.get('event');

  const handleStartFocusForLesson = useCallback(
    (lessonId: string, subjectId?: string) => {
      navigate(buildFocusUrl(lessonId, subjectId));
      closeDrawer();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [navigate, closeDrawer]
  );

  const handleStartFocusForEvent = useCallback(
    (event: CalendarEventView) => {
      navigate(buildFocusUrl(event.lesson_id, event.subject_id, event.id));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [navigate]
  );

  const handleSelectExamLesson = useCallback((lessonId: string) => {
    setDrawerState({ open: true, tab: 'dossier' });
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        const el = document.getElementById(`lesson-${lessonId}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 60);
    });
  }, []);

  const railTabs: Array<{ id: RailTab; label: string }> = [
    { id: 'dossier', label: t.lessons.dossierShort },
    { id: 'rollcall', label: t.leaderboard.rollCallShort },
    { id: 'dispatch', label: t.feed.heading },
  ];

  return (
    <div className="relative min-h-[calc(100dvh-52px)] w-full">
      {/* Full-canvas centered Focus Studio */}
      <FocusTimerPanel
        initialLessonId={initialLessonId}
        initialSubjectId={initialSubjectId}
        initialEventId={initialEventId}
        onOpenPanel={toggleDrawer}
        panelOpen={drawerOpen}
        upcomingSlot={
          <UpcomingTaskStrip
            variant="pill"
            onStartFocus={handleStartFocusForEvent}
          />
        }
      />

      {/* Portal drawer & backdrop to body so AppShell's z-30 header never covers the tab bar */}
      {createPortal(
        <>
          <div
            aria-hidden="true"
            onClick={closeDrawer}
            className={`fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px] transition-opacity duration-[220ms] ${
              drawerOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          />

          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label={t.desk.panelShort}
            aria-hidden={!drawerOpen}
            inert={!drawerOpen}
            style={{
              transition: 'transform 260ms var(--ease-out)',
            }}
            className={`glass-panel fixed inset-y-0 end-0 z-50 flex w-full max-w-[360px] flex-col border-s border-desk-line-strong sm:rounded-s-2xl ${
              drawerOpen
                ? 'translate-x-0'
                : 'pointer-events-none rtl:-translate-x-full ltr:translate-x-full'
            }`}
          >
            {/* Drawer header: pill segmented tab bar + close button */}
            <div className="flex shrink-0 items-center gap-2 border-b border-desk-line px-3 py-3">
              <nav
                aria-label={t.desk.sidebarSections}
                className="flex min-w-0 flex-1 items-center gap-1 rounded-full border border-desk-line bg-desk-bg/60 p-1"
              >
                {railTabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() =>
                        setDrawerState((prev) => ({ ...prev, tab: tab.id }))
                      }
                      className={`pressable flex min-h-9 min-w-0 flex-1 items-center justify-center rounded-full px-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                        isActive
                          ? 'bg-accent text-accent-ink'
                          : 'text-desk-muted hover:text-desk-ink'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </nav>

              <button
                ref={closeBtnRef}
                type="button"
                onClick={closeDrawer}
                aria-label={t.desk.closeSidebar}
                title={t.desk.closeSidebar}
                className="pressable inline-flex min-h-10 w-10 shrink-0 items-center justify-center rounded-full border border-desk-line bg-desk-bg/50 text-desk-muted transition-colors hover:border-desk-line-strong hover:text-desk-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <X className="size-4 shrink-0" aria-hidden="true" />
              </button>
            </div>

            {/* Scrollable drawer content */}
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
              {activeTab === 'dossier' && (
                <div className="space-y-4">
                  <ExamCountdownStrip
                    compact
                    onSelectLesson={handleSelectExamLesson}
                  />
                  <LessonsView
                    compact
                    onStartFocusForLesson={handleStartFocusForLesson}
                  />
                </div>
              )}

              {activeTab === 'rollcall' && <LeaderboardView compact />}

              {activeTab === 'dispatch' && <IncidentFeed compact limit={5} />}
            </div>
          </aside>
        </>,
        document.body
      )}
    </div>
  );
}
