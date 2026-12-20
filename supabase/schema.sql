-- =============================================================================
-- POMO — Supabase Postgres Schema (Postgres 15+ / Supabase compatible)
-- =============================================================================
-- Idempotent setup script. Run in Supabase SQL Editor on a fresh project, then
-- run supabase/seed.sql to load the 4 default placeholder lessons & subjects.
--
-- Security model overview:
--   1. `private` schema is NEVER exposed via PostgREST. It holds:
--        - private.app_config       (SHA-256 hash of the signup invite code)
--        - private.session_pulses   (Pulse Check answer key, kept out of Realtime)
--   2. `public.active_sessions`, `public.study_sessions`, and `public.incidents`
--      reject all direct client INSERT/UPDATE/DELETE. Mutations go strictly
--      through SECURITY DEFINER RPCs with fixed search_path.
--   3. `anon` has NO table privileges on public tables and can only call
--      `public.get_lobby_ticker()` (aggregate counts, zero PII).
--   4. `auth.users` BEFORE INSERT trigger validates the signup invite code and
--      username regex, then strips `invite_code` from raw_user_meta_data so the
--      plaintext secret is not persisted in the user record or JWT metadata.
--
-- ⚠️ IMPORTANT: `private.app_config` starts EMPTY (fails closed). Signups and
-- avatar URL updates are rejected until you explicitly insert row `id = 1`
-- with your real `invite_code_hash` AND `supabase_origin`!
-- See the section "INITIAL APP CONFIG" below or README.md.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extensions & Private Schema
-- -----------------------------------------------------------------------------
create schema if not exists extensions;
-- Supabase pre-installs pgcrypto in `extensions`; this is a safe no-op there.
create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Private singleton config table (never exposed through PostgREST).
create table if not exists private.app_config (
  id int primary key check (id = 1),
  invite_code_hash text not null,
  supabase_origin text
    constraint app_config_supabase_origin_check check (
      supabase_origin is null
      or supabase_origin ~ '^https://[a-z0-9-]+\.supabase\.co$'
    ),
  updated_at timestamptz not null default now()
);
alter table private.app_config
  add column if not exists supabase_origin text;
alter table private.app_config
  drop constraint if exists app_config_supabase_origin_check;
alter table private.app_config
  add constraint app_config_supabase_origin_check check (
    supabase_origin is null
    or supabase_origin ~ '^https://[a-z0-9-]+\.supabase\.co$'
  );
alter table private.app_config enable row level security;
revoke all on table private.app_config from public, anon, authenticated;

-- =============================================================================
-- INITIAL APP CONFIG (FAILS CLOSED)
-- No default invite code or project origin is seeded in this schema.
-- Signups return INVALID_INVITE_CODE and avatar URL updates raise
-- AVATAR_ORIGIN_NOT_CONFIGURED until you explicitly configure row `id = 1`.
--
-- Run this in the SQL Editor (replace placeholders; invite code must have NO
-- whitespace and be 4-64 chars):
--   insert into private.app_config (id, invite_code_hash, supabase_origin, updated_at)
--   values (
--     1,
--     encode(
--       extensions.digest(convert_to(upper(trim('YOUR-REAL-SECRET-CODE')), 'UTF8'), 'sha256'),
--       'hex'
--     ),
--     'https://YOUR_PROJECT_REF.supabase.co',
--     now()
--   )
--   on conflict (id) do update
--     set invite_code_hash = excluded.invite_code_hash,
--         supabase_origin = excluded.supabase_origin,
--         updated_at = excluded.updated_at;
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2. Public Tables
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null check (char_length(trim(display_name)) between 1 and 60),
  avatar_url text
    constraint profiles_avatar_url_check check (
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
    ),
  is_admin boolean not null default false,
  hostility_mode text not null default 'passive_aggressive'
    check (hostility_mode in ('quiet', 'passive_aggressive', 'unhinged')),
  alerts_muted boolean not null default false,
  timezone text not null default 'Asia/Tehran'
    constraint profiles_timezone_len_check check (char_length(timezone) <= 64),
  afk_count int not null default 0 check (afk_count >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 80),
  code text not null default '' check (char_length(trim(code)) between 0 and 8),
  is_default boolean not null default false,
  is_shared boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  exam_at timestamptz,
  sort_order int not null default 100,
  created_at timestamptz not null default now()
);

create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 120),
  total_pages int not null check (total_pages between 1 and 5000),
  sort_order int not null default 100,
  created_at timestamptz not null default now()
);

create table if not exists public.subject_progress (
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  current_page int not null default 0 check (current_page >= 0),
  is_done boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, subject_id)
);

-- NOTE: pulse_code is intentionally NOT stored here because this table is
-- published over Supabase Realtime. The answer key lives in private.session_pulses.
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

create table if not exists public.active_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique not null references public.profiles(id) on delete cascade,
  mode text not null check (mode in ('pomodoro', 'stopwatch')),
  lesson_id uuid references public.lessons(id) on delete set null,
  subject_id uuid references public.subjects(id) on delete set null,
  event_id uuid references public.calendar_events(id) on delete set null,
  target_minutes int check (target_minutes is null or target_minutes between 1 and 180),
  started_at timestamptz not null default now(),
  target_ends_at timestamptz,
  pulse_expires_at timestamptz,
  started_local_hour int not null check (started_local_hour between 0 and 23),
  check (
    (mode = 'pomodoro' and target_minutes is not null and target_ends_at is not null)
    or (mode = 'stopwatch' and target_minutes is null and target_ends_at is null)
  )
);

-- Safe upgrade for existing databases created before the calendar feature.
alter table public.active_sessions
  add column if not exists event_id uuid references public.calendar_events(id) on delete set null;

-- Private answer-key table for Pulse Check anti-AFK verification.
create table if not exists private.session_pulses (
  session_id uuid primary key references public.active_sessions(id) on delete cascade,
  pulse_code text not null,
  expires_at timestamptz
);
alter table private.session_pulses enable row level security;
revoke all on table private.session_pulses from public, anon, authenticated;

create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  mode text not null check (mode in ('pomodoro', 'stopwatch')),
  lesson_id uuid references public.lessons(id) on delete set null,
  subject_id uuid references public.subjects(id) on delete set null,
  event_id uuid references public.calendar_events(id) on delete set null,
  status text not null check (status in ('verified', 'signal_lost')),
  duration_minutes int not null check (duration_minutes >= 0 and duration_minutes <= 240),
  started_at timestamptz not null,
  ended_at timestamptz not null default now(),
  started_local_hour int not null check (started_local_hour between 0 and 23)
);

alter table public.study_sessions
  add column if not exists event_id uuid references public.calendar_events(id) on delete set null;

create table if not exists public.incidents (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (
    event_type in (
      'session_verified',
      'session_signal_lost',
      'rank_overtaken',
      'subject_completed',
      'solidarity_ping'
    )
  ),
  actor_id uuid references public.profiles(id) on delete set null,
  target_id uuid references public.profiles(id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 3. Indexes
-- -----------------------------------------------------------------------------
create index if not exists idx_lessons_visibility
  on public.lessons (is_default, is_shared, created_by, sort_order);

create index if not exists idx_subjects_lesson_sort
  on public.subjects (lesson_id, sort_order);

create index if not exists idx_subject_progress_subject
  on public.subject_progress (subject_id);

create index if not exists idx_active_sessions_mode_ends
  on public.active_sessions (mode, target_ends_at, pulse_expires_at);

create index if not exists idx_study_sessions_user_ended
  on public.study_sessions (user_id, status, ended_at desc);

create index if not exists idx_study_sessions_ended_status
  on public.study_sessions (ended_at desc, status);

create index if not exists idx_study_sessions_lesson_ended
  on public.study_sessions (lesson_id, ended_at desc)
  where status = 'verified';

create index if not exists idx_incidents_created_at
  on public.incidents (created_at desc);

create index if not exists idx_incidents_actor_event_created
  on public.incidents (actor_id, event_type, created_at desc);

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
-- 4. Helper Functions
-- -----------------------------------------------------------------------------
create or replace function private.hash_invite_code(p_code text)
returns text
language sql
immutable
set search_path = extensions, pg_temp
as $$
  select encode(
    extensions.digest(convert_to(upper(trim(coalesce(p_code, ''))), 'UTF8'), 'sha256'),
    'hex'
  );
$$;

-- Generates a 3-character Pulse Check code from a 32-char unambiguous alphabet
-- (excludes 0, O, 1, I). 256 is divisible by 32, so modulo has zero bias.
create or replace function private.generate_pulse_code()
returns text
language plpgsql
volatile
set search_path = extensions, pg_temp
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := extensions.gen_random_bytes(3);
begin
  return substr(v_alphabet, (get_byte(v_bytes, 0) % 32) + 1, 1)
      || substr(v_alphabet, (get_byte(v_bytes, 1) % 32) + 1, 1)
      || substr(v_alphabet, (get_byte(v_bytes, 2) % 32) + 1, 1);
end;
$$;

-- Computes UTC start timestamp for 'today', 'week' (ISO Monday 00:00), or
-- 'all_time' (NULL) relative to the supplied fixed UTC offset in minutes.
create or replace function private.window_start(
  p_window text,
  p_tz_offset_minutes int default 210
)
returns timestamptz
language plpgsql
stable
set search_path = pg_catalog
as $$
declare
  v_offset int := greatest(-720, least(840, coalesce(p_tz_offset_minutes, 210)));
  v_local_now timestamp;
begin
  if p_window = 'all_time' then
    return null;
  end if;

  v_local_now := (now() at time zone 'UTC') + make_interval(mins => v_offset);

  if p_window = 'today' then
    return (date_trunc('day', v_local_now) - make_interval(mins => v_offset)) at time zone 'UTC';
  elsif p_window = 'week' then
    return (date_trunc('week', v_local_now) - make_interval(mins => v_offset)) at time zone 'UTC';
  end if;

  raise exception 'INVALID_WINDOW' using errcode = '22023';
end;
$$;

-- Returns safe lesson/subject metadata for public incident payloads. Private
-- custom lesson titles are NEVER leaked into the shared incident feed.
create or replace function private.public_lesson_payload(
  p_lesson_id uuid,
  p_subject_id uuid
)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_lesson record;
  v_subject_title text;
begin
  if p_lesson_id is null then
    return '{}'::jsonb;
  end if;

  select l.id, l.code, l.title, l.is_default, l.is_shared
    into v_lesson
    from public.lessons l
   where l.id = p_lesson_id;

  if not found then
    return '{}'::jsonb;
  end if;

  if not (v_lesson.is_default or v_lesson.is_shared) then
    return jsonb_build_object('private_lesson', true);
  end if;

  if p_subject_id is not null then
    select s.title
      into v_subject_title
      from public.subjects s
     where s.id = p_subject_id
       and s.lesson_id = p_lesson_id;
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'lesson_id', v_lesson.id,
    'lesson_code', v_lesson.code,
    'lesson_title', v_lesson.title,
    'subject_id', p_subject_id,
    'subject_title', v_subject_title
  ));
end;
$$;

-- Checks if p_actor_id overtook another user's weekly verified total (using
-- default UTC+03:30 week boundary for consistent group-wide alerts). Call
-- immediately AFTER inserting the new verified study_sessions row.
create or replace function private.check_and_emit_rank_overtake(
  p_actor_id uuid,
  p_added_minutes int,
  p_window_start timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_new_total int;
  v_prev_total int;
  v_overtook_id uuid;
  v_target_total int;
begin
  if p_added_minutes <= 0 then
    return null;
  end if;

  select coalesce(sum(ss.duration_minutes), 0)::int
    into v_new_total
    from public.study_sessions ss
   where ss.user_id = p_actor_id
     and ss.status = 'verified'
     and ss.ended_at >= p_window_start;

  v_prev_total := greatest(0, v_new_total - p_added_minutes);

  select t.user_id, t.total_minutes
    into v_overtook_id, v_target_total
    from (
      select ss.user_id, sum(ss.duration_minutes)::int as total_minutes
        from public.study_sessions ss
       where ss.status = 'verified'
         and ss.ended_at >= p_window_start
         and ss.user_id <> p_actor_id
       group by ss.user_id
    ) t
   where t.total_minutes > 0
     and v_prev_total <= t.total_minutes
     and v_new_total > t.total_minutes
   order by t.total_minutes desc, t.user_id asc
   limit 1;

  if v_overtook_id is not null then
    insert into public.incidents (event_type, actor_id, target_id, payload)
    values (
      'rank_overtaken',
      p_actor_id,
      v_overtook_id,
      jsonb_build_object(
        'new_total_minutes', v_new_total,
        'overtook_minutes', v_target_total,
        'window', 'week'
      )
    );
  end if;

  return v_overtook_id;
end;
$$;

-- Lazily settles abandoned/expired Pomodoro and Stopwatch sessions into `signal_lost`.
-- Uses FOR UPDATE SKIP LOCKED so concurrent callers never double-penalize.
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

-- RLS helper: checks if a user is an admin without recursing through RLS.
create or replace function public.is_admin(uid uuid)
returns boolean
language sql
security definer
stable
set search_path = public, private, extensions, pg_temp
as $$
  select coalesce(
    (select p.is_admin from public.profiles p where p.id = uid),
    false
  );
$$;

-- -----------------------------------------------------------------------------
-- 5. Triggers
-- -----------------------------------------------------------------------------

-- 5a. auth.users BEFORE INSERT: enforce invite code + username format.
--     Validates invite code FIRST so outsiders cannot probe existing usernames.
--     Strips `invite_code` from raw_user_meta_data after validation.
create or replace function private.handle_auth_user_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_invite_code text;
  v_expected_hash text;
  v_username text;
begin
  v_invite_code := upper(trim(coalesce(new.raw_user_meta_data->>'invite_code', '')));
  if v_invite_code = '' then
    raise exception 'INVALID_INVITE_CODE' using errcode = 'P0001';
  end if;

  select cfg.invite_code_hash
    into v_expected_hash
    from private.app_config cfg
   where cfg.id = 1;

  if v_expected_hash is null
     or private.hash_invite_code(v_invite_code) <> v_expected_hash then
    raise exception 'INVALID_INVITE_CODE' using errcode = 'P0001';
  end if;

  v_username := lower(trim(coalesce(new.raw_user_meta_data->>'username', '')));
  if v_username !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'INVALID_USERNAME' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.profiles p where p.username = v_username) then
    raise exception 'USERNAME_TAKEN' using errcode = 'P0001';
  end if;

  -- Do not persist the plaintext invite code in auth.users / JWT metadata.
  new.raw_user_meta_data := (coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'invite_code')
    || jsonb_build_object('username', v_username);

  return new;
end;
$$;

drop trigger if exists trg_pomo_validate_signup on auth.users;
create trigger trg_pomo_validate_signup
  before insert on auth.users
  for each row
  execute function private.handle_auth_user_before_insert();

-- GoTrue can write raw_user_meta_data via a follow-up UPDATE after INSERT,
-- so strip `invite_code` on metadata updates too so plaintext never persists.
create or replace function private.handle_auth_user_strip_invite()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if new.raw_user_meta_data ? 'invite_code' then
    new.raw_user_meta_data := new.raw_user_meta_data - 'invite_code';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_pomo_strip_invite_on_update on auth.users;
create trigger trg_pomo_strip_invite_on_update
  before update of raw_user_meta_data on auth.users
  for each row
  execute function private.handle_auth_user_strip_invite();

-- 5b. auth.users AFTER INSERT: create matching public.profiles row.
--     Always initializes timezone to 'Asia/Tehran' rather than trusting client
--     signup metadata.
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

drop trigger if exists trg_pomo_create_profile on auth.users;
create trigger trg_pomo_create_profile
  after insert on auth.users
  for each row
  execute function private.handle_auth_user_after_insert();

-- 5c. public.profiles BEFORE UPDATE: block self-escalation of is_admin, edits
--     to afk_count, id, or username from direct authenticated client calls.
--     INTENTIONALLY SECURITY INVOKER so `current_user` reflects the caller:
--       - Direct PostgREST client UPDATE -> current_user = 'authenticated' (blocked)
--       - SECURITY DEFINER RPCs & SQL Editor -> current_user = 'postgres' (allowed)
--       - service_role JWT -> allowed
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

-- 5c-2. public.profiles BEFORE INSERT OR UPDATE OF avatar_url: pin avatar URLs
--       to this deployment's configured `private.app_config.supabase_origin`.
--       Fails closed if `supabase_origin` is null/blank.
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

-- 5d. public.subject_progress BEFORE INSERT OR UPDATE: clamp page bounds and
--     auto-fill current_page = total_pages when marking is_done = true.
create or replace function private.clamp_subject_progress()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_total_pages int;
begin
  select s.total_pages
    into v_total_pages
    from public.subjects s
   where s.id = new.subject_id;

  if v_total_pages is null then
    raise exception 'SUBJECT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if new.is_done = true and (tg_op = 'INSERT' or old.is_done = false) then
    new.current_page := v_total_pages;
  else
    new.current_page := least(v_total_pages, greatest(0, coalesce(new.current_page, 0)));
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_subject_progress_clamp on public.subject_progress;
create trigger trg_subject_progress_clamp
  before insert or update on public.subject_progress
  for each row
  execute function private.clamp_subject_progress();

-- 5e. public.subject_progress AFTER INSERT OR UPDATE: emit subject_completed
--     incident when is_done flips false -> true on a default/shared lesson.
--     Serialized per user with a sliding-window cap (max 8 per 10 minutes) so
--     bulk imports succeed cleanly without flooding incidents/Realtime fan-out.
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

-- 5e-2. Per-user lesson & per-lesson subject quotas (serialized via advisory
--       xact locks so concurrent batches cannot race past caps).
--       - Custom lessons (is_default = false): max 20 per created_by;
--         max 5 shared custom lessons per non-admin created_by.
--       - Default lessons (is_default = true): exempt from lesson count cap.
--       - Subjects: max 50 per custom lesson, max 200 per default lesson.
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

-- 5f. public.calendar_events BEFORE INSERT OR UPDATE: normalize text, enforce
--     fixed-window validity, lesson visibility, public-event shared lesson, and
--     immutability once a public event starts or any session references it.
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

-- 5f-2. public.calendar_events BEFORE DELETE: protect public events that have
--       active or settled study sessions (still permits creator account cascade).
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

-- 5g. public.calendar_events AFTER INSERT: creator auto-joins own event.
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

-- 5h. public.calendar_event_participants BEFORE DELETE: block leaving an event
--     while an active session or verified study session is bound to it (still
--     allows ON DELETE CASCADE when the event itself or user profile is deleted).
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

-- 5i. public.lessons BEFORE UPDATE OF is_shared, is_default: block unsharing
--     a lesson while any active, upcoming, or session-bearing public calendar
--     event still references it.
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

-- 5j. public.lessons BEFORE DELETE: block deleting a shared/default lesson
--     referenced by an active, upcoming, or session-bearing public calendar
--     event. Named alphabetically before `trg_lessons_detach_calendar_events`
--     so it runs before detaching.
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

-- 5k. public.lessons BEFORE DELETE: atomically clear both lesson_id and
--     subject_id on linked calendar_events so FIFO ON DELETE SET NULL FKs
--     cannot null lesson_id before subject_id and trip trg_calendar_events_normalize.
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

-- 5l. public.subjects BEFORE DELETE / UPDATE OF lesson_id: block deleting or
--     moving a subject referenced by an active, upcoming, or session-bearing
--     public calendar event. Named alphabetically before detach/quota triggers.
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

-- Trigger: clear calendar_events.subject_id when a subject moves to a different
--          lesson, preventing private subject title leaks and broken invariants.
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

revoke all on function private.detach_moved_subject_from_calendar_events() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 6. Row Level Security (RLS) & Table Privileges
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.lessons enable row level security;
alter table public.subjects enable row level security;
alter table public.subject_progress enable row level security;
alter table public.active_sessions enable row level security;
alter table public.study_sessions enable row level security;
alter table public.incidents enable row level security;
alter table public.calendar_events enable row level security;
alter table public.calendar_event_participants enable row level security;

-- Lock down direct anon access on all tables and direct mutations on server-owned tables.
revoke all on table
  public.profiles,
  public.lessons,
  public.subjects,
  public.subject_progress,
  public.active_sessions,
  public.study_sessions,
  public.incidents,
  public.calendar_events,
  public.calendar_event_participants
from anon;

revoke insert, update, delete, truncate on table
  public.active_sessions,
  public.study_sessions,
  public.incidents
from authenticated;

revoke insert, delete, truncate on table public.profiles from authenticated;
revoke truncate on table public.lessons, public.subjects, public.subject_progress from authenticated;

-- Explicit table grants so API access does not depend on Supabase auto-grant defaults.
grant select, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.lessons, public.subjects, public.subject_progress to authenticated;
grant select on table public.active_sessions, public.study_sessions, public.incidents to authenticated;

-- Calendar tables: authenticated users get only the operations their RLS allows.
revoke all on table public.calendar_events, public.calendar_event_participants from public;
revoke update, truncate on table public.calendar_event_participants from authenticated;
revoke truncate on table public.calendar_events from authenticated;
grant select, insert, update, delete on table public.calendar_events to authenticated;
grant select, insert, delete on table public.calendar_event_participants to authenticated;

-- profiles
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated"
  on public.profiles for select
  to authenticated
  using (auth.uid() is not null);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- lessons
drop policy if exists "lessons_select_visible" on public.lessons;
create policy "lessons_select_visible"
  on public.lessons for select
  to authenticated
  using (is_default = true or is_shared = true or created_by = auth.uid());

drop policy if exists "lessons_insert_custom_or_admin" on public.lessons;
create policy "lessons_insert_custom_or_admin"
  on public.lessons for insert
  to authenticated
  with check (
    (is_default = false and created_by = auth.uid())
    or (is_default = true and public.is_admin(auth.uid()))
  );

drop policy if exists "lessons_update_owner_or_admin" on public.lessons;
create policy "lessons_update_owner_or_admin"
  on public.lessons for update
  to authenticated
  using (
    (is_default = false and created_by = auth.uid())
    or (is_default = true and public.is_admin(auth.uid()))
  )
  with check (
    (is_default = false and created_by = auth.uid())
    or (is_default = true and public.is_admin(auth.uid()))
  );

drop policy if exists "lessons_delete_owner_or_admin" on public.lessons;
create policy "lessons_delete_owner_or_admin"
  on public.lessons for delete
  to authenticated
  using (
    (is_default = false and created_by = auth.uid())
    or (is_default = true and public.is_admin(auth.uid()))
  );

-- subjects (inherit parent lesson permissions)
drop policy if exists "subjects_select_visible" on public.subjects;
create policy "subjects_select_visible"
  on public.subjects for select
  to authenticated
  using (
    exists (
      select 1 from public.lessons l
       where l.id = subjects.lesson_id
         and (l.is_default = true or l.is_shared = true or l.created_by = auth.uid())
    )
  );

drop policy if exists "subjects_insert_owner_or_admin" on public.subjects;
create policy "subjects_insert_owner_or_admin"
  on public.subjects for insert
  to authenticated
  with check (
    exists (
      select 1 from public.lessons l
       where l.id = subjects.lesson_id
         and (
           (l.is_default = false and l.created_by = auth.uid())
           or (l.is_default = true and public.is_admin(auth.uid()))
         )
    )
  );

drop policy if exists "subjects_update_owner_or_admin" on public.subjects;
create policy "subjects_update_owner_or_admin"
  on public.subjects for update
  to authenticated
  using (
    exists (
      select 1 from public.lessons l
       where l.id = subjects.lesson_id
         and (
           (l.is_default = false and l.created_by = auth.uid())
           or (l.is_default = true and public.is_admin(auth.uid()))
         )
    )
  )
  with check (
    exists (
      select 1 from public.lessons l
       where l.id = subjects.lesson_id
         and (
           (l.is_default = false and l.created_by = auth.uid())
           or (l.is_default = true and public.is_admin(auth.uid()))
         )
    )
  );

drop policy if exists "subjects_delete_owner_or_admin" on public.subjects;
create policy "subjects_delete_owner_or_admin"
  on public.subjects for delete
  to authenticated
  using (
    exists (
      select 1 from public.lessons l
       where l.id = subjects.lesson_id
         and (
           (l.is_default = false and l.created_by = auth.uid())
           or (l.is_default = true and public.is_admin(auth.uid()))
         )
    )
  );

-- subject_progress (shared/default readable by group; private lessons own-only)
drop policy if exists "subject_progress_select_visible" on public.subject_progress;
create policy "subject_progress_select_visible"
  on public.subject_progress for select
  to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1
        from public.subjects s
        join public.lessons l on l.id = s.lesson_id
       where s.id = subject_progress.subject_id
         and (l.is_default = true or l.is_shared = true)
    )
  );

drop policy if exists "subject_progress_insert_own" on public.subject_progress;
create policy "subject_progress_insert_own"
  on public.subject_progress for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1
        from public.subjects s
        join public.lessons l on l.id = s.lesson_id
       where s.id = subject_progress.subject_id
         and (l.is_default = true or l.is_shared = true or l.created_by = auth.uid())
    )
  );

drop policy if exists "subject_progress_update_own" on public.subject_progress;
create policy "subject_progress_update_own"
  on public.subject_progress for update
  to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (
      select 1
        from public.subjects s
        join public.lessons l on l.id = s.lesson_id
       where s.id = subject_progress.subject_id
         and (l.is_default = true or l.is_shared = true or l.created_by = auth.uid())
    )
  );

drop policy if exists "subject_progress_delete_own" on public.subject_progress;
create policy "subject_progress_delete_own"
  on public.subject_progress for delete
  to authenticated
  using (user_id = auth.uid());

-- active_sessions (own-row SELECT only; group view via get_group_active_sessions())
drop policy if exists "active_sessions_select_authenticated" on public.active_sessions;
create policy "active_sessions_select_authenticated"
  on public.active_sessions for select
  to authenticated
  using (user_id = auth.uid());

-- study_sessions (own-row SELECT only; aggregates via SECURITY DEFINER RPCs)
drop policy if exists "study_sessions_select_authenticated" on public.study_sessions;
create policy "study_sessions_select_authenticated"
  on public.study_sessions for select
  to authenticated
  using (user_id = auth.uid());

-- incidents (SELECT only; mutations via SECURITY DEFINER RPCs / triggers)
drop policy if exists "incidents_select_authenticated" on public.incidents;
create policy "incidents_select_authenticated"
  on public.incidents for select
  to authenticated
  using (auth.uid() is not null);

-- calendar_events (public visible to all authenticated; private owner-only)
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

-- calendar_event_participants (RSVP; visible alongside visible event)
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
-- 7. SECURITY DEFINER RPCs
-- -----------------------------------------------------------------------------

-- 7a. Unauthenticated lobby ticker: strictly aggregate counts, zero PII.
--     tonight_minutes uses a rolling 24h window so the ticker stays warm past midnight.
create or replace function public.get_lobby_ticker()
returns jsonb
language sql
security definer
stable
set search_path = public, private, extensions, pg_temp
as $$
  select jsonb_build_object(
    'active_count', (
      select count(*)::int
        from public.active_sessions a
       where (
         a.mode = 'stopwatch'
         and a.started_at > now() - interval '6 hours'
       )
       or (
         a.mode = 'pomodoro'
         and coalesce(a.pulse_expires_at, a.target_ends_at + interval '120 seconds') >= now()
       )
    ),
    'tonight_minutes', (
      select coalesce(sum(ss.duration_minutes), 0)::int
        from public.study_sessions ss
       where ss.status = 'verified'
         and ss.ended_at >= now() - interval '24 hours'
    )
  );
$$;

-- 7a-2. Active group sessions with private lesson/subject/event UUIDs masked.
--       Replaces direct group SELECT & Realtime on `public.active_sessions`.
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

-- 7a-3. Recent verified group study blocks for Night Shift Timeline (last <= 24h).
--       Omits private lesson_id/subject_id/event_id UUIDs so group timeline stays
--       populated after `study_sessions` RLS is restricted to own rows.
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

-- 7b. Starts a new Pomodoro or Stopwatch session for the caller.
--     Lazily sweeps any expired Pomodoros first, then settles any due or
--     pulse-open Pomodoro belonging to the caller inside grace windows so AFK
--     checks cannot be dodged by starting a fresh timer. `p_started_local_hour`
--     is kept in the signature for caller compatibility but ignored; local hour
--     is derived server-side from `profiles.timezone` (fallback `Asia/Tehran`).
--     Emits solidarity_ping between 00:00-04:59 when at least one other user
--     is actively studying. Optional `p_event_id` binds the session to a joined
--     calendar event and enforces the [starts_at - 15m, ends_at) focus window.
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

  -- Replace any existing session for this user (cascades private.session_pulses).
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

  -- Late-night solidarity ping (00:00–04:59 local), throttled to once per 10m per actor.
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

-- 7c. Opens (or returns) the Pulse Check challenge for a Pomodoro (>= 10m or due)
--     or Stopwatch (>= 25m). Never resets an already-started pulse_expires_at
--     window, and caps first creation for due Pomodoros at target_ends_at + 95s.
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

-- 7d. Verifies Pulse Check code within window and records a verified Pomodoro
--     or Stopwatch session. Wrong code raises INVALID_PULSE_CODE without deleting
--     the session so typos can be retried while the 90s window remains open.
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

-- 7e. Marks a missed/expired Pomodoro or Stopwatch as signal_lost and increments afk_count.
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

-- 7f. Ends a short Stopwatch (< 25m) or early-stopped Pomodoro (< 10m and not due).
--     Longer sessions and due Pomodoros require Pulse Check (`PULSE_REQUIRED`).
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

-- 7g. Ranked leaderboard + shared/default lesson & subject progress JSON.
--     VOLATILE because it lazily sweeps expired Pomodoros before aggregating.
--     Private custom lessons are never exposed in shared_lesson_progress or
--     active_lesson_id for other users.
create or replace function public.get_leaderboard(
  p_window text default 'week',
  p_lesson_id uuid default null,
  p_tz_offset_minutes int default 210
)
returns table (
  user_id uuid,
  username text,
  display_name text,
  avatar_url text,
  afk_count int,
  total_minutes int,
  is_active boolean,
  active_lesson_id uuid,
  last_session_at timestamptz,
  shared_lesson_progress jsonb
)
language plpgsql
security definer
volatile
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_start timestamptz;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  v_start := private.window_start(p_window, p_tz_offset_minutes);

  if p_lesson_id is not null then
    if not exists (
      select 1 from public.lessons l
       where l.id = p_lesson_id
         and (l.is_default = true or l.is_shared = true or l.created_by = v_uid)
    ) then
      raise exception 'FORBIDDEN_LESSON' using errcode = '42501';
    end if;
  end if;

  perform private.sweep_expired_pomodoros();

  return query
  with session_totals as (
    select
      ss.user_id,
      coalesce(sum(ss.duration_minutes), 0)::int as total_minutes
    from public.study_sessions ss
    where ss.status = 'verified'
      and (v_start is null or ss.ended_at >= v_start)
      and (p_lesson_id is null or ss.lesson_id = p_lesson_id)
    group by ss.user_id
  ),
  last_sessions as (
    select
      ss.user_id,
      max(ss.ended_at) as last_session_at
    from public.study_sessions ss
    where ss.status = 'verified'
    group by ss.user_id
  ),
  active_now as (
    select
      a.user_id,
      true as is_active,
      case
        when a.lesson_id is null then null
        when l.is_default = true or l.is_shared = true or l.created_by = v_uid then a.lesson_id
        else null
      end as active_lesson_id
    from public.active_sessions a
    left join public.lessons l on l.id = a.lesson_id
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
  ),
  -- Cardinality is strictly bounded by trg_lessons_enforce_quota (max 5 shared
  -- custom lessons per non-admin) and trg_subjects_enforce_quota (max 50
  -- subjects per custom lesson, max 200 per default lesson).
  user_subject_rows as (
    select
      p.id as user_id,
      l.id as lesson_id,
      l.code as lesson_code,
      l.title as lesson_title,
      l.is_default,
      l.sort_order as lesson_sort_order,
      l.created_at as lesson_created_at,
      s.id as subject_id,
      s.title as subject_title,
      s.total_pages,
      s.sort_order as subject_sort_order,
      s.created_at as subject_created_at,
      case
        when s.id is null then 0
        when coalesce(sp.is_done, false) then s.total_pages
        else least(coalesce(sp.current_page, 0), s.total_pages)
      end as current_page,
      coalesce(sp.is_done, false) as is_done
    from public.profiles p
    cross join public.lessons l
    left join public.subjects s on s.lesson_id = l.id
    left join public.subject_progress sp
      on sp.subject_id = s.id and sp.user_id = p.id
    where l.is_default = true or l.is_shared = true
  ),
  user_lesson_agg as (
    select
      usr.user_id,
      usr.lesson_id,
      usr.lesson_code,
      usr.lesson_title,
      usr.is_default,
      usr.lesson_sort_order,
      usr.lesson_created_at,
      coalesce(sum(usr.current_page), 0)::int as completed_pages,
      coalesce(sum(usr.total_pages), 0)::int as total_pages,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'subject_id', usr.subject_id,
            'title', usr.subject_title,
            'current_page', usr.current_page,
            'total_pages', usr.total_pages,
            'is_done', usr.is_done,
            'percent', case
              when usr.total_pages > 0
                then round((usr.current_page::numeric / usr.total_pages::numeric) * 100)::int
              else 0
            end
          )
          order by usr.subject_sort_order, usr.subject_created_at
        ) filter (where usr.subject_id is not null),
        '[]'::jsonb
      ) as subjects
    from user_subject_rows usr
    group by
      usr.user_id,
      usr.lesson_id,
      usr.lesson_code,
      usr.lesson_title,
      usr.is_default,
      usr.lesson_sort_order,
      usr.lesson_created_at
  ),
  user_progress_json as (
    select
      ula.user_id,
      jsonb_agg(
        jsonb_build_object(
          'lesson_id', ula.lesson_id,
          'code', ula.lesson_code,
          'title', ula.lesson_title,
          'is_default', ula.is_default,
          'done_pages', ula.completed_pages,
          'total_pages', ula.total_pages,
          'percent', case
            when ula.total_pages > 0
              then round((ula.completed_pages::numeric / ula.total_pages::numeric) * 100)::int
            else 0
          end,
          'subjects', ula.subjects
        )
        order by ula.lesson_sort_order, ula.lesson_created_at
      ) as shared_lesson_progress
    from user_lesson_agg ula
    group by ula.user_id
  )
  select
    p.id as user_id,
    p.username,
    p.display_name,
    p.avatar_url,
    p.afk_count,
    coalesce(st.total_minutes, 0)::int as total_minutes,
    coalesce(an.is_active, false) as is_active,
    an.active_lesson_id,
    ls.last_session_at,
    coalesce(upj.shared_lesson_progress, '[]'::jsonb) as shared_lesson_progress
  from public.profiles p
  left join session_totals st on st.user_id = p.id
  left join last_sessions ls on ls.user_id = p.id
  left join active_now an on an.user_id = p.id
  left join user_progress_json upj on upj.user_id = p.id
  order by
    coalesce(st.total_minutes, 0) desc,
    ls.last_session_at desc nulls last,
    p.username asc;
end;
$$;

-- 7h. Visible calendar events with participants and verified overlap credit.
--     Credit formula (also mirrored in src/lib/calendar.ts):
--     LEAST(duration_minutes, GREATEST(0, FLOOR(overlap_seconds / 60))).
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

-- 7i. Profile telemetry: Graveyard Ratio (0–100%, 00:00–04:59 local), 24h
--     histogram (int[24] index 0..23), current streak days, afk_count, plus
--     calendar hosted/joined event counts and verified event-minute credit.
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

-- 7j. Admin-only invite code rotation.
--     Rejects internal whitespace to stay aligned with signup input normalization.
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

-- 7k. Service-role-only invite code verifier used by `supabase/functions/signup`
--     to prevent GoTrue pre-trigger username enumeration.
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
-- 8. Function Grants & Revokes
-- -----------------------------------------------------------------------------
revoke all on all functions in schema private from public, anon, authenticated;

revoke all on function public.get_lobby_ticker() from public;
grant execute on function public.get_lobby_ticker() to anon, authenticated;

revoke all on function public.get_group_active_sessions() from public, anon;
grant execute on function public.get_group_active_sessions() to authenticated;

revoke all on function public.get_recent_group_blocks(timestamptz) from public, anon;
grant execute on function public.get_recent_group_blocks(timestamptz) to authenticated;

revoke all on function public.is_admin(uuid) from public, anon;
grant execute on function public.is_admin(uuid) to authenticated;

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

revoke all on function public.get_leaderboard(text, uuid, int) from public, anon;
grant execute on function public.get_leaderboard(text, uuid, int) to authenticated;

revoke all on function public.get_profile_telemetry(uuid) from public, anon;
grant execute on function public.get_profile_telemetry(uuid) to authenticated;

revoke all on function public.get_calendar_events() from public, anon;
grant execute on function public.get_calendar_events() to authenticated;

revoke all on function public.admin_rotate_invite_code(text) from public, anon;
grant execute on function public.admin_rotate_invite_code(text) to authenticated;

revoke all on function public.verify_signup_invite_code(text) from public, anon, authenticated;
grant execute on function public.verify_signup_invite_code(text) to service_role;

-- -----------------------------------------------------------------------------
-- 9. Realtime Publication
--    `public.active_sessions` is intentionally excluded so private lesson/event
--    UUIDs cannot be broadcast over Realtime; group view uses `get_group_active_sessions()`.
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'active_sessions'
    ) then
      alter publication supabase_realtime drop table public.active_sessions;
    end if;

    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'incidents'
    ) then
      alter publication supabase_realtime add table public.incidents;
    end if;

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

-- -----------------------------------------------------------------------------
-- 10. Storage Bucket & Policies (`avatars`)
--     Public bucket serves CDN URLs directly without any anon SELECT policy on
--     `storage.objects` (prevents UUID/timestamp listing). Writes/updates and
--     owner SELECT are restricted to `<auth.uid()>/avatar.(png|webp)` (max 2
--     objects per user). Delete covers `<auth.uid()>/...` so legacy timestamped
--     files can be cleaned up on replacement.
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  51200,
  array['image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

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
-- 11. Private Per-User Notification Preferences (`user_notification_prefs`)
--     Owner-only RLS so custom roast messages and personal schedules are never
--     readable by other group members (unlike `public.profiles`).
--     Self-contained & idempotent: safe to run standalone in Supabase SQL Editor.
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
