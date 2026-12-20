-- =============================================================================
-- POMO — Standalone Idempotent Launch Hardening SQL Patch
-- Target: Postgres 17 (Supabase SQL Editor)
--
-- NOTE: Apply `supabase/patches/security_audit_r1.sql` AFTER this patch to add
-- Round-1 security audit fixes (for fresh installs, run `supabase/schema.sql`
-- instead). `security_audit_r1.sql` requires this patch as a prerequisite on
-- older deployments.
--
-- Mirrors `supabase/schema.sql` hardening fixes:
--   H1: Close early-stop & stopwatch Pulse Check bypasses (plus L5 duration cap)
--   H2: Freeze calendar event window & visibility once ended or credited
--   H3: Restrict active_sessions/study_sessions SELECT to own rows, add masked
--       `public.get_group_active_sessions()`, and drop active_sessions from Realtime
--   M1: Guard `fail_pulse_check` with server clock (and support stopwatch)
--   M2: Lock `profiles.timezone` edits from direct authenticated client calls
--   M3: Throttle `subject_completed` incident spam (60m per actor + subject)
--   M4: Block leaving a calendar event after logging a bound verified session
--   L7: Block deleting a shared/default lesson referenced by a non-ended public event
--
-- PREREQUISITE: Base schema + calendar tables (`calendar_events`,
-- `calendar_event_participants`, `active_sessions.event_id`,
-- `study_sessions.event_id`) already applied.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- H1 — Backfill pulse rows for any live active sessions created before patch
-- -----------------------------------------------------------------------------
insert into private.session_pulses (session_id, pulse_code, expires_at)
select a.id, private.generate_pulse_code(), a.pulse_expires_at
  from public.active_sessions a
 where not exists (
   select 1 from private.session_pulses sp where sp.session_id = a.id
 );

-- -----------------------------------------------------------------------------
-- H1 — Sweep expired Pomodoros AND expired/stale Stopwatches
-- -----------------------------------------------------------------------------
create or replace function private.sweep_expired_pomodoros()
returns int
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_row record;
  v_swept int := 0;
  v_payload jsonb;
begin
  for v_row in
    select a.*
      from public.active_sessions a
     where (
       a.mode = 'pomodoro'
       and (
         (a.pulse_expires_at is not null and now() > a.pulse_expires_at + interval '10 seconds')
         or (a.pulse_expires_at is null and a.target_ends_at is not null and now() > a.target_ends_at + interval '120 seconds')
       )
     )
     or (
       a.mode = 'stopwatch'
       and (
         (a.pulse_expires_at is not null and now() > a.pulse_expires_at + interval '10 seconds')
         or a.started_at < now() - interval '6 hours'
       )
     )
     for update skip locked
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
      v_row.user_id,
      v_row.mode,
      v_row.lesson_id,
      v_row.subject_id,
      v_row.event_id,
      'signal_lost',
      0,
      v_row.started_at,
      coalesce(
        v_row.pulse_expires_at,
        case
          when v_row.target_ends_at is not null then v_row.target_ends_at + interval '90 seconds'
          else now()
        end
      ),
      v_row.started_local_hour
    );

    update public.profiles
       set afk_count = afk_count + 1
     where id = v_row.user_id;

    v_payload := jsonb_build_object(
      'mode', v_row.mode,
      'reason', case
        when v_row.mode = 'stopwatch' and v_row.pulse_expires_at is null then 'stopwatch_expired'
        else 'pulse_expired'
      end,
      'target_minutes', v_row.target_minutes
    ) || private.public_lesson_payload(v_row.lesson_id, v_row.subject_id);

    insert into public.incidents (event_type, actor_id, target_id, payload)
    values ('session_signal_lost', v_row.user_id, null, v_payload);

    delete from public.active_sessions where id = v_row.id;
    v_swept := v_swept + 1;
  end loop;

  return v_swept;
end;
$$;

-- -----------------------------------------------------------------------------
-- M2 — Lock profiles.timezone edits from direct authenticated client calls
-- -----------------------------------------------------------------------------
create or replace function private.protect_profile_columns()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_jwt_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb)->>'role',
    ''
  );
  v_caller_uid uuid := auth.uid();
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role')
     or v_jwt_role = 'service_role' then
    return new;
  end if;

  if new.id is distinct from old.id then
    raise exception 'FORBIDDEN_ID_EDIT' using errcode = '42501';
  end if;

  if new.username is distinct from old.username then
    raise exception 'FORBIDDEN_USERNAME_EDIT' using errcode = '42501';
  end if;

  if new.afk_count is distinct from old.afk_count then
    raise exception 'FORBIDDEN_AFK_COUNT_EDIT' using errcode = '42501';
  end if;

  if new.timezone is distinct from old.timezone then
    raise exception 'FORBIDDEN_TIMEZONE_EDIT' using errcode = '42501';
  end if;

  if new.is_admin is distinct from old.is_admin then
    if not (public.is_admin(v_caller_uid) and new.id is distinct from v_caller_uid) then
      raise exception 'FORBIDDEN_ADMIN_FLAG' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profiles_protect_columns on public.profiles;
create trigger trg_profiles_protect_columns
  before update on public.profiles
  for each row
  execute function private.protect_profile_columns();

-- -----------------------------------------------------------------------------
-- M3 — Throttle subject_completed incident spam (60m per actor + subject)
-- -----------------------------------------------------------------------------
create or replace function private.emit_subject_completed_incident()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_meta record;
begin
  if not (
    (tg_op = 'INSERT' and new.is_done = true)
    or (tg_op = 'UPDATE' and old.is_done = false and new.is_done = true)
  ) then
    return new;
  end if;

  select
    s.title as subject_title,
    l.id as lesson_id,
    l.code as lesson_code,
    l.title as lesson_title,
    l.is_default,
    l.is_shared
    into v_meta
    from public.subjects s
    join public.lessons l on l.id = s.lesson_id
   where s.id = new.subject_id;

  if found
     and (v_meta.is_default or v_meta.is_shared)
     and not exists (
       select 1 from public.incidents i
        where i.actor_id = new.user_id
          and i.event_type = 'subject_completed'
          and i.payload->>'subject_id' = new.subject_id::text
          and i.created_at > now() - interval '60 minutes'
     ) then
    insert into public.incidents (event_type, actor_id, target_id, payload)
    values (
      'subject_completed',
      new.user_id,
      null,
      jsonb_build_object(
        'lesson_id', v_meta.lesson_id,
        'lesson_code', v_meta.lesson_code,
        'lesson_title', v_meta.lesson_title,
        'subject_id', new.subject_id,
        'subject_title', v_meta.subject_title
      )
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_subject_progress_incident on public.subject_progress;
create trigger trg_subject_progress_incident
  after insert or update on public.subject_progress
  for each row
  execute function private.emit_subject_completed_incident();

-- -----------------------------------------------------------------------------
-- H2 — Freeze calendar event window & visibility once ended or credited
-- -----------------------------------------------------------------------------
create or replace function private.normalize_calendar_event()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_lesson record;
  v_subject_lesson_id uuid;
begin
  if tg_op = 'UPDATE' and new.creator_id <> old.creator_id then
    raise exception 'EVENT_CREATOR_IMMUTABLE' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE'
     and (
       old.ends_at <= now()
       or exists (
         select 1 from public.study_sessions ss
          where ss.event_id = old.id
       )
     )
     and (
       new.starts_at is distinct from old.starts_at
       or new.ends_at is distinct from old.ends_at
       or new.is_public is distinct from old.is_public
     ) then
    raise exception 'EVENT_LOCKED_AFTER_START' using errcode = '42501';
  end if;

  new.title := trim(coalesce(new.title, ''));
  if char_length(new.title) not between 1 and 80 then
    raise exception 'INVALID_EVENT_TITLE' using errcode = '22023';
  end if;

  new.notes := nullif(trim(coalesce(new.notes, '')), '');
  if new.notes is not null and char_length(new.notes) > 280 then
    raise exception 'INVALID_EVENT_NOTES' using errcode = '22023';
  end if;

  if new.starts_at is null or new.ends_at is null or new.ends_at <= new.starts_at then
    raise exception 'INVALID_EVENT_WINDOW' using errcode = '22023';
  end if;

  if new.ends_at - new.starts_at < interval '15 minutes'
     or new.ends_at - new.starts_at > interval '12 hours' then
    raise exception 'INVALID_EVENT_DURATION' using errcode = '22023';
  end if;

  if new.subject_id is not null then
    if new.lesson_id is null then
      raise exception 'SUBJECT_LESSON_MISMATCH' using errcode = '22023';
    end if;
    select s.lesson_id
      into v_subject_lesson_id
      from public.subjects s
     where s.id = new.subject_id;
    if v_subject_lesson_id is null or v_subject_lesson_id <> new.lesson_id then
      raise exception 'SUBJECT_LESSON_MISMATCH' using errcode = '22023';
    end if;
  end if;

  if tg_op = 'UPDATE'
     and old.is_public = true
     and new.is_public = false
     and exists (
       select 1 from public.calendar_event_participants p
        where p.event_id = new.id
          and p.user_id <> new.creator_id
     ) then
    raise exception 'EVENT_HAS_PARTICIPANTS' using errcode = '42501';
  end if;

  if new.lesson_id is not null then
    select l.id, l.is_default, l.is_shared, l.created_by
      into v_lesson
      from public.lessons l
     where l.id = new.lesson_id;
    if not found then
      raise exception 'LESSON_NOT_ACCESSIBLE' using errcode = '42501';
    end if;
    if not (v_lesson.is_default or v_lesson.is_shared or v_lesson.created_by = new.creator_id) then
      raise exception 'LESSON_NOT_ACCESSIBLE' using errcode = '42501';
    end if;
    if new.is_public
       and not (v_lesson.is_default or v_lesson.is_shared)
       and (
         tg_op = 'INSERT'
         or new.is_public is distinct from old.is_public
         or new.lesson_id is distinct from old.lesson_id
         or new.subject_id is not null
       ) then
      raise exception 'PUBLIC_EVENT_REQUIRES_SHARED_LESSON' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, now());
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_calendar_events_normalize on public.calendar_events;
create trigger trg_calendar_events_normalize
  before insert or update on public.calendar_events
  for each row
  execute function private.normalize_calendar_event();

-- -----------------------------------------------------------------------------
-- M4 — Block leaving a calendar event after logging a bound verified session
-- -----------------------------------------------------------------------------
create or replace function private.guard_participant_leave_after_study()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
begin
  if exists (select 1 from public.calendar_events e where e.id = old.event_id)
     and exists (select 1 from public.profiles p where p.id = old.user_id)
     and exists (
       select 1 from public.study_sessions ss
        where ss.event_id = old.event_id
          and ss.user_id = old.user_id
          and ss.status = 'verified'
     ) then
    raise exception 'EVENT_HAS_LOGGED_STUDY' using errcode = '42501';
  end if;
  return old;
end;
$$;

drop trigger if exists trg_calendar_participants_guard_leave on public.calendar_event_participants;
create trigger trg_calendar_participants_guard_leave
  before delete on public.calendar_event_participants
  for each row
  execute function private.guard_participant_leave_after_study();

-- -----------------------------------------------------------------------------
-- L7 — Block deleting a shared/default lesson referenced by a non-ended public event
--      Named alphabetically before `trg_lessons_detach_calendar_events` so it
--      runs before linked calendar_events rows are detached.
-- -----------------------------------------------------------------------------
create or replace function private.guard_lesson_delete_public_event()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
begin
  if (old.is_default = true or old.is_shared = true)
     and exists (
       select 1 from public.calendar_events e
        where e.is_public = true
          and e.lesson_id = old.id
          and e.ends_at > now()
     ) then
    raise exception 'LESSON_IN_PUBLIC_EVENT' using errcode = '42501';
  end if;
  return old;
end;
$$;

drop trigger if exists trg_lessons_block_delete_public_event on public.lessons;
create trigger trg_lessons_block_delete_public_event
  before delete on public.lessons
  for each row
  execute function private.guard_lesson_delete_public_event();

-- -----------------------------------------------------------------------------
-- H3 — Own-row SELECT policies & masked `public.get_group_active_sessions()`
-- -----------------------------------------------------------------------------
drop policy if exists "active_sessions_select_authenticated" on public.active_sessions;
create policy "active_sessions_select_authenticated"
  on public.active_sessions for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "study_sessions_select_authenticated" on public.study_sessions;
create policy "study_sessions_select_authenticated"
  on public.study_sessions for select
  to authenticated
  using (user_id = auth.uid());

create or replace function public.get_group_active_sessions()
returns table (
  id uuid,
  user_id uuid,
  mode text,
  lesson_id uuid,
  subject_id uuid,
  event_id uuid,
  target_minutes int,
  started_at timestamptz,
  target_ends_at timestamptz,
  pulse_expires_at timestamptz,
  started_local_hour int
)
language plpgsql
security definer
volatile
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  perform private.sweep_expired_pomodoros();

  return query
  select
    a.id,
    a.user_id,
    a.mode,
    case
      when a.user_id = v_uid then a.lesson_id
      when l.id is not null and (l.is_default = true or l.is_shared = true) then a.lesson_id
      else null
    end as lesson_id,
    case
      when a.user_id = v_uid then a.subject_id
      when l.id is not null and (l.is_default = true or l.is_shared = true) then a.subject_id
      else null
    end as subject_id,
    case
      when a.user_id = v_uid then a.event_id
      when e.id is not null and e.is_public = true then a.event_id
      else null
    end as event_id,
    a.target_minutes,
    a.started_at,
    a.target_ends_at,
    a.pulse_expires_at,
    a.started_local_hour
  from public.active_sessions a
  left join public.lessons l on l.id = a.lesson_id
  left join public.calendar_events e on e.id = a.event_id
  where (
    a.mode = 'stopwatch'
    and a.started_at > now() - interval '6 hours'
  )
  or (
    a.mode = 'pomodoro'
    and (
      (a.pulse_expires_at is not null and a.pulse_expires_at + interval '10 seconds' >= now())
      or (a.pulse_expires_at is null and a.target_ends_at is not null and a.target_ends_at + interval '120 seconds' >= now())
    )
  )
  order by a.started_at asc;
end;
$$;

create or replace function public.get_recent_group_blocks(
  p_since timestamptz default (now() - interval '12 hours')
)
returns table (
  id uuid,
  user_id uuid,
  started_at timestamptz,
  ended_at timestamptz,
  duration_minutes int
)
language plpgsql
security definer
stable
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_since timestamptz;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  v_since := greatest(coalesce(p_since, now() - interval '12 hours'), now() - interval '24 hours');

  return query
  select
    ss.id,
    ss.user_id,
    ss.started_at,
    ss.ended_at,
    ss.duration_minutes
  from public.study_sessions ss
  where ss.status = 'verified'
    and ss.ended_at >= v_since
  order by ss.started_at asc;
end;
$$;

-- -----------------------------------------------------------------------------
-- H1, L5, M1 — Session lifecycle RPCs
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

  -- Settle any pulse-open session (pomodoro or stopwatch) or due Pomodoro for
  -- this caller before replacing it, so Pulse Check cannot be bypassed by restart.
  for v_prev in
    select a.*
      from public.active_sessions a
     where a.user_id = v_uid
       and (
         a.pulse_expires_at is not null
         or (
           a.mode = 'pomodoro'
           and a.target_ends_at is not null
           and now() >= a.target_ends_at - interval '5 seconds'
         )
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
        coalesce(
          v_prev.pulse_expires_at,
          case
            when v_prev.target_ends_at is not null then v_prev.target_ends_at + interval '90 seconds'
            else now()
          end
        )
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

  insert into private.session_pulses (session_id, pulse_code, expires_at)
  values (v_session.id, private.generate_pulse_code(), null);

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

create or replace function public.request_pulse_check(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.active_sessions;
  v_expires_at timestamptz;
  v_pulse_code text;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  select *
    into v_session
    from public.active_sessions
   where id = p_session_id
     and user_id = v_uid
   for update;

  if not found then
    raise exception 'SESSION_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_session.mode = 'pomodoro' then
    if not (
      (v_session.target_ends_at is not null and now() >= v_session.target_ends_at - interval '5 seconds')
      or now() >= v_session.started_at + interval '10 minutes'
    ) then
      raise exception 'PULSE_TOO_EARLY' using errcode = 'P0001';
    end if;
  elsif v_session.mode = 'stopwatch' then
    if now() < v_session.started_at + interval '25 minutes' then
      raise exception 'PULSE_TOO_EARLY' using errcode = 'P0001';
    end if;
  else
    raise exception 'INVALID_SESSION_MODE' using errcode = '22023';
  end if;

  if v_session.pulse_expires_at is not null then
    v_expires_at := v_session.pulse_expires_at;
  elsif v_session.mode = 'pomodoro'
        and v_session.target_ends_at is not null
        and now() >= v_session.target_ends_at - interval '5 seconds' then
    v_expires_at := least(now() + interval '90 seconds', v_session.target_ends_at + interval '95 seconds');
  else
    v_expires_at := now() + interval '90 seconds';
  end if;

  if v_session.pulse_expires_at is null then
    update public.active_sessions
       set pulse_expires_at = v_expires_at
     where id = p_session_id;

    update private.session_pulses
       set expires_at = v_expires_at
     where session_id = p_session_id;
  end if;

  select sp.pulse_code
    into v_pulse_code
    from private.session_pulses sp
   where sp.session_id = p_session_id;

  if v_pulse_code is null then
    raise exception 'PULSE_NOT_FOUND' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'pulse_code', v_pulse_code,
    'expires_at', v_expires_at
  );
end;
$$;

create or replace function public.claim_pomodoro_session(
  p_session_id uuid,
  p_submitted_code text
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.active_sessions;
  v_pulse_code text;
  v_duration int;
  v_overtook_id uuid;
  v_payload jsonb;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  select *
    into v_session
    from public.active_sessions
   where id = p_session_id
     and user_id = v_uid
   for update;

  if not found then
    raise exception 'SESSION_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_session.mode not in ('pomodoro', 'stopwatch') then
    raise exception 'INVALID_SESSION_MODE' using errcode = '22023';
  end if;

  if v_session.pulse_expires_at is null then
    raise exception 'PULSE_NOT_STARTED' using errcode = 'P0001';
  end if;

  if now() > v_session.pulse_expires_at then
    raise exception 'PULSE_EXPIRED' using errcode = 'P0001';
  end if;

  select sp.pulse_code
    into v_pulse_code
    from private.session_pulses sp
   where sp.session_id = p_session_id;

  if v_pulse_code is null or upper(trim(coalesce(p_submitted_code, ''))) <> v_pulse_code then
    raise exception 'INVALID_PULSE_CODE' using errcode = 'P0001';
  end if;

  if v_session.mode = 'pomodoro' then
    v_duration := least(
      v_session.target_minutes,
      greatest(1, floor(extract(epoch from (least(v_session.target_ends_at, now()) - v_session.started_at)) / 60)::int)
    );
  else
    v_duration := least(
      240,
      greatest(1, floor(extract(epoch from (now() - v_session.started_at)) / 60)::int)
    );
  end if;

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
    v_uid,
    v_session.mode,
    v_session.lesson_id,
    v_session.subject_id,
    v_session.event_id,
    'verified',
    v_duration,
    v_session.started_at,
    now(),
    v_session.started_local_hour
  );

  v_overtook_id := private.check_and_emit_rank_overtake(
    v_uid,
    v_duration,
    private.window_start('week', 210)
  );

  v_payload := jsonb_build_object(
    'mode', v_session.mode,
    'duration_minutes', v_duration
  ) || private.public_lesson_payload(v_session.lesson_id, v_session.subject_id);

  insert into public.incidents (event_type, actor_id, target_id, payload)
  values ('session_verified', v_uid, null, v_payload);

  delete from public.active_sessions where id = p_session_id;

  return jsonb_build_object(
    'status', 'verified',
    'duration_minutes', v_duration,
    'overtook_user_id', v_overtook_id
  );
end;
$$;

create or replace function public.fail_pulse_check(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.active_sessions;
  v_payload jsonb;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  select *
    into v_session
    from public.active_sessions
   where id = p_session_id
     and user_id = v_uid
   for update;

  if not found then
    raise exception 'SESSION_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_session.mode not in ('pomodoro', 'stopwatch') then
    raise exception 'INVALID_SESSION_MODE' using errcode = '22023';
  end if;

  if not (
    (v_session.pulse_expires_at is not null and now() > v_session.pulse_expires_at)
    or (
      v_session.mode = 'pomodoro'
      and v_session.target_ends_at is not null
      and now() > v_session.target_ends_at + interval '95 seconds'
    )
    or (
      v_session.mode = 'stopwatch'
      and now() > v_session.started_at + interval '6 hours'
    )
  ) then
    raise exception 'PULSE_NOT_EXPIRED' using errcode = 'P0001';
  end if;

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
    v_uid,
    v_session.mode,
    v_session.lesson_id,
    v_session.subject_id,
    v_session.event_id,
    'signal_lost',
    0,
    v_session.started_at,
    coalesce(
      v_session.pulse_expires_at,
      case
        when v_session.target_ends_at is not null then v_session.target_ends_at + interval '90 seconds'
        else now()
      end
    ),
    v_session.started_local_hour
  );

  update public.profiles
     set afk_count = afk_count + 1
   where id = v_uid;

  v_payload := jsonb_build_object(
    'mode', v_session.mode,
    'reason', 'pulse_failed',
    'target_minutes', v_session.target_minutes
  ) || private.public_lesson_payload(v_session.lesson_id, v_session.subject_id);

  insert into public.incidents (event_type, actor_id, target_id, payload)
  values ('session_signal_lost', v_uid, null, v_payload);

  delete from public.active_sessions where id = p_session_id;

  return jsonb_build_object('status', 'signal_lost');
end;
$$;

create or replace function public.stop_study_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.active_sessions;
  v_duration int;
  v_payload jsonb;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  select *
    into v_session
    from public.active_sessions
   where id = p_session_id
     and user_id = v_uid
   for update;

  if not found then
    raise exception 'SESSION_NOT_FOUND' using errcode = 'P0002';
  end if;

  if (
    v_session.mode = 'pomodoro'
    and (
      (v_session.target_ends_at is not null and now() >= v_session.target_ends_at - interval '5 seconds')
      or now() >= v_session.started_at + interval '10 minutes'
    )
  ) or (
    v_session.mode = 'stopwatch'
    and now() >= v_session.started_at + interval '25 minutes'
  ) then
    raise exception 'PULSE_REQUIRED' using errcode = 'P0001';
  end if;

  v_duration := least(
    240,
    greatest(0, floor(extract(epoch from (now() - v_session.started_at)) / 60)::int)
  );

  if v_duration >= 1 then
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
      v_uid,
      v_session.mode,
      v_session.lesson_id,
      v_session.subject_id,
      v_session.event_id,
      'verified',
      v_duration,
      v_session.started_at,
      now(),
      v_session.started_local_hour
    );

    perform private.check_and_emit_rank_overtake(
      v_uid,
      v_duration,
      private.window_start('week', 210)
    );

    v_payload := jsonb_build_object(
      'mode', v_session.mode,
      'duration_minutes', v_duration,
      'early_stop', (v_session.mode = 'pomodoro')
    ) || private.public_lesson_payload(v_session.lesson_id, v_session.subject_id);

    insert into public.incidents (event_type, actor_id, target_id, payload)
    values ('session_verified', v_uid, null, v_payload);

    delete from public.active_sessions where id = p_session_id;

    return jsonb_build_object(
      'status', 'verified',
      'duration_minutes', v_duration
    );
  end if;

  delete from public.active_sessions where id = p_session_id;

  return jsonb_build_object(
    'status', 'discarded',
    'duration_minutes', 0
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- H3 — Drop public.active_sessions from supabase_realtime publication
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'active_sessions'
  ) then
    alter publication supabase_realtime drop table public.active_sessions;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Grant / Revoke Hygiene
-- -----------------------------------------------------------------------------
revoke all on all functions in schema private from public, anon, authenticated;

revoke all on function public.get_group_active_sessions() from public, anon;
grant execute on function public.get_group_active_sessions() to authenticated;

revoke all on function public.get_recent_group_blocks(timestamptz) from public, anon;
grant execute on function public.get_recent_group_blocks(timestamptz) to authenticated;

revoke all on function public.start_study_session(text, uuid, uuid, int, int, uuid) from public, anon;
grant execute on function public.start_study_session(text, uuid, uuid, int, int, uuid) to authenticated;

revoke all on function public.request_pulse_check(uuid) from public, anon;
grant execute on function public.request_pulse_check(uuid) to authenticated;

revoke all on function public.claim_pomodoro_session(uuid, text) from public, anon;
grant execute on function public.claim_pomodoro_session(uuid, text) to authenticated;

revoke all on function public.fail_pulse_check(uuid) from public, anon;
grant execute on function public.fail_pulse_check(uuid) to authenticated;

revoke all on function public.stop_study_session(uuid) from public, anon;
grant execute on function public.stop_study_session(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
