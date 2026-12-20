-- =============================================================================
-- ⚠️  DEPRECATED / SUPERSEDED — DO NOT RUN THIS PATCH
-- =============================================================================
-- This historical patch predates `hardening_launch.sql` and
-- `security_audit_r1.sql`. Re-running it would REGRESS critical security fixes
-- (`claim_pomodoro_session` duration capping, early-stop & stopwatch Pulse Check
-- guards, `PULSE_NOT_EXPIRED`, and `EVENT_LOCKED_AFTER_START`).
--
--   - Fresh database install:  run `supabase/schema.sql` (+ `supabase/seed.sql`).
--   - Existing live database:  run `supabase/patches/security_audit_r1.sql`.
--
-- The guard below intentionally aborts immediately if this file is executed.
-- =============================================================================
do $$
begin
  raise exception 'SUPERSEDED: supabase/patches/calendar_fixes.sql is deprecated and would regress later security fixes. Use supabase/schema.sql for fresh installs or supabase/patches/security_audit_r1.sql for existing deployments.';
end $$;

-- =============================================================================
-- [ARCHIVED REFERENCE] POMO — Historical Calendar SQL Patch
-- Target: Postgres 17 (Supabase SQL Editor)
--
-- HISTORICAL NOTE (superseded — do NOT execute):
--   1. Previously run before `non_calendar_fixes.sql`, `hardening_launch.sql`,
--      and `security_audit_r1.sql`.
--   2. Although this file avoided redefining `start_study_session`, it DOES
--      redefine `sweep_expired_pomodoros`, `claim_pomodoro_session`,
--      `fail_pulse_check`, `stop_study_session`, and `normalize_calendar_event`,
--      so re-running it WILL regress `hardening_launch.sql` and
--      `security_audit_r1.sql` security fixes.
--
-- Bugs fixed in this patch:
--   - Resolves 404 PGRST202 on `POST /rest/v1/rpc/get_calendar_events`.
--   - Masks unshared lessons/subjects (and their UUIDs) in `get_calendar_events()`.
--   - Blocks unsharing/de-defaulting a lesson while any non-ended public event
--     references it (`LESSON_USED_BY_PUBLIC_EVENT`).
--   - Atomically clears both `lesson_id` and `subject_id` on `calendar_events`
--     in `BEFORE DELETE ON public.lessons` so independent FIFO `ON DELETE SET NULL`
--     FKs cannot trip `trg_calendar_events_normalize`.
--   - Scopes `get_profile_telemetry()` calendar counts and minutes to events
--     visible to `auth.uid()` (`is_public = true or creator_id = auth.uid()`).
--   - Computes `total_credited_minutes` strictly from current participants so
--     `sum(participants[].credited_minutes) === total_credited_minutes`.
--   - Blocks flipping `is_public: true -> false` while non-owner attendees
--     remain on a non-ended event (`EVENT_HAS_PARTICIPANTS`).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tables, Upgrade Columns & Indexes
-- -----------------------------------------------------------------------------
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 80),
  notes text check (notes is null or char_length(notes) <= 280),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  is_public boolean not null default false,
  lesson_id uuid references public.lessons(id) on delete set null,
  subject_id uuid references public.subjects(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (ends_at - starts_at between interval '15 minutes' and interval '12 hours')
);

create table if not exists public.calendar_event_participants (
  event_id uuid not null references public.calendar_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

alter table public.active_sessions
  add column if not exists event_id uuid references public.calendar_events(id) on delete set null;

alter table public.study_sessions
  add column if not exists event_id uuid references public.calendar_events(id) on delete set null;

create index if not exists idx_calendar_events_visible_window
  on public.calendar_events (is_public, starts_at, ends_at);

create index if not exists idx_calendar_events_creator
  on public.calendar_events (creator_id, starts_at);

create index if not exists idx_calendar_event_participants_user
  on public.calendar_event_participants (user_id, joined_at);

create index if not exists idx_active_sessions_event
  on public.active_sessions (event_id)
  where event_id is not null;

create index if not exists idx_study_sessions_event
  on public.study_sessions (event_id)
  where event_id is not null and status = 'verified';

-- -----------------------------------------------------------------------------
-- 2. Triggers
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
    -- Allow FK ON DELETE SET NULL on subject_id for an ended historical public
    -- event whose lesson was later unshared, while still rejecting any edit
    -- that attaches/keeps a private lesson on a public event.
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

create or replace function private.auto_join_calendar_event()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
begin
  insert into public.calendar_event_participants (event_id, user_id)
  values (new.id, new.creator_id)
  on conflict (event_id, user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_calendar_events_auto_join on public.calendar_events;
create trigger trg_calendar_events_auto_join
  after insert on public.calendar_events
  for each row
  execute function private.auto_join_calendar_event();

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
          and e.ends_at > now()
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

create or replace function private.detach_deleted_lesson_from_calendar_events()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
begin
  update public.calendar_events
     set lesson_id = null,
         subject_id = null
   where lesson_id = old.id
      or subject_id in (
        select s.id from public.subjects s where s.lesson_id = old.id
      );
  return old;
end;
$$;

drop trigger if exists trg_lessons_detach_calendar_events on public.lessons;
create trigger trg_lessons_detach_calendar_events
  before delete on public.lessons
  for each row
  execute function private.detach_deleted_lesson_from_calendar_events();

create or replace function private.detach_moved_subject_from_calendar_events()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
begin
  if new.lesson_id is distinct from old.lesson_id then
    update public.calendar_events
       set subject_id = null
     where subject_id = new.id
       and lesson_id is distinct from new.lesson_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_subjects_detach_calendar_events on public.subjects;
create trigger trg_subjects_detach_calendar_events
  before update of lesson_id on public.subjects
  for each row
  execute function private.detach_moved_subject_from_calendar_events();

revoke all on function private.normalize_calendar_event() from public, anon, authenticated;
revoke all on function private.auto_join_calendar_event() from public, anon, authenticated;
revoke all on function private.guard_lesson_unshare() from public, anon, authenticated;
revoke all on function private.detach_deleted_lesson_from_calendar_events() from public, anon, authenticated;
revoke all on function private.detach_moved_subject_from_calendar_events() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Row Level Security (RLS) & Table Privileges
-- -----------------------------------------------------------------------------
alter table public.calendar_events enable row level security;
alter table public.calendar_event_participants enable row level security;

revoke all on table public.calendar_events, public.calendar_event_participants from public, anon;
revoke update, truncate on table public.calendar_event_participants from authenticated;
revoke truncate on table public.calendar_events from authenticated;
grant select, insert, update, delete on table public.calendar_events to authenticated;
grant select, insert, delete on table public.calendar_event_participants to authenticated;

drop policy if exists "calendar_events_select_visible" on public.calendar_events;
create policy "calendar_events_select_visible"
  on public.calendar_events for select
  to authenticated
  using (
    auth.uid() is not null
    and (calendar_events.is_public = true or calendar_events.creator_id = auth.uid())
  );

drop policy if exists "calendar_events_insert_own" on public.calendar_events;
create policy "calendar_events_insert_own"
  on public.calendar_events for insert
  to authenticated
  with check (
    auth.uid() is not null
    and calendar_events.creator_id = auth.uid()
    and (
      calendar_events.lesson_id is null
      or exists (
        select 1 from public.lessons l
         where l.id = calendar_events.lesson_id
           and (l.is_default = true or l.is_shared = true or l.created_by = auth.uid())
      )
    )
    and (
      calendar_events.is_public = false
      or calendar_events.lesson_id is null
      or exists (
        select 1 from public.lessons l
         where l.id = calendar_events.lesson_id
           and (l.is_default = true or l.is_shared = true)
      )
    )
    and (
      calendar_events.subject_id is null
      or (
        calendar_events.lesson_id is not null
        and exists (
          select 1 from public.subjects s
           where s.id = calendar_events.subject_id
             and s.lesson_id = calendar_events.lesson_id
        )
      )
    )
  );

drop policy if exists "calendar_events_update_own" on public.calendar_events;
create policy "calendar_events_update_own"
  on public.calendar_events for update
  to authenticated
  using (calendar_events.creator_id = auth.uid())
  with check (
    calendar_events.creator_id = auth.uid()
    and (
      calendar_events.lesson_id is null
      or exists (
        select 1 from public.lessons l
         where l.id = calendar_events.lesson_id
           and (l.is_default = true or l.is_shared = true or l.created_by = auth.uid())
      )
    )
    and (
      calendar_events.is_public = false
      or calendar_events.lesson_id is null
      or exists (
        select 1 from public.lessons l
         where l.id = calendar_events.lesson_id
           and (l.is_default = true or l.is_shared = true)
      )
    )
    and (
      calendar_events.subject_id is null
      or (
        calendar_events.lesson_id is not null
        and exists (
          select 1 from public.subjects s
           where s.id = calendar_events.subject_id
             and s.lesson_id = calendar_events.lesson_id
        )
      )
    )
  );

drop policy if exists "calendar_events_delete_owner_or_admin" on public.calendar_events;
create policy "calendar_events_delete_owner_or_admin"
  on public.calendar_events for delete
  to authenticated
  using (
    calendar_events.creator_id = auth.uid()
    or (calendar_events.is_public = true and public.is_admin(auth.uid()))
  );

drop policy if exists "calendar_participants_select_visible" on public.calendar_event_participants;
create policy "calendar_participants_select_visible"
  on public.calendar_event_participants for select
  to authenticated
  using (
    auth.uid() is not null
    and exists (
      select 1 from public.calendar_events e
       where e.id = calendar_event_participants.event_id
         and (e.is_public = true or e.creator_id = auth.uid())
    )
  );

drop policy if exists "calendar_participants_insert_own" on public.calendar_event_participants;
create policy "calendar_participants_insert_own"
  on public.calendar_event_participants for insert
  to authenticated
  with check (
    auth.uid() is not null
    and calendar_event_participants.user_id = auth.uid()
    and exists (
      select 1 from public.calendar_events e
       where e.id = calendar_event_participants.event_id
         and (e.is_public = true or e.creator_id = auth.uid())
         and now() < e.ends_at
    )
  );

drop policy if exists "calendar_participants_delete_own" on public.calendar_event_participants;
create policy "calendar_participants_delete_own"
  on public.calendar_event_participants for delete
  to authenticated
  using (
    calendar_event_participants.user_id = auth.uid()
    and exists (
      select 1 from public.calendar_events e
       where e.id = calendar_event_participants.event_id
         and e.creator_id <> auth.uid()
         and now() < e.ends_at
    )
  );

-- -----------------------------------------------------------------------------
-- 4. RPCs (`get_calendar_events`, updated `get_profile_telemetry`)
-- -----------------------------------------------------------------------------
create or replace function public.get_calendar_events()
returns jsonb
language plpgsql
security definer
stable
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  with visible_events as (
    select e.*
      from public.calendar_events e
     where e.is_public = true or e.creator_id = v_uid
  ),
  participant_rows as (
    select
      p.event_id,
      p.user_id,
      p.joined_at,
      pr.username,
      pr.display_name,
      pr.avatar_url,
      (p.user_id = e.creator_id) as is_creator,
      coalesce((
        select sum(
          least(
            ss.duration_minutes,
            greatest(
              0,
              floor(
                extract(epoch from (
                  least(ss.ended_at, e.ends_at) - greatest(ss.started_at, e.starts_at)
                )) / 60
              )::int
            )
          )
        )::int
          from public.study_sessions ss
         where ss.user_id = p.user_id
           and ss.event_id = e.id
           and ss.status = 'verified'
      ), 0) as credited_minutes
    from public.calendar_event_participants p
    join visible_events e on e.id = p.event_id
    join public.profiles pr on pr.id = p.user_id
  ),
  participant_agg as (
    select
      event_id,
      count(*)::int as participant_count,
      jsonb_agg(
        jsonb_build_object(
          'user_id', user_id,
          'username', username,
          'display_name', display_name,
          'avatar_url', avatar_url,
          'joined_at', joined_at,
          'credited_minutes', credited_minutes,
          'is_creator', is_creator
        )
        order by credited_minutes desc, joined_at asc, user_id asc
      ) as participants
    from participant_rows
    group by event_id
  ),
  credited_agg as (
    select
      event_id,
      coalesce(sum(credited_minutes), 0)::int as total_credited_minutes
    from participant_rows
    group by event_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', e.id,
        'creator_id', e.creator_id,
        'title', e.title,
        'notes', e.notes,
        'starts_at', e.starts_at,
        'ends_at', e.ends_at,
        'is_public', e.is_public,
        'lesson_id', case when l.id is not null then e.lesson_id else null end,
        'subject_id', case when s.id is not null then e.subject_id else null end,
        'created_at', e.created_at,
        'updated_at', e.updated_at,
        'lesson_code', l.code,
        'lesson_title', l.title,
        'subject_title', s.title,
        'creator_username', cp.username,
        'creator_display_name', cp.display_name,
        'creator_avatar_url', cp.avatar_url,
        'is_joined', (
          e.creator_id = v_uid
          or exists (
            select 1 from public.calendar_event_participants mp
             where mp.event_id = e.id and mp.user_id = v_uid
          )
        ),
        'is_owner', e.creator_id = v_uid,
        'scheduled_minutes', floor(extract(epoch from (e.ends_at - e.starts_at)) / 60)::int,
        'participant_count', coalesce(pa.participant_count, 0),
        'total_credited_minutes', coalesce(ca.total_credited_minutes, 0),
        'participants', coalesce(pa.participants, '[]'::jsonb)
      )
      order by e.starts_at asc, e.created_at asc
    ),
    '[]'::jsonb
  )
  into v_result
  from visible_events e
  left join public.lessons l
    on l.id = e.lesson_id
   and (l.is_default = true or l.is_shared = true or l.created_by = v_uid)
  left join public.subjects s
    on s.id = e.subject_id
   and s.lesson_id = e.lesson_id
   and l.id is not null
  left join public.profiles cp on cp.id = e.creator_id
  left join participant_agg pa on pa.event_id = e.id
  left join credited_agg ca on ca.event_id = e.id;

  return v_result;
end;
$$;

revoke all on function public.get_calendar_events() from public, anon;
grant execute on function public.get_calendar_events() to authenticated;

create or replace function public.get_profile_telemetry(p_target_user_id uuid)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_tz text;
  v_today date;
  v_total int := 0;
  v_graveyard int := 0;
  v_ratio numeric := 0;
  v_histogram int[];
  v_streak int := 0;
  v_last_session_at timestamptz;
  v_hosted_events int := 0;
  v_joined_events int := 0;
  v_event_verified_minutes int := 0;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  select p.id, p.afk_count, p.timezone
    into v_profile
    from public.profiles p
   where p.id = p_target_user_id;

  if not found then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0002';
  end if;

  v_tz := coalesce(nullif(trim(v_profile.timezone), ''), 'Asia/Tehran');
  begin
    v_today := (now() at time zone v_tz)::date;
  exception when invalid_parameter_value then
    v_tz := 'Asia/Tehran';
    v_today := (now() at time zone v_tz)::date;
  end;

  select
    coalesce(sum(ss.duration_minutes), 0)::int,
    coalesce(sum(ss.duration_minutes) filter (where ss.started_local_hour between 0 and 4), 0)::int,
    max(ss.ended_at)
    into v_total, v_graveyard, v_last_session_at
    from public.study_sessions ss
   where ss.user_id = p_target_user_id
     and ss.status = 'verified';

  if v_total > 0 then
    v_ratio := round((v_graveyard::numeric / v_total::numeric) * 100, 1);
  else
    v_ratio := 0;
  end if;

  select array_agg(coalesce(h.mins, 0) order by gs.hr)
    into v_histogram
    from generate_series(0, 23) as gs(hr)
    left join (
      select ss.started_local_hour as hr, sum(ss.duration_minutes)::int as mins
        from public.study_sessions ss
       where ss.user_id = p_target_user_id
         and ss.status = 'verified'
       group by ss.started_local_hour
    ) h on h.hr = gs.hr;

  with active_days as (
    select distinct (ss.ended_at at time zone v_tz)::date as study_day
      from public.study_sessions ss
     where ss.user_id = p_target_user_id
       and ss.status = 'verified'
       and ss.duration_minutes >= 1
  ),
  anchor as (
    select case
      when exists (select 1 from active_days where study_day = v_today) then v_today
      when exists (select 1 from active_days where study_day = v_today - 1) then v_today - 1
      else null
    end as start_day
  ),
  numbered as (
    select
      ad.study_day,
      (row_number() over (order by ad.study_day desc)::int - 1) as rn
    from active_days ad
    cross join anchor a
    where a.start_day is not null
      and ad.study_day <= a.start_day
  )
  select count(*)::int
    into v_streak
    from numbered n
    cross join anchor a
   where a.start_day is not null
     and n.study_day = a.start_day - n.rn;

  select count(*)::int
    into v_hosted_events
    from public.calendar_events e
   where e.creator_id = p_target_user_id
     and (e.is_public = true or e.creator_id = v_uid);

  select count(*)::int
    into v_joined_events
    from public.calendar_event_participants p
    join public.calendar_events e on e.id = p.event_id
   where p.user_id = p_target_user_id
     and e.creator_id <> p_target_user_id
     and (e.is_public = true or e.creator_id = v_uid);

  select coalesce(sum(
           least(
             ss.duration_minutes,
             greatest(
               0,
               floor(
                 extract(epoch from (
                   least(ss.ended_at, e.ends_at) - greatest(ss.started_at, e.starts_at)
                 )) / 60
               )::int
             )
           )
         ), 0)::int
    into v_event_verified_minutes
    from public.study_sessions ss
    join public.calendar_events e on e.id = ss.event_id
   where ss.user_id = p_target_user_id
     and ss.status = 'verified'
     and ss.event_id is not null
     and (e.is_public = true or e.creator_id = v_uid);

  return jsonb_build_object(
    'user_id', p_target_user_id,
    'total_minutes', v_total,
    'graveyard_minutes', v_graveyard,
    'graveyard_ratio', v_ratio,
    'hourly_histogram', to_jsonb(v_histogram),
    'streak_days', coalesce(v_streak, 0),
    'afk_count', v_profile.afk_count,
    'last_session_at', v_last_session_at,
    'hosted_events', v_hosted_events,
    'joined_events', v_joined_events,
    'event_verified_minutes', v_event_verified_minutes
  );
end;
$$;

revoke all on function public.get_profile_telemetry(uuid) from public, anon;
grant execute on function public.get_profile_telemetry(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 4b. Session sweep/settle RPCs updated to preserve `event_id`
--     Mirrors `supabase/schema.sql` so calendar-bound focus sessions do not
--     silently drop `event_id` to NULL on settle/sweep when upgrading an older DB.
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
     where a.mode = 'pomodoro'
       and (
         (a.pulse_expires_at is not null and now() > a.pulse_expires_at + interval '10 seconds')
         or (a.pulse_expires_at is null and a.target_ends_at is not null and now() > a.target_ends_at + interval '120 seconds')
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
      coalesce(v_row.pulse_expires_at, v_row.target_ends_at + interval '90 seconds'),
      v_row.started_local_hour
    );

    update public.profiles
       set afk_count = afk_count + 1
     where id = v_row.user_id;

    v_payload := jsonb_build_object(
      'mode', v_row.mode,
      'reason', 'pulse_expired',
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

  if v_session.mode <> 'pomodoro' or v_session.target_ends_at is null then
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

  v_duration := least(
    v_session.target_minutes,
    greatest(1, floor(extract(epoch from (v_session.target_ends_at - v_session.started_at)) / 60)::int)
  );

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

  if v_session.mode <> 'pomodoro' then
    raise exception 'INVALID_SESSION_MODE' using errcode = '22023';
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
    now(),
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

  if v_session.mode = 'pomodoro'
     and v_session.target_ends_at is not null
     and now() >= v_session.target_ends_at - interval '5 seconds' then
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

revoke all on function private.sweep_expired_pomodoros() from public, anon, authenticated;
revoke all on function public.claim_pomodoro_session(uuid, text) from public, anon;
grant execute on function public.claim_pomodoro_session(uuid, text) to authenticated;
revoke all on function public.fail_pulse_check(uuid) from public, anon;
grant execute on function public.fail_pulse_check(uuid) to authenticated;
revoke all on function public.stop_study_session(uuid) from public, anon;
grant execute on function public.stop_study_session(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Realtime Publication
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'calendar_events'
    ) then
      alter publication supabase_realtime add table public.calendar_events;
    end if;

    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'calendar_event_participants'
    ) then
      alter publication supabase_realtime add table public.calendar_event_participants;
    end if;
  end if;
end;
$$;

-- Ask PostgREST to pick up the new tables and RPC signatures immediately.
notify pgrst, 'reload schema';
