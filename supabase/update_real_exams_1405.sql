-- =============================================================================
-- POMO — Live DB Migration: Real 1405 Exam Dates & OS Syllabus (Guarded)
-- =============================================================================
-- Run ONCE in the Supabase SQL Editor for your project.
-- Safe to re-run (idempotent upsert + no-op delete if placeholders are gone).
--
-- What this does (inside a single transaction):
--   1. Aborts immediately (zero changes) if any of the 16 old placeholder
--      subjects (...0201..0216) are referenced by subject_progress,
--      study_sessions, active_sessions, or calendar_events (when present).
--   2. Updates default lessons ...0101 (OS-1), ...0102 (SA), ...0103 (AI),
--      ...0104 (LD) in place so existing lesson_id foreign keys stay intact.
--   3. Upserts OS-2 (...0105) and OS-3 (...0106).
--   4. Upserts the 8 confirmed OS subjects (...0301..0308).
--   5. Deletes the 16 unused placeholder subjects (...0201..0216).
--
-- Date anchors (date-only, 00:00 Asia/Tehran / UTC+03:30):
--   - OS-1: 14 Dey 1405 = 2027-01-04 (2027-01-03T20:30:00Z)
--   - OS-2: 21 Dey 1405 = 2027-01-11 (2027-01-10T20:30:00Z) — tentative
--           ("21 یا 27 دی"; 27 Dey 1405 = 2027-01-17)
--   - OS-3, SA, AI, LD: NULL (not announced)
--
-- Omitted on purpose: OS "Secondary Storage" (56 pages) — unassigned.
-- SA (self-paced / open choice), AI (TBD), LD (TBD) have 0 subject rows.
-- =============================================================================

begin;

do $$
declare
  v_old_subject_ids uuid[] := array[
    '00000000-0000-4000-8000-000000000201'::uuid,
    '00000000-0000-4000-8000-000000000202'::uuid,
    '00000000-0000-4000-8000-000000000203'::uuid,
    '00000000-0000-4000-8000-000000000204'::uuid,
    '00000000-0000-4000-8000-000000000205'::uuid,
    '00000000-0000-4000-8000-000000000206'::uuid,
    '00000000-0000-4000-8000-000000000207'::uuid,
    '00000000-0000-4000-8000-000000000208'::uuid,
    '00000000-0000-4000-8000-000000000209'::uuid,
    '00000000-0000-4000-8000-000000000210'::uuid,
    '00000000-0000-4000-8000-000000000211'::uuid,
    '00000000-0000-4000-8000-000000000212'::uuid,
    '00000000-0000-4000-8000-000000000213'::uuid,
    '00000000-0000-4000-8000-000000000214'::uuid,
    '00000000-0000-4000-8000-000000000215'::uuid,
    '00000000-0000-4000-8000-000000000216'::uuid
  ];
  v_progress_refs int := 0;
  v_study_refs int := 0;
  v_active_refs int := 0;
  v_calendar_refs int := 0;
begin
  select count(*) into v_progress_refs
    from public.subject_progress
   where subject_id = any(v_old_subject_ids);

  select count(*) into v_study_refs
    from public.study_sessions
   where subject_id = any(v_old_subject_ids);

  select count(*) into v_active_refs
    from public.active_sessions
   where subject_id = any(v_old_subject_ids);

  if to_regclass('public.calendar_events') is not null then
    execute 'select count(*) from public.calendar_events where subject_id = any($1)'
       into v_calendar_refs
      using v_old_subject_ids;
  end if;

  if v_progress_refs > 0
     or v_study_refs > 0
     or v_active_refs > 0
     or v_calendar_refs > 0 then
    raise exception using
      errcode = 'P0001',
      message = format(
        'ABORTED: placeholder subjects (...0201..0216) are still referenced (subject_progress=%s, study_sessions=%s, active_sessions=%s, calendar_events=%s). Inspect/migrate those rows before deleting placeholders.',
        v_progress_refs,
        v_study_refs,
        v_active_refs,
        v_calendar_refs
      );
  end if;
end $$;

-- Upsert the 6 default lessons (preserving UUIDs ...0101..0104).
insert into public.lessons (id, title, code, is_default, is_shared, created_by, exam_at, sort_order)
values
  (
    '00000000-0000-4000-8000-000000000101',
    'Operating System — Exam 1',
    'OS-1',
    true,
    true,
    null,
    timestamp '2027-01-04 00:00:00' at time zone 'Asia/Tehran',
    10
  ),
  (
    '00000000-0000-4000-8000-000000000105',
    'Operating System — Exam 2 (21 or 27 Dey)',
    'OS-2',
    true,
    true,
    null,
    timestamp '2027-01-11 00:00:00' at time zone 'Asia/Tehran',
    15
  ),
  (
    '00000000-0000-4000-8000-000000000106',
    'Operating System — Final',
    'OS-3',
    true,
    true,
    null,
    null,
    18
  ),
  (
    '00000000-0000-4000-8000-000000000102',
    'Software Analysis',
    'SA',
    true,
    true,
    null,
    null,
    20
  ),
  (
    '00000000-0000-4000-8000-000000000103',
    'Artificial Intelligence',
    'AI',
    true,
    true,
    null,
    null,
    30
  ),
  (
    '00000000-0000-4000-8000-000000000104',
    'Language Design',
    'LD',
    true,
    true,
    null,
    null,
    40
  )
on conflict (id) do update
set
  title = excluded.title,
  code = excluded.code,
  is_default = excluded.is_default,
  is_shared = excluded.is_shared,
  created_by = excluded.created_by,
  exam_at = excluded.exam_at,
  sort_order = excluded.sort_order;

-- Upsert the 8 confirmed Operating System subjects.
insert into public.subjects (id, lesson_id, title, total_pages, sort_order)
values
  -- OS-1 (14 Dey 1405 / 2027-01-04) — 510 pages total
  ('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000101', 'Introduction', 170, 10),
  ('00000000-0000-4000-8000-000000000302', '00000000-0000-4000-8000-000000000101', 'Process', 215, 20),
  ('00000000-0000-4000-8000-000000000303', '00000000-0000-4000-8000-000000000101', 'Thread', 125, 30),

  -- OS-2 (21 or 27 Dey 1405; anchored at 21 Dey / 2027-01-11) — 207 pages total
  ('00000000-0000-4000-8000-000000000304', '00000000-0000-4000-8000-000000000105', 'Scheduling', 94, 10),
  ('00000000-0000-4000-8000-000000000305', '00000000-0000-4000-8000-000000000105', 'Filesystem', 113, 20),

  -- OS-3 (date not announced) — 310 pages total
  ('00000000-0000-4000-8000-000000000306', '00000000-0000-4000-8000-000000000106', 'Memory — Part 1', 118, 10),
  ('00000000-0000-4000-8000-000000000307', '00000000-0000-4000-8000-000000000106', 'Memory — Part 2', 97, 20),
  ('00000000-0000-4000-8000-000000000308', '00000000-0000-4000-8000-000000000106', 'I/O', 95, 30)
on conflict (id) do update
set
  lesson_id = excluded.lesson_id,
  title = excluded.title,
  total_pages = excluded.total_pages,
  sort_order = excluded.sort_order;

-- Remove the 16 unreferenced placeholder subjects (guard above verified 0 refs).
delete from public.subjects
 where id in (
   '00000000-0000-4000-8000-000000000201',
   '00000000-0000-4000-8000-000000000202',
   '00000000-0000-4000-8000-000000000203',
   '00000000-0000-4000-8000-000000000204',
   '00000000-0000-4000-8000-000000000205',
   '00000000-0000-4000-8000-000000000206',
   '00000000-0000-4000-8000-000000000207',
   '00000000-0000-4000-8000-000000000208',
   '00000000-0000-4000-8000-000000000209',
   '00000000-0000-4000-8000-000000000210',
   '00000000-0000-4000-8000-000000000211',
   '00000000-0000-4000-8000-000000000212',
   '00000000-0000-4000-8000-000000000213',
   '00000000-0000-4000-8000-000000000214',
   '00000000-0000-4000-8000-000000000215',
   '00000000-0000-4000-8000-000000000216'
 );

commit;

-- Optional post-run verification query:
-- select l.code, l.title, l.exam_at at time zone 'Asia/Tehran' as exam_tehran,
--        count(s.id) as subject_count, coalesce(sum(s.total_pages), 0) as total_pages
--   from public.lessons l
--   left join public.subjects s on s.lesson_id = l.id
--  where l.is_default = true
--  group by l.id, l.code, l.title, l.exam_at, l.sort_order
--  order by l.sort_order;
