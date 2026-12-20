-- =============================================================================
-- ⚠️  DEPRECATED / SUPERSEDED — DO NOT RUN THIS PATCH
-- =============================================================================
-- This historical patch predates `hardening_launch.sql` and
-- `security_audit_r1.sql`. Re-running it would REGRESS critical security fixes
-- (reverting `start_study_session` to pomodoro-only pulse creation/settlement,
-- breaking stopwatch Pulse Checks with `PULSE_NOT_FOUND`, and overwriting the
-- pinned `profiles.avatar_url` CHECK constraint).
--
--   - Fresh database install:  run `supabase/schema.sql` (+ `supabase/seed.sql`).
--   - Existing live database:  run `supabase/patches/security_audit_r1.sql`.
--
-- The guard below intentionally aborts immediately if this file is executed.
-- =============================================================================
do $$
begin
  raise exception 'SUPERSEDED: supabase/patches/non_calendar_fixes.sql is deprecated and would regress later security fixes. Use supabase/schema.sql for fresh installs or supabase/patches/security_audit_r1.sql for existing deployments.';
end $$;

-- =============================================================================
-- [ARCHIVED REFERENCE] POMO — Historical Non-Calendar SQL Patch
-- Target: Postgres 17 (Supabase SQL Editor)
--
-- PART A (Lines below through end of Section 3):
--   Safe to run standalone immediately on the live database without calendar DDL.
--   - Adds strict portable `profiles.avatar_url` CHECK constraint (`#7`).
--   - Adds explicit table GRANTs for `authenticated` on core public tables.
--   - Creates `public.user_notification_prefs` (resolving 404 PGRST205, `#10`)
--     using raw UTF-8 byte length `octet_length(prefs::text) <= 32768`,
--     revokes direct execution on `private.touch_notification_prefs_updated_at()`
--     (`#9`), enables owner-only RLS, and registers Realtime publication.
--
-- PART B (Section 4 — `public.start_study_session`):
--   Closes the Pulse Check grace-window restart bypass (`#6`) and derives
--   `started_local_hour` server-side from `profiles.timezone` (`#8`).
--   PREREQUISITE: Requires `public.calendar_events`,
--   `public.calendar_event_participants`, `public.active_sessions.event_id`,
--   and `public.study_sessions.event_id` from `supabase/schema.sql`.
--   If calendar DDL has not been applied yet, run Part A separately now and
--   run Part B immediately after applying the calendar schema.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. profiles.avatar_url origin & path CHECK (#7)
--    Inspect first if this fails on existing rows:
--    select id, avatar_url from public.profiles where avatar_url is not null;
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'profiles_avatar_url_check'
       and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_avatar_url_check check (
        avatar_url is null
        or (
          char_length(avatar_url) <= 512
          and position('..' in avatar_url) = 0
          and avatar_url ~ (
            '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/avatars/'
            || id::text
            || '/[A-Za-z0-9._-]+(\?[A-Za-z0-9=&_-]*)?$'
          )
        )
      );
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Explicit table GRANTs on core non-calendar public tables
-- -----------------------------------------------------------------------------
grant select, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.lessons, public.subjects, public.subject_progress to authenticated;
grant select on table public.active_sessions, public.study_sessions, public.incidents to authenticated;

-- -----------------------------------------------------------------------------
-- 3. user_notification_prefs (#9 & #10)
-- -----------------------------------------------------------------------------
create table if not exists public.user_notification_prefs (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb
    constraint user_notification_prefs_prefs_check check (
      jsonb_typeof(prefs) = 'object'
      and octet_length(prefs::text) <= 32768
    ),
  updated_at timestamptz not null default now()
);

-- Replace older pg_column_size check constraint if the table already existed.
do $$
declare
  v_con text;
begin
  for v_con in
    select conname
      from pg_constraint
     where conrelid = 'public.user_notification_prefs'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%pg_column_size%'
  loop
    execute format('alter table public.user_notification_prefs drop constraint %I', v_con);
  end loop;

  if not exists (
    select 1
      from pg_constraint
     where conname = 'user_notification_prefs_prefs_check'
       and conrelid = 'public.user_notification_prefs'::regclass
  ) then
    alter table public.user_notification_prefs
      add constraint user_notification_prefs_prefs_check check (
        jsonb_typeof(prefs) = 'object'
        and octet_length(prefs::text) <= 32768
      );
  end if;
end;
$$;

create or replace function private.touch_notification_prefs_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.touch_notification_prefs_updated_at() from public, anon, authenticated;

drop trigger if exists trg_user_notification_prefs_touch on public.user_notification_prefs;
create trigger trg_user_notification_prefs_touch
  before update on public.user_notification_prefs
  for each row
  execute function private.touch_notification_prefs_updated_at();

alter table public.user_notification_prefs enable row level security;

revoke all on table public.user_notification_prefs from public, anon;
grant select, insert, update, delete on table public.user_notification_prefs to authenticated;

drop policy if exists "notification_prefs_select_own" on public.user_notification_prefs;
create policy "notification_prefs_select_own"
  on public.user_notification_prefs for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "notification_prefs_insert_own" on public.user_notification_prefs;
create policy "notification_prefs_insert_own"
  on public.user_notification_prefs for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "notification_prefs_update_own" on public.user_notification_prefs;
create policy "notification_prefs_update_own"
  on public.user_notification_prefs for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "notification_prefs_delete_own" on public.user_notification_prefs;
create policy "notification_prefs_delete_own"
  on public.user_notification_prefs for delete
  to authenticated
  using (user_id = auth.uid());

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'user_notification_prefs'
    ) then
      alter publication supabase_realtime add table public.user_notification_prefs;
    end if;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. PART B — public.start_study_session (#6 anti-AFK bypass & #8 server hour)
--    PREREQUISITE: calendar DDL (`calendar_events`, `event_id`) applied first.
-- -----------------------------------------------------------------------------
drop function if exists public.start_study_session(text, uuid, uuid, int, int);

create or replace function public.start_study_session(
  p_mode text,
  p_lesson_id uuid default null,
  p_subject_id uuid default null,
  p_target_minutes int default null,
  p_started_local_hour int default 0,
  p_event_id uuid default null
)
returns public.active_sessions
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_lesson_id uuid := p_lesson_id;
  v_subject_id uuid := p_subject_id;
  v_subject_lesson_id uuid;
  v_target_minutes int := p_target_minutes;
  v_target_ends_at timestamptz := null;
  v_tz text := 'Asia/Tehran';
  v_local_hour int;
  v_prev record;
  v_session public.active_sessions;
  v_peer_count int := 0;
  v_peer_id uuid := null;
  v_event public.calendar_events%rowtype;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  if p_mode not in ('pomodoro', 'stopwatch') then
    raise exception 'INVALID_SESSION_MODE' using errcode = '22023';
  end if;

  select coalesce(nullif(trim(p.timezone), ''), 'Asia/Tehran')
    into v_tz
    from public.profiles p
   where p.id = v_uid;

  if v_tz is null or not exists (select 1 from pg_timezone_names where name = v_tz) then
    v_tz := 'Asia/Tehran';
  end if;

  v_local_hour := extract(hour from (now() at time zone v_tz))::int;

  if p_event_id is not null then
    select *
      into v_event
      from public.calendar_events e
     where e.id = p_event_id;

    if not found then
      raise exception 'EVENT_NOT_FOUND' using errcode = 'P0002';
    end if;

    if not (v_event.is_public or v_event.creator_id = v_uid) then
      raise exception 'EVENT_NOT_ACCESSIBLE' using errcode = '42501';
    end if;

    if v_event.creator_id <> v_uid and not exists (
      select 1 from public.calendar_event_participants p
       where p.event_id = p_event_id
         and p.user_id = v_uid
    ) then
      raise exception 'NOT_EVENT_PARTICIPANT' using errcode = '42501';
    end if;

    if now() < v_event.starts_at - interval '15 minutes' or now() >= v_event.ends_at then
      raise exception 'EVENT_START_WINDOW_CLOSED' using errcode = 'P0001';
    end if;

    if v_lesson_id is null and v_event.lesson_id is not null then
      v_lesson_id := v_event.lesson_id;
    end if;

    if v_subject_id is null
       and v_event.subject_id is not null
       and v_lesson_id = v_event.lesson_id then
      v_subject_id := v_event.subject_id;
    end if;
  end if;

  if p_mode = 'pomodoro' then
    if v_target_minutes is null or v_target_minutes not between 1 and 180 then
      raise exception 'INVALID_TARGET_MINUTES' using errcode = '22023';
    end if;
    v_target_ends_at := now() + make_interval(mins => v_target_minutes);
  else
    v_target_minutes := null;
    v_target_ends_at := null;
  end if;

  if v_subject_id is not null then
    select s.lesson_id
      into v_subject_lesson_id
      from public.subjects s
     where s.id = v_subject_id;

    if v_subject_lesson_id is null then
      raise exception 'SUBJECT_NOT_FOUND' using errcode = 'P0002';
    end if;

    if v_lesson_id is null then
      v_lesson_id := v_subject_lesson_id;
    elsif v_lesson_id <> v_subject_lesson_id then
      raise exception 'SUBJECT_LESSON_MISMATCH' using errcode = '22023';
    end if;
  end if;

  if v_lesson_id is not null then
    if not exists (
      select 1 from public.lessons l
       where l.id = v_lesson_id
         and (l.is_default = true or l.is_shared = true or l.created_by = v_uid)
    ) then
      raise exception 'LESSON_NOT_ACCESSIBLE' using errcode = '42501';
    end if;
  end if;

  perform private.sweep_expired_pomodoros();

  for v_prev in
    select a.*
      from public.active_sessions a
     where a.user_id = v_uid
       and a.mode = 'pomodoro'
       and (
         a.pulse_expires_at is not null
         or (a.target_ends_at is not null and now() >= a.target_ends_at - interval '5 seconds')
       )
     for update
  loop
    insert into public.study_sessions (
      user_id,
      mode,
      lesson_id,
      subject_id,
      event_id,
      status,
      duration_minutes,
      started_at,
      ended_at,
      started_local_hour
    )
    values (
      v_prev.user_id,
      v_prev.mode,
      v_prev.lesson_id,
      v_prev.subject_id,
      v_prev.event_id,
      'signal_lost',
      0,
      v_prev.started_at,
      least(
        now(),
        coalesce(v_prev.pulse_expires_at, v_prev.target_ends_at + interval '90 seconds')
      ),
      v_prev.started_local_hour
    );

    update public.profiles
       set afk_count = afk_count + 1
     where id = v_prev.user_id;

    insert into public.incidents (event_type, actor_id, target_id, payload)
    values (
      'session_signal_lost',
      v_prev.user_id,
      null,
      jsonb_build_object(
        'mode', v_prev.mode,
        'reason', 'pulse_bypass_restart',
        'target_minutes', v_prev.target_minutes
      ) || private.public_lesson_payload(v_prev.lesson_id, v_prev.subject_id)
    );
  end loop;

  delete from public.active_sessions where user_id = v_uid;

  insert into public.active_sessions (
    user_id,
    mode,
    lesson_id,
    subject_id,
    event_id,
    target_minutes,
    started_at,
    target_ends_at,
    pulse_expires_at,
    started_local_hour
  )
  values (
    v_uid,
    p_mode,
    v_lesson_id,
    v_subject_id,
    p_event_id,
    v_target_minutes,
    now(),
    v_target_ends_at,
    null,
    v_local_hour
  )
  returning * into v_session;

  if p_mode = 'pomodoro' then
    insert into private.session_pulses (session_id, pulse_code, expires_at)
    values (v_session.id, private.generate_pulse_code(), null);
  end if;

  if v_local_hour between 0 and 4 then
    select count(*)::int, (array_agg(a.user_id order by a.started_at asc))[1]
      into v_peer_count, v_peer_id
      from public.active_sessions a
     where a.user_id <> v_uid
       and (
         (a.mode = 'stopwatch' and a.started_at > now() - interval '6 hours')
         or (
           a.mode = 'pomodoro'
           and coalesce(a.pulse_expires_at, a.target_ends_at + interval '120 seconds') >= now()
         )
       );

    if v_peer_count >= 1 and not exists (
      select 1 from public.incidents i
       where i.event_type = 'solidarity_ping'
         and i.actor_id = v_uid
         and i.created_at > now() - interval '10 minutes'
    ) then
      insert into public.incidents (event_type, actor_id, target_id, payload)
      values (
        'solidarity_ping',
        v_uid,
        v_peer_id,
        jsonb_build_object(
          'local_hour', v_local_hour,
          'active_peers', v_peer_count
        )
      );
    end if;
  end if;

  return v_session;
end;
$$;

revoke all on function public.start_study_session(text, uuid, uuid, int, int, uuid) from public, anon;
grant execute on function public.start_study_session(text, uuid, uuid, int, int, uuid) to authenticated;

notify pgrst, 'reload schema';
