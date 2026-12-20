import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { getTranslations, type IncidentDescriptor } from '@/lib/i18n';
import {
  createDefaultNotificationPrefs,
  normalizeNotificationPrefs,
  validateNotificationPrefs,
  type NotificationPrefs,
} from '@/lib/notificationPrefs';
import {
  evaluateRoastCandidate,
  loadRoastCooldowns,
  maybeSendBrowserNotification,
  recordRoastCooldown,
  type RoastCandidate,
} from '@/lib/roastEngine';
import { formatSupabaseError, getSupabaseClient } from '@/lib/supabase';
import type {
  ActiveSessionRow,
  CalendarEventInsert,
  CalendarEventUpdate,
  CalendarEventView,
  IncidentPayload,
  IncidentRow,
  Json,
  LeaderboardRow,
  LessonRow,
  ProfileRow,
  SubjectProgressRow,
  SubjectRow,
} from '@/types/database';

const INCIDENTS_LIMIT = 60;
const BANNER_AUTO_DISMISS_MS = 12_000;
const ROAST_EVAL_INTERVAL_MS = 60_000;
const ACTIVE_SESSIONS_POLL_INTERVAL_MS = 20_000;
const ACTIVE_SESSIONS_DEBOUNCE_MS = 400;
const LEADERBOARD_DEBOUNCE_MS = 2_000;

export interface ActiveBanner {
  source: 'incident' | 'roast';
  incident?: IncidentDescriptor;
  stamp?: string;
  message?: string;
  roastKey?: string;
  ctaLabel?: string;
  ctaPath?: string;
  sticky: boolean;
}

export interface SubjectProgressPatch {
  current_page?: number;
  is_done?: boolean;
}

export type CalendarEventFormPayload = Omit<
  CalendarEventInsert,
  'creator_id' | 'id' | 'created_at' | 'updated_at'
>;

export interface StudyLiveContextValue {
  profiles: ProfileRow[];
  profilesById: Record<string, ProfileRow>;
  lessons: LessonRow[];
  subjects: SubjectRow[];
  subjectsByLesson: Record<string, SubjectRow[]>;
  progressBySubject: Record<string, SubjectProgressRow>;
  activeSessions: ActiveSessionRow[];
  myActiveSession: ActiveSessionRow | null;
  weeklyLeaderboard: LeaderboardRow[];
  calendarEvents: CalendarEventView[];
  calendarEventsLoading: boolean;
  calendarEventsError: string | null;
  notificationPrefs: NotificationPrefs;
  notificationPrefsLoading: boolean;
  notificationPrefsError: string | null;
  incidents: IncidentRow[];
  activeBanner: ActiveBanner | null;
  dismissBanner: () => void;
  lastMySessionAt: string | null;
  loading: boolean;
  error: string | null;
  refreshAll: () => Promise<void>;
  refreshLessons: () => Promise<void>;
  refreshActiveSessions: () => Promise<void>;
  refreshWeeklyLeaderboard: () => Promise<void>;
  refreshCalendarEvents: () => Promise<void>;
  refreshNotificationPrefs: () => Promise<boolean>;
  saveNotificationPrefs: (
    next: NotificationPrefs
  ) => Promise<{ error: string | null }>;
  testNotificationBanner: (candidate: RoastCandidate) => {
    error: string | null;
  };
  refreshIncidents: () => Promise<void>;
  createCalendarEvent: (
    payload: CalendarEventFormPayload
  ) => Promise<{ error: string | null; eventId: string | null }>;
  updateCalendarEvent: (
    eventId: string,
    payload: CalendarEventUpdate
  ) => Promise<{ error: string | null }>;
  deleteCalendarEvent: (eventId: string) => Promise<{ error: string | null }>;
  joinCalendarEvent: (eventId: string) => Promise<{ error: string | null }>;
  leaveCalendarEvent: (eventId: string) => Promise<{ error: string | null }>;
  upsertSubjectProgress: (
    subjectId: string,
    patch: SubjectProgressPatch
  ) => Promise<{ error: string | null }>;
  pushBannerFromIncident: (desc: IncidentDescriptor) => void;
}

const StudyLiveContext = createContext<StudyLiveContextValue | null>(null);

function enrichIncidentDescriptor(
  row: IncidentRow,
  profilesById: Record<string, ProfileRow>
): IncidentDescriptor {
  const actor = row.actor_id ? profilesById[row.actor_id] : undefined;
  const target = row.target_id ? profilesById[row.target_id] : undefined;
  const payload: IncidentPayload = {
    ...row.payload,
    actor_name: row.payload.actor_name ?? actor?.display_name,
    actor_username: row.payload.actor_username ?? actor?.username,
    target_name: row.payload.target_name ?? target?.display_name,
    target_username: row.payload.target_username ?? target?.username,
  };
  return {
    event_type: row.event_type,
    payload,
  };
}

export function StudyLiveProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { user, profile, configured } = useAuth();

  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [lessons, setLessons] = useState<LessonRow[]>([]);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [progressBySubject, setProgressBySubject] = useState<
    Record<string, SubjectProgressRow>
  >({});
  const [activeSessions, setActiveSessions] = useState<ActiveSessionRow[]>([]);
  const [weeklyLeaderboard, setWeeklyLeaderboard] = useState<LeaderboardRow[]>(
    []
  );
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventView[]>([]);
  const [calendarEventsLoading, setCalendarEventsLoading] = useState(false);
  const [calendarEventsError, setCalendarEventsError] = useState<string | null>(
    null
  );
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPrefs>(
    () => createDefaultNotificationPrefs()
  );
  const [notificationPrefsLoading, setNotificationPrefsLoading] =
    useState<boolean>(false);
  const [notificationPrefsError, setNotificationPrefsError] = useState<
    string | null
  >(null);
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [activeBanner, setActiveBanner] = useState<ActiveBanner | null>(null);
  const [lastMySessionAt, setLastMySessionAt] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [roastTick, setRoastTick] = useState<number>(0);
  const [roastReadyUserId, setRoastReadyUserId] = useState<string | null>(null);

  const userId = user?.id ?? null;
  const currentUserIdRef = useRef<string | null>(userId);
  currentUserIdRef.current = userId;
  const prevUserIdRef = useRef<string | null>(null);
  const sessionGenRef = useRef<number>(0);
  const hasLoadedUserIdRef = useRef<string | null>(null);
  const refreshAllSeqRef = useRef<number>(0);
  const bannerTimerRef = useRef<number | null>(null);
  const activeSessionsDebounceRef = useRef<number | null>(null);
  const leaderboardDebounceRef = useRef<number | null>(null);
  const cooldownsRef = useRef<Record<string, number>>({});
  const activeBannerRef = useRef<ActiveBanner | null>(null);
  activeBannerRef.current = activeBanner;

  const profilesById = useMemo<Record<string, ProfileRow>>(() => {
    const map: Record<string, ProfileRow> = {};
    for (const p of profiles) {
      map[p.id] = p;
    }
    return map;
  }, [profiles]);

  const profilesByIdRef = useRef(profilesById);
  profilesByIdRef.current = profilesById;

  const alertsMutedRef = useRef<boolean>(profile?.alerts_muted ?? false);
  alertsMutedRef.current = profile?.alerts_muted ?? false;

  const subjectsByLesson = useMemo<Record<string, SubjectRow[]>>(() => {
    const map: Record<string, SubjectRow[]> = {};
    for (const subject of subjects) {
      if (!map[subject.lesson_id]) {
        map[subject.lesson_id] = [];
      }
      map[subject.lesson_id].push(subject);
    }
    return map;
  }, [subjects]);

  const myActiveSession = useMemo<ActiveSessionRow | null>(() => {
    if (!user) return null;
    return activeSessions.find((s) => s.user_id === user.id) ?? null;
  }, [activeSessions, user]);

  const clearBannerTimer = useCallback(() => {
    if (bannerTimerRef.current !== null) {
      window.clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
  }, []);

  const clearActiveSessionsDebounce = useCallback(() => {
    if (activeSessionsDebounceRef.current !== null) {
      window.clearTimeout(activeSessionsDebounceRef.current);
      activeSessionsDebounceRef.current = null;
    }
  }, []);

  const clearLeaderboardDebounce = useCallback(() => {
    if (leaderboardDebounceRef.current !== null) {
      window.clearTimeout(leaderboardDebounceRef.current);
      leaderboardDebounceRef.current = null;
    }
  }, []);

  const isCurrentSession = useCallback(
    (requestUserId: string, requestGen: number): boolean =>
      currentUserIdRef.current === requestUserId &&
      sessionGenRef.current === requestGen,
    []
  );

  const resetUserScopedState = useCallback(() => {
    hasLoadedUserIdRef.current = null;
    refreshAllSeqRef.current += 1;
    sessionGenRef.current += 1;
    cooldownsRef.current = {};
    clearBannerTimer();
    clearActiveSessionsDebounce();
    clearLeaderboardDebounce();
    setProfiles([]);
    setLessons([]);
    setSubjects([]);
    setProgressBySubject({});
    setActiveSessions([]);
    setWeeklyLeaderboard([]);
    setCalendarEvents([]);
    setCalendarEventsError(null);
    setCalendarEventsLoading(false);
    setNotificationPrefs(createDefaultNotificationPrefs());
    setNotificationPrefsError(null);
    setNotificationPrefsLoading(false);
    setIncidents([]);
    setActiveBanner(null);
    setLastMySessionAt(null);
    setRoastReadyUserId(null);
    setError(null);
    setLoading(false);
  }, [clearBannerTimer, clearActiveSessionsDebounce, clearLeaderboardDebounce]);

  const dismissBanner = useCallback(() => {
    clearBannerTimer();
    setActiveBanner(null);
  }, [clearBannerTimer]);

  const pushBannerFromIncident = useCallback(
    (desc: IncidentDescriptor) => {
      if (alertsMutedRef.current) return;
      // Do not silently clobber an active sticky roast banner with routine feed noise.
      if (activeBannerRef.current?.source === 'roast') return;
      clearBannerTimer();
      const sticky = desc.event_type === 'inactivity_threat';
      setActiveBanner({
        source: 'incident',
        incident: desc,
        sticky,
      });
      if (!sticky) {
        bannerTimerRef.current = window.setTimeout(() => {
          setActiveBanner((prev) => (prev?.source === 'incident' ? null : prev));
          bannerTimerRef.current = null;
        }, BANNER_AUTO_DISMISS_MS);
      }
    },
    [clearBannerTimer]
  );

  useEffect(() => clearBannerTimer, [clearBannerTimer]);

  const refreshWeeklyLeaderboard = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client || !userId) {
      setWeeklyLeaderboard([]);
      return;
    }

    const requestUserId = userId;
    const requestGen = sessionGenRef.current;
    const tzOffsetMinutes = -new Date().getTimezoneOffset();
    const { data, error: fetchError } = await client.rpc('get_leaderboard', {
      p_window: 'week',
      p_lesson_id: null,
      p_tz_offset_minutes: tzOffsetMinutes,
    });
    if (!isCurrentSession(requestUserId, requestGen)) return;
    if (fetchError) {
      setError(formatSupabaseError(fetchError));
      return;
    }
    setWeeklyLeaderboard(Array.isArray(data) ? data : []);
  }, [userId, isCurrentSession]);

  const scheduleLeaderboardRefresh = useCallback(() => {
    if (!userId) return;
    const scheduledUserId = userId;
    const scheduledGen = sessionGenRef.current;
    clearLeaderboardDebounce();
    leaderboardDebounceRef.current = window.setTimeout(() => {
      leaderboardDebounceRef.current = null;
      if (!isCurrentSession(scheduledUserId, scheduledGen)) return;
      void refreshWeeklyLeaderboard();
    }, LEADERBOARD_DEBOUNCE_MS);
  }, [userId, clearLeaderboardDebounce, isCurrentSession, refreshWeeklyLeaderboard]);

  useEffect(
    () => () => {
      clearActiveSessionsDebounce();
      clearLeaderboardDebounce();
    },
    [clearActiveSessionsDebounce, clearLeaderboardDebounce]
  );

  const refreshLessons = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client || !userId) return;

    const requestUserId = userId;
    const requestGen = sessionGenRef.current;
    const [lessonsRes, subjectsRes, progressRes] = await Promise.all([
      client
        .from('lessons')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      client
        .from('subjects')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      client.from('subject_progress').select('*').eq('user_id', requestUserId),
    ]);

    if (!isCurrentSession(requestUserId, requestGen)) return;
    if (lessonsRes.error) {
      setError(formatSupabaseError(lessonsRes.error));
      return;
    }
    if (subjectsRes.error) {
      setError(formatSupabaseError(subjectsRes.error));
      return;
    }
    if (progressRes.error) {
      setError(formatSupabaseError(progressRes.error));
      return;
    }

    setLessons(lessonsRes.data ?? []);
    setSubjects(subjectsRes.data ?? []);
    const progressMap: Record<string, SubjectProgressRow> = {};
    for (const row of progressRes.data ?? []) {
      progressMap[row.subject_id] = row;
    }
    setProgressBySubject(progressMap);
  }, [userId, isCurrentSession]);

  const refreshActiveSessions = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client || !userId) return;

    const requestUserId = userId;
    const requestGen = sessionGenRef.current;
    const { data, error: fetchError } = await client.rpc(
      'get_group_active_sessions'
    );

    if (!isCurrentSession(requestUserId, requestGen)) return;
    if (fetchError) {
      setError(formatSupabaseError(fetchError));
      return;
    }
    setActiveSessions(Array.isArray(data) ? data : []);
  }, [userId, isCurrentSession]);

  const scheduleActiveSessionsRefresh = useCallback(() => {
    if (!userId) return;
    const scheduledUserId = userId;
    const scheduledGen = sessionGenRef.current;
    clearActiveSessionsDebounce();
    activeSessionsDebounceRef.current = window.setTimeout(() => {
      activeSessionsDebounceRef.current = null;
      if (!isCurrentSession(scheduledUserId, scheduledGen)) return;
      void refreshActiveSessions();
    }, ACTIVE_SESSIONS_DEBOUNCE_MS);
  }, [userId, clearActiveSessionsDebounce, isCurrentSession, refreshActiveSessions]);

  const refreshLastMySessionAt = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client || !userId) return;

    const requestUserId = userId;
    const requestGen = sessionGenRef.current;
    const { data, error: fetchError } = await client
      .from('study_sessions')
      .select('ended_at')
      .eq('user_id', requestUserId)
      .eq('status', 'verified')
      .order('ended_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!isCurrentSession(requestUserId, requestGen) || fetchError) return;
    setLastMySessionAt(data?.ended_at ?? null);
  }, [userId, isCurrentSession]);

  const fetchCalendarEvents = useCallback(async (): Promise<string | null> => {
    const client = getSupabaseClient();
    if (!client || !userId) {
      setCalendarEvents([]);
      setCalendarEventsError(null);
      return null;
    }

    const requestUserId = userId;
    const requestGen = sessionGenRef.current;
    setCalendarEventsLoading(true);
    const { data, error: fetchError } = await client.rpc(
      'get_calendar_events'
    );
    if (!isCurrentSession(requestUserId, requestGen)) {
      return null;
    }
    if (fetchError) {
      const message = formatSupabaseError(fetchError);
      setCalendarEventsError(message);
      setCalendarEventsLoading(false);
      return message;
    }
    setCalendarEvents((data as CalendarEventView[] | null) ?? []);
    setCalendarEventsError(null);
    setCalendarEventsLoading(false);
    return null;
  }, [userId, isCurrentSession]);

  const refreshCalendarEvents = useCallback(async () => {
    await fetchCalendarEvents();
  }, [fetchCalendarEvents]);

  const refreshIncidents = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client || !userId) return;

    const requestUserId = userId;
    const requestGen = sessionGenRef.current;
    const { data, error: fetchError } = await client
      .from('incidents')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(INCIDENTS_LIMIT);

    if (!isCurrentSession(requestUserId, requestGen)) return;
    if (fetchError) {
      setError(formatSupabaseError(fetchError));
      return;
    }
    setIncidents(data ?? []);
  }, [userId, isCurrentSession]);

  const refreshNotificationPrefs = useCallback(async (): Promise<boolean> => {
    const client = getSupabaseClient();
    if (!client || !userId) {
      setNotificationPrefs(createDefaultNotificationPrefs());
      setNotificationPrefsError(null);
      return false;
    }

    const requestUserId = userId;
    const requestGen = sessionGenRef.current;
    setNotificationPrefsLoading(true);
    const { data, error: fetchError } = await client
      .from('user_notification_prefs')
      .select('prefs')
      .eq('user_id', requestUserId)
      .maybeSingle();

    if (!isCurrentSession(requestUserId, requestGen)) return false;
    if (fetchError) {
      setNotificationPrefsError(formatSupabaseError(fetchError));
      setNotificationPrefsLoading(false);
      return false;
    }

    setNotificationPrefs(
      data ? normalizeNotificationPrefs(data.prefs) : createDefaultNotificationPrefs()
    );
    setNotificationPrefsError(null);
    setNotificationPrefsLoading(false);
    if (hasLoadedUserIdRef.current === requestUserId) {
      setRoastReadyUserId(requestUserId);
    }
    return true;
  }, [userId, isCurrentSession]);

  const saveNotificationPrefs = useCallback(
    async (next: NotificationPrefs): Promise<{ error: string | null }> => {
      const client = getSupabaseClient();
      if (!client || !user) {
        return { error: 'وارد حساب کاربری نشده‌اید.' };
      }

      const requestUserId = user.id;
      const requestGen = sessionGenRef.current;
      const validated = validateNotificationPrefs(next);
      if (!validated.ok) {
        return {
          error: `تنظیم اعلان نامعتبر است: \u2066${validated.issuePath}\u2069`,
        };
      }

      const { data, error: saveError } = await client
        .from('user_notification_prefs')
        .upsert(
          {
            user_id: requestUserId,
            prefs: validated.data as unknown as Record<string, Json>,
          },
          { onConflict: 'user_id' }
        )
        .select('prefs')
        .single();

      if (!isCurrentSession(requestUserId, requestGen)) {
        return { error: null };
      }
      if (saveError) {
        const message = formatSupabaseError(saveError);
        setNotificationPrefsError(message);
        return { error: message };
      }

      setNotificationPrefs(normalizeNotificationPrefs(data.prefs));
      setNotificationPrefsError(null);
      if (hasLoadedUserIdRef.current === requestUserId) {
        setRoastReadyUserId(requestUserId);
      }
      return { error: null };
    },
    [user, isCurrentSession]
  );

  const testNotificationBanner = useCallback(
    (candidate: RoastCandidate): { error: string | null } => {
      clearBannerTimer();
      setActiveBanner({
        source: 'roast',
        stamp: candidate.stamp,
        message: candidate.message,
        roastKey: candidate.key,
        ctaLabel: candidate.ctaLabel,
        ctaPath: candidate.ctaPath,
        sticky: true,
      });
      const notifResult = maybeSendBrowserNotification(candidate, {
        onNavigate: (path) => navigate(path),
        forceWhenFocused: true,
        userId: user?.id,
      });
      return { error: notifResult.error };
    },
    [clearBannerTimer, navigate, user?.id]
  );

  const refreshAll = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client || !userId) return;

    const requestUserId = userId;
    const requestGen = sessionGenRef.current;
    const seq = ++refreshAllSeqRef.current;
    setLoading(true);
    setError(null);

    const [
      profilesRes,
      lessonsRes,
      subjectsRes,
      progressRes,
      activeRes,
      incidentsRes,
      lastSessionRes,
    ] = await Promise.all([
      client.from('profiles').select('*').order('username', { ascending: true }),
      client
        .from('lessons')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      client
        .from('subjects')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      client.from('subject_progress').select('*').eq('user_id', requestUserId),
      client.rpc('get_group_active_sessions'),
      client
        .from('incidents')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(INCIDENTS_LIMIT),
      client
        .from('study_sessions')
        .select('ended_at')
        .eq('user_id', requestUserId)
        .eq('status', 'verified')
        .order('ended_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (
      !isCurrentSession(requestUserId, requestGen) ||
      refreshAllSeqRef.current !== seq
    ) {
      return;
    }

    const firstError =
      profilesRes.error ||
      lessonsRes.error ||
      subjectsRes.error ||
      progressRes.error ||
      activeRes.error ||
      incidentsRes.error ||
      lastSessionRes.error;

    if (firstError) {
      setError(formatSupabaseError(firstError));
      setLoading(false);
      return;
    }

    setProfiles(profilesRes.data ?? []);
    setLessons(lessonsRes.data ?? []);
    setSubjects(subjectsRes.data ?? []);

    const progressMap: Record<string, SubjectProgressRow> = {};
    for (const row of progressRes.data ?? []) {
      progressMap[row.subject_id] = row;
    }
    setProgressBySubject(progressMap);

    setActiveSessions(Array.isArray(activeRes.data) ? activeRes.data : []);
    setIncidents(incidentsRes.data ?? []);
    setLastMySessionAt(lastSessionRes.data?.ended_at ?? null);
    hasLoadedUserIdRef.current = requestUserId;
    setLoading(false);
    void Promise.allSettled([
      fetchCalendarEvents(),
      refreshWeeklyLeaderboard(),
      refreshNotificationPrefs(),
    ]).then(([calendarRes, , prefsRes]) => {
      if (
        hasLoadedUserIdRef.current !== requestUserId ||
        !isCurrentSession(requestUserId, requestGen) ||
        refreshAllSeqRef.current !== seq
      ) {
        return;
      }
      if (calendarRes.status === 'fulfilled' && calendarRes.value) {
        setError((prev) => prev ?? calendarRes.value);
      } else if (calendarRes.status === 'rejected') {
        const message = formatSupabaseError(calendarRes.reason);
        setError((prev) => prev ?? message);
      }
      if (prefsRes.status === 'fulfilled' && prefsRes.value === true) {
        setRoastReadyUserId(requestUserId);
      }
    });
  }, [
    userId,
    isCurrentSession,
    fetchCalendarEvents,
    refreshWeeklyLeaderboard,
    refreshNotificationPrefs,
  ]);

  // Reset all user-scoped state whenever the active userId changes (including
  // direct A->B session swaps); fetch + subscribe when authenticated.
  useEffect(() => {
    const client = getSupabaseClient();
    const prevUserId = prevUserIdRef.current;
    const nextEffectiveUserId = configured && client ? userId : null;
    const userChanged = prevUserId !== nextEffectiveUserId;
    prevUserIdRef.current = nextEffectiveUserId;

    if (userChanged) {
      resetUserScopedState();
    }

    if (!nextEffectiveUserId || !client) {
      if (!userChanged) {
        resetUserScopedState();
      }
      return;
    }

    const subscribedUserId = nextEffectiveUserId;
    const subscribedGen = sessionGenRef.current;
    cooldownsRef.current = loadRoastCooldowns(
      Date.now(),
      undefined,
      subscribedUserId
    );
    void refreshAll();

    const channel = client
      .channel(`pomo-live-${subscribedUserId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'calendar_events' },
        () => {
          if (!isCurrentSession(subscribedUserId, subscribedGen)) return;
          void refreshCalendarEvents();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'calendar_event_participants',
        },
        () => {
          if (!isCurrentSession(subscribedUserId, subscribedGen)) return;
          void refreshCalendarEvents();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'user_notification_prefs',
          filter: `user_id=eq.${subscribedUserId}`,
        },
        (payload) => {
          if (!isCurrentSession(subscribedUserId, subscribedGen)) return;
          if (payload.eventType === 'DELETE') {
            setNotificationPrefs(createDefaultNotificationPrefs());
          } else {
            const nextRow = payload.new as { prefs?: unknown };
            setNotificationPrefs(normalizeNotificationPrefs(nextRow?.prefs));
          }
          setNotificationPrefsError(null);
          if (hasLoadedUserIdRef.current === subscribedUserId) {
            setRoastReadyUserId(subscribedUserId);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'incidents' },
        (payload) => {
          if (!isCurrentSession(subscribedUserId, subscribedGen)) return;
          const nextIncident = payload.new as IncidentRow;
          setIncidents((prev) => {
            if (prev.some((item) => item.id === nextIncident.id)) {
              return prev;
            }
            return [nextIncident, ...prev].slice(0, INCIDENTS_LIMIT);
          });

          if (
            nextIncident.event_type === 'session_verified' ||
            nextIncident.event_type === 'session_signal_lost' ||
            nextIncident.event_type === 'solidarity_ping'
          ) {
            scheduleActiveSessionsRefresh();
          }
          if (
            nextIncident.event_type === 'session_verified' ||
            nextIncident.event_type === 'session_signal_lost'
          ) {
            scheduleLeaderboardRefresh();
          }

          if (
            nextIncident.event_type === 'session_verified' &&
            nextIncident.actor_id === subscribedUserId
          ) {
            setLastMySessionAt((prev) =>
              !prev || nextIncident.created_at > prev
                ? nextIncident.created_at
                : prev
            );
            void refreshLastMySessionAt();
          }

          if (!alertsMutedRef.current) {
            const enriched = enrichIncidentDescriptor(
              nextIncident,
              profilesByIdRef.current
            );
            pushBannerFromIncident(enriched);
          }
        }
      )
      .subscribe((status) => {
        if (!isCurrentSession(subscribedUserId, subscribedGen)) return;
        if (status === 'CHANNEL_ERROR') {
          setError('ارتباط زنده قطع شد. برای همگام‌سازی دوباره روی تلاش مجدد بزنید.');
        }
      });

    // `active_sessions` is excluded from Realtime for privacy; poll the masked
    // RPC lightly while the tab is visible to keep peer presence fresh.
    const activePollIntervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshActiveSessions();
      }
    }, ACTIVE_SESSIONS_POLL_INTERVAL_MS);
    const handleActiveVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshActiveSessions();
      }
    };
    document.addEventListener('visibilitychange', handleActiveVisibility);

    return () => {
      window.clearInterval(activePollIntervalId);
      document.removeEventListener('visibilitychange', handleActiveVisibility);
      clearActiveSessionsDebounce();
      clearLeaderboardDebounce();
      void client.removeChannel(channel);
    };
  }, [
    configured,
    userId,
    isCurrentSession,
    resetUserScopedState,
    refreshAll,
    refreshActiveSessions,
    refreshCalendarEvents,
    refreshLastMySessionAt,
    scheduleActiveSessionsRefresh,
    scheduleLeaderboardRefresh,
    pushBannerFromIncident,
    clearActiveSessionsDebounce,
    clearLeaderboardDebounce,
  ]);

  // Periodic tick + visibility wake-up for personalized roast evaluation.
  useEffect(() => {
    if (!user) return;
    const intervalId = window.setInterval(() => {
      setRoastTick((prev) => prev + 1);
    }, ROAST_EVAL_INTERVAL_MS);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setRoastTick((prev) => prev + 1);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [user]);

  // Evaluate prioritized private roasts while idle (never during an active session
  // or when muted; cooldowns persist per browser in localStorage).
  useEffect(() => {
    if (
      !user ||
      !profile ||
      loading ||
      hasLoadedUserIdRef.current !== user.id ||
      roastReadyUserId !== user.id
    ) {
      return;
    }

    if (
      profile.alerts_muted ||
      (notificationPrefs.suppressWhileStudying && myActiveSession)
    ) {
      if (activeBannerRef.current?.source === 'roast') {
        clearBannerTimer();
        setActiveBanner(null);
      }
      return;
    }

    if (activeBannerRef.current !== null) return;

    const nowMs = Date.now();
    const candidate = evaluateRoastCandidate({
      userId: user.id,
      userDisplayName: profile.display_name,
      hostilityMode: profile.hostility_mode,
      alertsMuted: profile.alerts_muted,
      myActiveSession,
      lessons,
      subjectsByLesson,
      progressBySubject,
      weeklyLeaderboard,
      activeSessions,
      profilesById,
      calendarEvents,
      lastMySessionAt,
      afkCount: profile.afk_count,
      nowMs,
      cooldowns: cooldownsRef.current,
      prefs: notificationPrefs,
    });

    if (!candidate) return;

    cooldownsRef.current = recordRoastCooldown(
      cooldownsRef.current,
      candidate.key,
      nowMs,
      undefined,
      user.id
    );
    clearBannerTimer();
    setActiveBanner({
      source: 'roast',
      stamp: candidate.stamp,
      message: candidate.message,
      roastKey: candidate.key,
      ctaLabel: candidate.ctaLabel,
      ctaPath: candidate.ctaPath,
      sticky: true,
    });

    const notifResult = maybeSendBrowserNotification(candidate, {
      onNavigate: (path) => navigate(path),
      userId: user.id,
    });
    if (notifResult.error) {
      setError(notifResult.error);
    }
  }, [
    user,
    profile,
    loading,
    roastReadyUserId,
    roastTick,
    lessons,
    subjectsByLesson,
    progressBySubject,
    weeklyLeaderboard,
    activeSessions,
    profilesById,
    calendarEvents,
    lastMySessionAt,
    myActiveSession,
    notificationPrefs,
    clearBannerTimer,
    navigate,
  ]);

  const upsertSubjectProgress = useCallback(
    async (
      subjectId: string,
      patch: SubjectProgressPatch
    ): Promise<{ error: string | null }> => {
      const client = getSupabaseClient();
      if (!client || !user) {
        return { error: 'وارد حساب کاربری نشده‌اید.' };
      }

      const requestUserId = user.id;
      const requestGen = sessionGenRef.current;
      const subject = subjects.find((s) => s.id === subjectId);
      const existing = progressBySubject[subjectId];
      const maxPages = subject?.total_pages ?? 5000;

      const nextIsDone = patch.is_done ?? existing?.is_done ?? false;
      let nextPage = patch.current_page ?? existing?.current_page ?? 0;

      if (patch.is_done === true && patch.current_page === undefined && subject) {
        nextPage = subject.total_pages;
      }
      nextPage = Math.max(0, Math.min(maxPages, Math.floor(nextPage)));

      const { data, error: upsertError } = await client
        .from('subject_progress')
        .upsert(
          {
            user_id: requestUserId,
            subject_id: subjectId,
            current_page: nextPage,
            is_done: nextIsDone,
          },
          { onConflict: 'user_id,subject_id' }
        )
        .select('*')
        .single();

      if (!isCurrentSession(requestUserId, requestGen)) {
        return { error: null };
      }
      if (upsertError) {
        return { error: formatSupabaseError(upsertError) };
      }

      setProgressBySubject((prev) => ({
        ...prev,
        [subjectId]: data,
      }));
      return { error: null };
    },
    [user, subjects, progressBySubject, isCurrentSession]
  );

  const createCalendarEvent = useCallback(
    async (
      payload: CalendarEventFormPayload
    ): Promise<{ error: string | null; eventId: string | null }> => {
      const client = getSupabaseClient();
      if (!client || !user) {
        return { error: getTranslations().err.notAuthenticated, eventId: null };
      }
      const { data, error: insertError } = await client
        .from('calendar_events')
        .insert({
          creator_id: user.id,
          title: payload.title,
          notes: payload.notes ?? null,
          starts_at: payload.starts_at,
          ends_at: payload.ends_at,
          is_public: payload.is_public ?? false,
          lesson_id: payload.lesson_id ?? null,
          subject_id: payload.subject_id ?? null,
        })
        .select('id')
        .single();
      if (insertError) {
        return { error: formatSupabaseError(insertError), eventId: null };
      }
      await refreshCalendarEvents();
      return { error: null, eventId: data?.id ?? null };
    },
    [user, refreshCalendarEvents]
  );

  const updateCalendarEvent = useCallback(
    async (
      eventId: string,
      payload: CalendarEventUpdate
    ): Promise<{ error: string | null }> => {
      const client = getSupabaseClient();
      if (!client || !user) {
        return { error: getTranslations().err.notAuthenticated };
      }
      const patch: CalendarEventUpdate = {};
      if (payload.title !== undefined) patch.title = payload.title;
      if (payload.notes !== undefined) patch.notes = payload.notes;
      if (payload.starts_at !== undefined) patch.starts_at = payload.starts_at;
      if (payload.ends_at !== undefined) patch.ends_at = payload.ends_at;
      if (payload.is_public !== undefined) patch.is_public = payload.is_public;
      if (payload.lesson_id !== undefined) patch.lesson_id = payload.lesson_id;
      if (payload.subject_id !== undefined) patch.subject_id = payload.subject_id;
      if (Object.keys(patch).length === 0) {
        return { error: null };
      }
      const { data, error: updateError } = await client
        .from('calendar_events')
        .update(patch)
        .eq('id', eventId)
        .select('id');
      if (updateError) {
        return { error: formatSupabaseError(updateError) };
      }
      if (!data || data.length === 0) {
        return { error: 'EVENT_NOT_FOUND' };
      }
      await refreshCalendarEvents();
      return { error: null };
    },
    [user, refreshCalendarEvents]
  );

  const deleteCalendarEvent = useCallback(
    async (eventId: string): Promise<{ error: string | null }> => {
      const client = getSupabaseClient();
      if (!client || !user) {
        return { error: getTranslations().err.notAuthenticated };
      }
      const { data, error: deleteError } = await client
        .from('calendar_events')
        .delete()
        .eq('id', eventId)
        .select('id');
      if (deleteError) {
        return { error: formatSupabaseError(deleteError) };
      }
      if (!data || data.length === 0) {
        return { error: 'EVENT_NOT_FOUND' };
      }
      await refreshCalendarEvents();
      return { error: null };
    },
    [user, refreshCalendarEvents]
  );

  const joinCalendarEvent = useCallback(
    async (eventId: string): Promise<{ error: string | null }> => {
      const client = getSupabaseClient();
      if (!client || !user) {
        return { error: getTranslations().err.notAuthenticated };
      }
      const { error: insertError } = await client
        .from('calendar_event_participants')
        .insert({ event_id: eventId, user_id: user.id });
      if (insertError) {
        return { error: formatSupabaseError(insertError) };
      }
      await refreshCalendarEvents();
      return { error: null };
    },
    [user, refreshCalendarEvents]
  );

  const leaveCalendarEvent = useCallback(
    async (eventId: string): Promise<{ error: string | null }> => {
      const client = getSupabaseClient();
      if (!client || !user) {
        return { error: getTranslations().err.notAuthenticated };
      }
      const { data, error: deleteError } = await client
        .from('calendar_event_participants')
        .delete()
        .eq('event_id', eventId)
        .eq('user_id', user.id)
        .select('event_id');
      if (deleteError) {
        return { error: formatSupabaseError(deleteError) };
      }
      if (!data || data.length === 0) {
        return { error: 'EVENT_NOT_FOUND' };
      }
      await refreshCalendarEvents();
      return { error: null };
    },
    [user, refreshCalendarEvents]
  );

  const value = useMemo<StudyLiveContextValue>(
    () => ({
      profiles,
      profilesById,
      lessons,
      subjects,
      subjectsByLesson,
      progressBySubject,
      activeSessions,
      myActiveSession,
      weeklyLeaderboard,
      calendarEvents,
      calendarEventsLoading,
      calendarEventsError,
      notificationPrefs,
      notificationPrefsLoading,
      notificationPrefsError,
      incidents,
      activeBanner,
      dismissBanner,
      lastMySessionAt,
      loading,
      error,
      refreshAll,
      refreshLessons,
      refreshActiveSessions,
      refreshWeeklyLeaderboard,
      refreshCalendarEvents,
      refreshNotificationPrefs,
      saveNotificationPrefs,
      testNotificationBanner,
      refreshIncidents,
      createCalendarEvent,
      updateCalendarEvent,
      deleteCalendarEvent,
      joinCalendarEvent,
      leaveCalendarEvent,
      upsertSubjectProgress,
      pushBannerFromIncident,
    }),
    [
      profiles,
      profilesById,
      lessons,
      subjects,
      subjectsByLesson,
      progressBySubject,
      activeSessions,
      myActiveSession,
      weeklyLeaderboard,
      calendarEvents,
      calendarEventsLoading,
      calendarEventsError,
      notificationPrefs,
      notificationPrefsLoading,
      notificationPrefsError,
      incidents,
      activeBanner,
      dismissBanner,
      lastMySessionAt,
      loading,
      error,
      refreshAll,
      refreshLessons,
      refreshActiveSessions,
      refreshWeeklyLeaderboard,
      refreshCalendarEvents,
      refreshNotificationPrefs,
      saveNotificationPrefs,
      testNotificationBanner,
      refreshIncidents,
      createCalendarEvent,
      updateCalendarEvent,
      deleteCalendarEvent,
      joinCalendarEvent,
      leaveCalendarEvent,
      upsertSubjectProgress,
      pushBannerFromIncident,
    ]
  );

  return (
    <StudyLiveContext.Provider value={value}>{children}</StudyLiveContext.Provider>
  );
}

export function useStudyLive(): StudyLiveContextValue {
  const ctx = useContext(StudyLiveContext);
  if (!ctx) {
    throw new Error('useStudyLive must be used inside <StudyLiveProvider>.');
  }
  return ctx;
}
