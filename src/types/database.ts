export type Locale = 'en' | 'fa';

export type HostilityMode = 'quiet' | 'passive_aggressive' | 'unhinged';
export type SessionMode = 'pomodoro' | 'stopwatch';
export type StudySessionStatus = 'verified' | 'signal_lost';
export type TimeWindow = 'today' | 'week' | 'all_time';

export type DbIncidentEventType =
  | 'session_verified'
  | 'session_signal_lost'
  | 'rank_overtaken'
  | 'subject_completed'
  | 'solidarity_ping';

/** Includes client-evaluated `inactivity_threat` alongside persisted DB events. */
export type IncidentEventType = DbIncidentEventType | 'inactivity_threat';

export type NightTitleKey =
  | 'daywalker'
  | 'night_owl'
  | 'insomniac'
  | 'phantom_4am';

export type JsonObject = {
  [key: string]: Json | undefined;
};
export type Json = string | number | boolean | null | JsonObject | Json[];

/* -------------------------------------------------------------------------- */
/*                                Public Tables                               */
/* -------------------------------------------------------------------------- */
/* NOTE: `@supabase/postgrest-js` requires table Row/Insert/Update and RPC    */
/* Args to satisfy `Record<string, unknown>`. Use `type` aliases (not         */
/* `interface` declarations without index signatures) so implicit index       */
/* signatures remain intact under TypeScript strict checking.                 */

export type ProfileRow = {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  is_admin: boolean;
  hostility_mode: HostilityMode;
  alerts_muted: boolean;
  timezone: string;
  afk_count: number;
  created_at: string;
};

export type ProfileInsert = {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string | null;
  is_admin?: boolean;
  hostility_mode?: HostilityMode;
  alerts_muted?: boolean;
  timezone?: string;
  afk_count?: number;
  created_at?: string;
};

export type ProfileUpdate = {
  display_name?: string;
  avatar_url?: string | null;
  hostility_mode?: HostilityMode;
  alerts_muted?: boolean;
  timezone?: string;
};

export type LessonRow = {
  id: string;
  title: string;
  code: string;
  is_default: boolean;
  is_shared: boolean;
  created_by: string | null;
  exam_at: string | null;
  sort_order: number;
  created_at: string;
};

export type LessonInsert = {
  id?: string;
  title: string;
  code: string;
  is_default?: boolean;
  is_shared?: boolean;
  created_by?: string | null;
  exam_at?: string | null;
  sort_order?: number;
};

export type LessonUpdate = {
  title?: string;
  code?: string;
  is_shared?: boolean;
  exam_at?: string | null;
  sort_order?: number;
};

export type SubjectRow = {
  id: string;
  lesson_id: string;
  title: string;
  total_pages: number;
  sort_order: number;
  created_at: string;
};

export type SubjectInsert = {
  id?: string;
  lesson_id: string;
  title: string;
  total_pages: number;
  sort_order?: number;
};

export type SubjectUpdate = {
  title?: string;
  total_pages?: number;
  sort_order?: number;
};

export type SubjectProgressRow = {
  user_id: string;
  subject_id: string;
  current_page: number;
  is_done: boolean;
  updated_at: string;
};

export type SubjectProgressUpsert = {
  user_id: string;
  subject_id: string;
  current_page: number;
  is_done: boolean;
};

/**
 * Mirrors `public.active_sessions` (Realtime-safe: `pulse_code` is strictly
 * isolated in `private.session_pulses` and never exposed on this row).
 */
export type ActiveSessionRow = {
  id: string;
  user_id: string;
  mode: SessionMode;
  lesson_id: string | null;
  subject_id: string | null;
  event_id?: string | null;
  target_minutes: number | null;
  started_at: string;
  target_ends_at: string | null;
  pulse_expires_at: string | null;
  started_local_hour: number;
};

export type StudySessionRow = {
  id: string;
  user_id: string;
  mode: SessionMode;
  lesson_id: string | null;
  subject_id: string | null;
  event_id?: string | null;
  status: StudySessionStatus;
  duration_minutes: number;
  started_at: string;
  ended_at: string;
  started_local_hour: number;
};

export type IncidentPayload = {
  actor_name?: string;
  actor_username?: string;
  target_name?: string;
  target_username?: string;
  duration_minutes?: number;
  lesson_code?: string;
  lesson_title?: string;
  subject_title?: string;
  mode?: SessionMode;
  local_hour?: number;
  silent_hours?: number;
  active_peers?: number;
  rank?: number;
  private_lesson?: boolean;
  [key: string]: Json | undefined;
};

export type IncidentRow = {
  id: string;
  event_type: DbIncidentEventType;
  actor_id: string | null;
  target_id: string | null;
  payload: IncidentPayload;
  created_at: string;
};

/* -------------------------------------------------------------------------- */
/*                             Calendar / Events                              */
/* -------------------------------------------------------------------------- */

export type CalendarEventRow = {
  id: string;
  creator_id: string;
  title: string;
  notes: string | null;
  starts_at: string;
  ends_at: string;
  is_public: boolean;
  lesson_id: string | null;
  subject_id: string | null;
  created_at: string;
  updated_at: string;
};

export type CalendarEventInsert = {
  id?: string;
  creator_id: string;
  title: string;
  notes?: string | null;
  starts_at: string;
  ends_at: string;
  is_public?: boolean;
  lesson_id?: string | null;
  subject_id?: string | null;
};

export type CalendarEventUpdate = {
  title?: string;
  notes?: string | null;
  starts_at?: string;
  ends_at?: string;
  is_public?: boolean;
  lesson_id?: string | null;
  subject_id?: string | null;
};

export type CalendarParticipantRow = {
  event_id: string;
  user_id: string;
  joined_at: string;
};

export type CalendarParticipantInsert = {
  event_id: string;
  user_id: string;
  joined_at?: string;
};

export type CalendarEventParticipantView = {
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  joined_at: string;
  credited_minutes: number;
  is_creator: boolean;
};

export type CalendarEventView = CalendarEventRow & {
  lesson_code: string | null;
  lesson_title: string | null;
  subject_title: string | null;
  creator_username: string;
  creator_display_name: string;
  creator_avatar_url: string | null;
  is_joined: boolean;
  is_owner: boolean;
  scheduled_minutes: number;
  participant_count: number;
  total_credited_minutes: number;
  participants: CalendarEventParticipantView[];
};

export type UserNotificationPrefsRow = {
  user_id: string;
  prefs: Record<string, Json>;
  updated_at: string;
};

export type UserNotificationPrefsInsert = {
  user_id: string;
  prefs: Record<string, Json>;
  updated_at?: string;
};

export type UserNotificationPrefsUpdate = {
  prefs?: Record<string, Json>;
  updated_at?: string;
};

/* -------------------------------------------------------------------------- */
/*                               RPC Contracts                                */
/* -------------------------------------------------------------------------- */

export type LobbyTickerResult = {
  active_count: number;
  tonight_minutes: number;
};

export type StartStudySessionArgs = {
  p_mode: SessionMode;
  p_lesson_id?: string | null;
  p_subject_id?: string | null;
  p_target_minutes?: number | null;
  p_started_local_hour?: number;
  p_event_id?: string | null;
};

export type RequestPulseCheckArgs = {
  p_session_id: string;
};

export type RequestPulseCheckResult = {
  pulse_code: string;
  expires_at: string;
};

export type ClaimPomodoroSessionArgs = {
  p_session_id: string;
  p_submitted_code: string;
};

export type ClaimPomodoroSessionResult = {
  status: 'verified';
  duration_minutes: number;
  overtook_user_id: string | null;
};

export type FailPulseCheckArgs = {
  p_session_id: string;
};

export type FailPulseCheckResult = {
  status: 'signal_lost';
};

export type StopStudySessionArgs = {
  p_session_id: string;
};

export type StopStudySessionResult = {
  status: 'verified' | 'discarded';
  duration_minutes: number;
};

export type LeaderboardSubjectProgress = {
  subject_id: string;
  title: string;
  total_pages: number;
  current_page: number;
  is_done: boolean;
  percent: number;
};

export type LeaderboardLessonProgress = {
  lesson_id: string;
  code: string;
  title: string;
  is_default: boolean;
  percent: number;
  done_pages: number;
  total_pages: number;
  subjects: LeaderboardSubjectProgress[];
};

export type GetLeaderboardArgs = {
  p_window?: TimeWindow;
  p_lesson_id?: string | null;
  p_tz_offset_minutes?: number;
};

export type LeaderboardRow = {
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  afk_count: number;
  total_minutes: number;
  is_active: boolean;
  active_lesson_id: string | null;
  last_session_at: string | null;
  shared_lesson_progress: LeaderboardLessonProgress[];
};

export type GetProfileTelemetryArgs = {
  p_target_user_id: string;
};

export type ProfileTelemetryResult = {
  user_id: string;
  total_minutes: number;
  graveyard_minutes: number;
  graveyard_ratio: number;
  hourly_histogram: number[];
  streak_days: number;
  afk_count: number;
  last_session_at: string | null;
  hosted_events?: number;
  joined_events?: number;
  event_verified_minutes?: number;
};

export type GetCalendarEventsArgs = Record<string, never>;

export type AdminRotateInviteCodeArgs = {
  p_new_code: string;
};

export type AdminRotateInviteCodeResult = {
  ok: true;
  updated_at: string;
};

/* -------------------------------------------------------------------------- */
/*                       Typed Supabase Database Schema                       */
/* -------------------------------------------------------------------------- */

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: ProfileInsert;
        Update: ProfileUpdate;
        Relationships: [];
      };
      lessons: {
        Row: LessonRow;
        Insert: LessonInsert;
        Update: LessonUpdate;
        Relationships: [];
      };
      subjects: {
        Row: SubjectRow;
        Insert: SubjectInsert;
        Update: SubjectUpdate;
        Relationships: [
          {
            foreignKeyName: 'subjects_lesson_id_fkey';
            columns: ['lesson_id'];
            isOneToOne: false;
            referencedRelation: 'lessons';
            referencedColumns: ['id'];
          },
        ];
      };
      subject_progress: {
        Row: SubjectProgressRow;
        Insert: SubjectProgressUpsert;
        Update: Partial<SubjectProgressUpsert>;
        Relationships: [
          {
            foreignKeyName: 'subject_progress_subject_id_fkey';
            columns: ['subject_id'];
            isOneToOne: false;
            referencedRelation: 'subjects';
            referencedColumns: ['id'];
          },
        ];
      };
      active_sessions: {
        Row: ActiveSessionRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      study_sessions: {
        Row: StudySessionRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      incidents: {
        Row: IncidentRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      calendar_events: {
        Row: CalendarEventRow;
        Insert: CalendarEventInsert;
        Update: CalendarEventUpdate;
        Relationships: [
          {
            foreignKeyName: 'calendar_events_lesson_id_fkey';
            columns: ['lesson_id'];
            isOneToOne: false;
            referencedRelation: 'lessons';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'calendar_events_subject_id_fkey';
            columns: ['subject_id'];
            isOneToOne: false;
            referencedRelation: 'subjects';
            referencedColumns: ['id'];
          },
        ];
      };
      calendar_event_participants: {
        Row: CalendarParticipantRow;
        Insert: CalendarParticipantInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'calendar_event_participants_event_id_fkey';
            columns: ['event_id'];
            isOneToOne: false;
            referencedRelation: 'calendar_events';
            referencedColumns: ['id'];
          },
        ];
      };
      user_notification_prefs: {
        Row: UserNotificationPrefsRow;
        Insert: UserNotificationPrefsInsert;
        Update: UserNotificationPrefsUpdate;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      get_group_active_sessions: {
        Args: Record<string, never>;
        Returns: ActiveSessionRow[];
      };
      get_recent_group_blocks: {
        Args: { p_since?: string };
        Returns: Array<{
          id: string;
          user_id: string;
          started_at: string;
          ended_at: string;
          duration_minutes: number;
        }>;
      };
      get_lobby_ticker: {
        Args: Record<string, never>;
        Returns: LobbyTickerResult;
      };
      start_study_session: {
        Args: StartStudySessionArgs;
        Returns: ActiveSessionRow;
      };
      request_pulse_check: {
        Args: RequestPulseCheckArgs;
        Returns: RequestPulseCheckResult;
      };
      claim_pomodoro_session: {
        Args: ClaimPomodoroSessionArgs;
        Returns: ClaimPomodoroSessionResult;
      };
      fail_pulse_check: {
        Args: FailPulseCheckArgs;
        Returns: FailPulseCheckResult;
      };
      stop_study_session: {
        Args: StopStudySessionArgs;
        Returns: StopStudySessionResult;
      };
      get_leaderboard: {
        Args: GetLeaderboardArgs;
        Returns: LeaderboardRow[];
      };
      get_profile_telemetry: {
        Args: GetProfileTelemetryArgs;
        Returns: ProfileTelemetryResult;
      };
      admin_rotate_invite_code: {
        Args: AdminRotateInviteCodeArgs;
        Returns: AdminRotateInviteCodeResult;
      };
      get_calendar_events: {
        Args: GetCalendarEventsArgs;
        Returns: CalendarEventView[];
      };
      is_admin: {
        Args: { uid: string };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
