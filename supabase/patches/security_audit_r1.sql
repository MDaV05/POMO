-- =============================================================================
-- POMO — Forward-Only Security Audit Round 1 Migration (Idempotent)
-- Target: Postgres 15+ / Postgres 17 (Supabase SQL Editor)
--
-- PREREQUISITE: Run `supabase/patches/hardening_launch.sql` BEFORE this patch
-- on older deployments (this file adds Round-1 audit fixes on top of it and
-- does NOT re-create all `hardening_launch.sql` functions/policies). Do NOT
-- run superseded `calendar_fixes.sql` or `non_calendar_fixes.sql`. For fresh
-- installs, run `supabase/schema.sql` (plus `supabase/seed.sql`) instead.
--
-- Applies Round 1 audit fixes WITHOUT deleting any existing `private.app_config`
-- row (so existing study groups are not locked out on signup):
--   #1  (HIGH)   Per-user sliding-window cap on `subject_completed` incidents
--                (max 8 / 10m with advisory lock) + lesson/subject quotas
--   #3  (MEDIUM) `private.app_config.supabase_origin`, tightened
--                `profiles_avatar_url_check`, and `validate_profile_avatar_url`
--                BEFORE INSERT / UPDATE OF avatar_url trigger (fail closed)
--   #4  (MEDIUM) Calendar event immutability once started (public) or session-
--                referenced, `ends_at > now()` check, and BEFORE DELETE guard
--                protecting public events with active/settled sessions
--   #5  (LOW)    Reject internal whitespace in `admin_rotate_invite_code`
--                (`INVALID_INVITE_FORMAT`) and keep upsert-safe insert
--   #7  (LOW)    Drop `avatars_public_read`; owner-only authenticated SELECT
--   #8  (LOW)    Hardcode `'Asia/Tehran'` in `handle_auth_user_after_insert`
--                and add `char_length(timezone) <= 64` check on `profiles`
--   #9  (LOW)    Cap avatar Storage INSERT/UPDATE to
--                `<auth.uid()>/avatar.(png|webp)` (SELECT & DELETE stay owner
--                folder-scoped so legacy `avatar-<epoch_ms>.png` cleanup works
--                without allowing `anon` or cross-user listing)
--                for legacy timestamped avatar cleanup)
--   #11 (LOW)    Add `public.verify_signup_invite_code(text)` for service_role
--                only (companion Edge Function: `supabase/functions/signup`)
--   #13 (LOW)    Block leaving calendar event while `active_sessions` exists;
--                block deleting/moving subjects referenced by active, upcoming,
--                or session-bearing public calendar events
--   #14 (LOW)    Settle overdue stopwatches (>= 25m) in `start_study_session`
--
-- IMPORTANT POST-RUN STEP (Finding #3):
--   Avatar URL updates fail closed (`AVATAR_ORIGIN_NOT_CONFIGURED`) until you
--   configure `private.app_config.supabase_origin` with your project URL:
--     update private.app_config
--        set supabase_origin = 'https://YOUR_PROJECT_REF.supabase.co',
--            updated_at = now()
--      where id = 1;
--
--   Before applying if `profiles_avatar_url_check` or
--   `profiles_timezone_len_check` fails, inspect non-conforming rows with:
--     select id, avatar_url, timezone from public.profiles
--      where (avatar_url is not null and avatar_url !~ '\.(png|webp)(\?[A-Za-z0-9=&_-]+)?$')
--         or char_length(timezone) > 64;
--
--   PREREQUISITE: Base schema + calendar tables (`calendar_events`,
--   `calendar_event_participants`, `active_sessions.event_id`,
--   `study_sessions.event_id`, `private.session_pulses`) already applied.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- Finding #3 — `private.app_config.supabase_origin` & avatar URL pinning
-- -----------------------------------------------------------------------------
alter table private.app_config
  add column if not exists supabase_origin text;

alter table private.app_config
  drop constraint if exists app_config_supabase_origin_check;

alter table private.app_config
  add constraint app_config_supabase_origin_check check (
    supabase_origin is null
    or supabase_origin ~ '^https://[a-z0-9-]+\.supabase\.co$'
  );

alter table public.profiles
  drop constraint if exists profiles_avatar_url_check;

alter table public.profiles
  add constraint profiles_avatar_url_check check (
    avatar_url is null
    or (
      char_length(avatar_url) <= 512
      and position('..' in avatar_url) = 0
      and avatar_url ~ (
        '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/avatars/'
        || id::text
        || '/[A-Za-z0-9._-]+\.(png|webp)(\?[A-Za-z0-9=&_-]+)?$'
      )
    )
  );

create or replace function private.validate_profile_avatar_url()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_origin text;
  v_prefix text;
begin
  if new.avatar_url is null then
    return new;
  end if;

  select nullif(trim(cfg.supabase_origin), '')
    into v_origin
    from private.app_config cfg
   where cfg.id = 1;

  if v_origin is null then
    raise exception 'AVATAR_ORIGIN_NOT_CONFIGURED' using errcode = 'P0001';
  end if;

  v_prefix := rtrim(v_origin, '/') || '/storage/v1/object/public/avatars/' || new.id::text || '/';
  if not starts_with(new.avatar_url, v_prefix) then
    raise exception 'INVALID_AVATAR_ORIGIN' using errcode = '22023';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profiles_validate_avatar_url on public.profiles;
create trigger trg_profiles_validate_avatar_url
  before insert or update of avatar_url on public.profiles
  for each row
  execute function private.validate_profile_avatar_url();

-- -----------------------------------------------------------------------------
-- Finding #8 — Profile timezone length constraint & fixed signup default
-- -----------------------------------------------------------------------------
alter table public.profiles
  drop constraint if exists profiles_timezone_len_check;

alter table public.profiles
  add constraint profiles_timezone_len_check check (char_length(timezone) <= 64);

create or replace function private.handle_auth_user_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_username text := lower(trim(coalesce(new.raw_user_meta_data->>'username', '')));
  v_display_name text := left(trim(coalesce(new.raw_user_meta_data->>'display_name', '')), 60);
begin
  insert into public.profiles (id, username, display_name, timezone)
  values (
    new.id,
    v_username,
    coalesce(nullif(v_display_name, ''), v_username),
    'Asia/Tehran'
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Finding #1 — Sliding-window `subject_completed` cap + lesson/subject quotas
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

  if not found or not (v_meta.is_default or v_meta.is_shared) then
    return new;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('pomo_subj_inc:' || new.user_id::text, 0)
  );

  if (
    select count(*)::int
      from public.incidents i
     where i.actor_id = new.user_id
       and i.event_type = 'subject_completed'
       and i.created_at > now() - interval '10 minutes'
  ) >= 8 then
    return new;
  end if;

  if not exists (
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

create or replace function private.enforce_lesson_quota()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_need_total_check boolean := false;
  v_need_shared_check boolean := false;
begin
  if new.is_default = true or new.created_by is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_need_total_check := true;
    v_need_shared_check := (new.is_shared = true);
  else
    v_need_total_check := (
      new.created_by is distinct from old.created_by
      or old.is_default = true
    );
    v_need_shared_check := (
      new.is_shared = true
      and (
        old.is_shared = false
        or new.created_by is distinct from old.created_by
        or old.is_default = true
      )
    );
  end if;

  if not v_need_total_check and not v_need_shared_check then
    return new;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('pomo_lesson_quota:' || new.created_by::text, 0)
  );

  if v_need_total_check and (
    select count(*)::int
      from public.lessons l
     where l.created_by = new.created_by
       and l.is_default = false
       and (tg_op = 'INSERT' or l.id <> old.id)
  ) >= 20 then
    raise exception 'LESSON_LIMIT_EXCEEDED' using errcode = 'P0001';
  end if;

  if v_need_shared_check
     and not public.is_admin(new.created_by)
     and (
       select count(*)::int
         from public.lessons l
        where l.created_by = new.created_by
          and l.is_default = false
          and l.is_shared = true
          and (tg_op = 'INSERT' or l.id <> old.id)
     ) >= 5 then
    raise exception 'LESSON_LIMIT_EXCEEDED' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_lessons_enforce_quota on public.lessons;
create trigger trg_lessons_enforce_quota
  before insert or update on public.lessons
  for each row
  execute function private.enforce_lesson_quota();

create or replace function private.enforce_subject_quota()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_is_default boolean;
  v_cap int;
begin
  if tg_op = 'UPDATE' and new.lesson_id is not distinct from old.lesson_id then
    return new;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('pomo_subject_quota:' || new.lesson_id::text, 0)
  );

  select l.is_default
    into v_is_default
    from public.lessons l
   where l.id = new.lesson_id;

  if not found then
    raise exception 'LESSON_NOT_FOUND' using errcode = 'P0002';
  end if;

  v_cap := case when v_is_default then 200 else 50 end;

  if (
    select count(*)::int
      from public.subjects s
     where s.lesson_id = new.lesson_id
       and (tg_op = 'INSERT' or s.id <> old.id)
  ) >= v_cap then
    raise exception 'SUBJECT_LIMIT_EXCEEDED' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_subjects_enforce_quota on public.subjects;
create trigger trg_subjects_enforce_quota
  before insert or update of lesson_id on public.subjects
  for each row
  execute function private.enforce_subject_quota();

-- -----------------------------------------------------------------------------
-- Finding #4 & Finding #13 — Calendar event locks, delete guard, leave guard,
--                            and subject delete/move guard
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
  v_has_sessions boolean := false;
  v_is_internal_detach boolean := false;
  v_is_subject_fk_null boolean := false;
begin
  if tg_op = 'UPDATE' and new.creator_id <> old.creator_id then
    raise exception 'EVENT_CREATOR_IMMUTABLE' using errcode = '42501';
  end if;

  new.title := trim(coalesce(new.title, ''));
  if char_length(new.title) not between 1 and 80 then
    raise exception 'INVALID_EVENT_TITLE' using errcode = '22023';
  end if;

  new.notes := nullif(trim(coalesce(new.notes, '')), '');
  if new.notes is not null and char_length(new.notes) > 280 then
    raise exception 'INVALID_EVENT_NOTES' using errcode = '22023';
  end if;

  if tg_op = 'UPDATE' then
    v_has_sessions := exists (
      select 1 from public.active_sessions a where a.event_id = old.id
    ) or exists (
      select 1 from public.study_sessions ss where ss.event_id = old.id
    );

    -- Permit internal detach triggers (deleting/moving an unguarded parent
    -- lesson or subject) and FK ON DELETE SET NULL on an already-deleted
    -- subject row so historical cleanup cannot deadlock against the lock.
    v_is_internal_detach := (
      pg_trigger_depth() > 1
      and current_setting('pomo.internal_event_detach', true) = 'on'
      and new.starts_at is not distinct from old.starts_at
      and new.ends_at is not distinct from old.ends_at
      and new.is_public is not distinct from old.is_public
      and new.title is not distinct from old.title
      and new.notes is not distinct from old.notes
      and (new.lesson_id is null or new.lesson_id is not distinct from old.lesson_id)
      and new.subject_id is null
    );

    v_is_subject_fk_null := (
      new.starts_at is not distinct from old.starts_at
      and new.ends_at is not distinct from old.ends_at
      and new.is_public is not distinct from old.is_public
      and new.title is not distinct from old.title
      and new.notes is not distinct from old.notes
      and new.lesson_id is not distinct from old.lesson_id
      and old.subject_id is not null
      and new.subject_id is null
      and not exists (select 1 from public.subjects s where s.id = old.subject_id)
    );

    if (
      v_has_sessions
      or (old.is_public = true and old.starts_at <= now())
      or old.ends_at <= now()
    )
    and not v_is_internal_detach
    and not v_is_subject_fk_null
    and (
      new.starts_at is distinct from old.starts_at
      or new.ends_at is distinct from old.ends_at
      or new.is_public is distinct from old.is_public
      or new.title is distinct from old.title
      or new.notes is distinct from old.notes
      or new.lesson_id is distinct from old.lesson_id
      or new.subject_id is distinct from old.subject_id
    ) then
      raise exception 'EVENT_LOCKED_AFTER_START' using errcode = '42501';
    end if;
  end if;

  if new.starts_at is null or new.ends_at is null or new.ends_at <= new.starts_at then
    raise exception 'INVALID_EVENT_WINDOW' using errcode = '22023';
  end if;

  if (
    tg_op = 'INSERT'
    or new.starts_at is distinct from old.starts_at
    or new.ends_at is distinct from old.ends_at
  ) and new.ends_at <= now() then
    raise exception 'EVENT_ENDS_IN_PAST' using errcode = '22023';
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
     and (
       v_has_sessions
       or exists (
         select 1 from public.calendar_event_participants p
          where p.event_id = new.id
            and p.user_id <> new.creator_id
       )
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

create or replace function private.guard_calendar_event_delete()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
begin
  if old.is_public = true
     and exists (select 1 from public.profiles p where p.id = old.creator_id)
     and (
       exists (select 1 from public.active_sessions a where a.event_id = old.id)
       or exists (select 1 from public.study_sessions ss where ss.event_id = old.id)
     ) then
    raise exception 'EVENT_HAS_CREDITED_SESSIONS' using errcode = '42501';
  end if;
  return old;
end;
$$;

drop trigger if exists trg_calendar_events_guard_delete on public.calendar_events;
create trigger trg_calendar_events_guard_delete
  before delete on public.calendar_events
  for each row
  execute function private.guard_calendar_event_delete();

create or replace function private.guard_participant_leave_after_study()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
begin
  if exists (select 1 from public.calendar_events e where e.id = old.event_id)
     and exists (select 1 from public.profiles p where p.id = old.user_id)
     and (
       exists (
         select 1 from public.study_sessions ss
          where ss.event_id = old.event_id
            and ss.user_id = old.user_id
            and ss.status = 'verified'
       )
       or exists (
         select 1 from public.active_sessions a
          where a.event_id = old.event_id
            and a.user_id = old.user_id
       )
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

create or replace function private.detach_deleted_lesson_from_calendar_events()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
begin
  perform set_config('pomo.internal_event_detach', 'on', true);
  update public.calendar_events
     set lesson_id = null,
         subject_id = null
   where lesson_id = old.id
      or subject_id in (
        select s.id from public.subjects s where s.lesson_id = old.id
      );
  perform set_config('pomo.internal_event_detach', 'off', true);
  return old;
end;
$$;

drop trigger if exists trg_lessons_detach_calendar_events on public.lessons;
create trigger trg_lessons_detach_calendar_events
  before delete on public.lessons
  for each row
  execute function private.detach_deleted_lesson_from_calendar_events();

create or replace function private.guard_subject_active_event()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.lesson_id is not distinct from old.lesson_id then
    return new;
  end if;

  if exists (
    select 1
      from public.calendar_events e
     where e.subject_id = old.id
       and e.is_public = true
       and (
         e.ends_at > now()
         or exists (select 1 from public.active_sessions a where a.event_id = e.id)
         or exists (select 1 from public.study_sessions ss where ss.event_id = e.id)
       )
  ) then
    raise exception 'SUBJECT_IN_ACTIVE_EVENT' using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_subjects_block_active_event on public.subjects;
create trigger trg_subjects_block_active_event
  before delete or update of lesson_id on public.subjects
  for each row
  execute function private.guard_subject_active_event();

create or replace function private.detach_moved_subject_from_calendar_events()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
begin
  if new.lesson_id is distinct from old.lesson_id then
    perform set_config('pomo.internal_event_detach', 'on', true);
    update public.calendar_events
       set subject_id = null
     where subject_id = new.id
       and lesson_id is distinct from new.lesson_id;
    perform set_config('pomo.internal_event_detach', 'off', true);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_subjects_detach_calendar_events on public.subjects;
create trigger trg_subjects_detach_calendar_events
  before update of lesson_id on public.subjects
  for each row
  execute function private.detach_moved_subject_from_calendar_events();

-- -----------------------------------------------------------------------------
-- Finding #14 — Settle overdue stopwatch (>= 25m) in `start_study_session`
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

  -- Settle any pulse-open session, due Pomodoro, or overdue Stopwatch (>= 25m)
  -- for this caller before replacing it, so Pulse Check cannot be bypassed by restart.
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
         or (
           a.mode = 'stopwatch'
           and now() >= a.started_at + interval '25 minutes'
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

-- -----------------------------------------------------------------------------
-- Finding #5 — Reject internal whitespace in `admin_rotate_invite_code`
-- -----------------------------------------------------------------------------
create or replace function public.admin_rotate_invite_code(p_new_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := upper(trim(coalesce(p_new_code, '')));
  v_updated_at timestamptz;
begin
  if v_uid is null or not public.is_admin(v_uid) then
    raise exception 'FORBIDDEN_ADMIN_ONLY' using errcode = '42501';
  end if;

  if v_clean ~ '\s' then
    raise exception 'INVALID_INVITE_FORMAT' using errcode = '22023';
  end if;

  if char_length(v_clean) not between 4 and 64 then
    raise exception 'INVALID_INVITE_CODE_FORMAT' using errcode = '22023';
  end if;

  insert into private.app_config (id, invite_code_hash, updated_at)
  values (1, private.hash_invite_code(v_clean), now())
  on conflict (id) do update
    set invite_code_hash = excluded.invite_code_hash,
        updated_at = excluded.updated_at
  returning updated_at into v_updated_at;

  return jsonb_build_object(
    'ok', true,
    'updated_at', v_updated_at
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Finding #11 — Service-role-only invite verifier RPC for signup Edge Function
-- -----------------------------------------------------------------------------
create or replace function public.verify_signup_invite_code(p_code text)
returns boolean
language plpgsql
security definer
stable
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_expected_hash text;
begin
  if v_code = '' or v_code ~ '\s' or char_length(v_code) not between 4 and 64 then
    return false;
  end if;

  select cfg.invite_code_hash
    into v_expected_hash
    from private.app_config cfg
   where cfg.id = 1;

  if v_expected_hash is null then
    return false;
  end if;

  return private.hash_invite_code(v_code) = v_expected_hash;
end;
$$;

-- -----------------------------------------------------------------------------
-- Function grants & revokes
-- -----------------------------------------------------------------------------
revoke all on function private.validate_profile_avatar_url() from public, anon, authenticated;
revoke all on function private.handle_auth_user_after_insert() from public, anon, authenticated;
revoke all on function private.emit_subject_completed_incident() from public, anon, authenticated;
revoke all on function private.enforce_lesson_quota() from public, anon, authenticated;
revoke all on function private.enforce_subject_quota() from public, anon, authenticated;
revoke all on function private.normalize_calendar_event() from public, anon, authenticated;
revoke all on function private.guard_calendar_event_delete() from public, anon, authenticated;
revoke all on function private.guard_participant_leave_after_study() from public, anon, authenticated;
revoke all on function private.detach_deleted_lesson_from_calendar_events() from public, anon, authenticated;
revoke all on function private.guard_subject_active_event() from public, anon, authenticated;
revoke all on function private.detach_moved_subject_from_calendar_events() from public, anon, authenticated;

revoke all on function public.start_study_session(text, uuid, uuid, int, int, uuid) from public, anon;
grant execute on function public.start_study_session(text, uuid, uuid, int, int, uuid) to authenticated;

revoke all on function public.admin_rotate_invite_code(text) from public, anon;
grant execute on function public.admin_rotate_invite_code(text) to authenticated;

revoke all on function public.verify_signup_invite_code(text) from public, anon, authenticated;
grant execute on function public.verify_signup_invite_code(text) to service_role;

-- -----------------------------------------------------------------------------
-- Finding #4 & #13 — Guard lesson unshare/delete on active or credited public events
-- -----------------------------------------------------------------------------
create or replace function private.guard_lesson_unshare()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
begin
  if (old.is_default = true or old.is_shared = true)
     and not (new.is_default = true or new.is_shared = true)
     and exists (
       select 1 from public.calendar_events e
        where e.lesson_id = new.id
          and e.is_public = true
          and (
            e.ends_at > now()
            or exists (
              select 1 from public.active_sessions a where a.event_id = e.id
            )
            or exists (
              select 1 from public.study_sessions ss where ss.event_id = e.id
            )
          )
     ) then
    raise exception 'LESSON_USED_BY_PUBLIC_EVENT' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_lessons_guard_unshare on public.lessons;
create trigger trg_lessons_guard_unshare
  before update of is_shared, is_default on public.lessons
  for each row
  execute function private.guard_lesson_unshare();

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
          and (
            e.ends_at > now()
            or exists (
              select 1 from public.active_sessions a where a.event_id = e.id
            )
            or exists (
              select 1 from public.study_sessions ss where ss.event_id = e.id
            )
          )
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
-- Finding #7 & Finding #9 — Tighten `avatars` Storage RLS policies
-- -----------------------------------------------------------------------------
drop policy if exists "avatars_public_read" on storage.objects;
drop policy if exists "avatars_authenticated_select_own_folder" on storage.objects;
create policy "avatars_authenticated_select_own_folder"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_authenticated_insert_own_folder" on storage.objects;
create policy "avatars_authenticated_insert_own_folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and name ~ ('^' || auth.uid()::text || '/avatar\.(png|webp)$')
  );

drop policy if exists "avatars_authenticated_update_own_folder" on storage.objects;
create policy "avatars_authenticated_update_own_folder"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and name ~ ('^' || auth.uid()::text || '/avatar\.(png|webp)$')
  )
  with check (
    bucket_id = 'avatars'
    and name ~ ('^' || auth.uid()::text || '/avatar\.(png|webp)$')
  );

drop policy if exists "avatars_authenticated_delete_own_folder" on storage.objects;
create policy "avatars_authenticated_delete_own_folder"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- -----------------------------------------------------------------------------
-- Operator reminder (does NOT delete or overwrite existing app_config row)
-- -----------------------------------------------------------------------------
do $$
declare
  v_has_row boolean := false;
  v_origin text;
begin
  select true, nullif(trim(cfg.supabase_origin), '')
    into v_has_row, v_origin
    from private.app_config cfg
   where cfg.id = 1;

  if not coalesce(v_has_row, false) then
    raise notice 'ACTION REQUIRED: private.app_config has no row id = 1. Insert invite_code_hash and supabase_origin before accepting signups or avatar updates.';
  elsif v_origin is null then
    raise notice 'ACTION REQUIRED: private.app_config.supabase_origin is NULL. Avatar URL updates will fail with AVATAR_ORIGIN_NOT_CONFIGURED until you run: update private.app_config set supabase_origin = ''https://YOUR_PROJECT_REF.supabase.co'', updated_at = now() where id = 1;';
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
