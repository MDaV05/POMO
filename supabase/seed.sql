-- =============================================================================
-- POMO — Default University Course Seed Data (Idempotent)
-- =============================================================================
-- Run AFTER supabase/schema.sql on a fresh database.
-- Inserts the 6 default shared lessons (Operating System split into 3 exams:
-- OS-1, OS-2, OS-3; plus Software Analysis, Artificial Intelligence, and
-- Language Design) and the 8 confirmed OS subjects.
--
-- Notes:
--   - Deterministic UUIDs + `on conflict (id) do nothing` make re-running safe
--     without overwriting edits made in the Admin panel. For updating an
--     existing live database that already has placeholder rows (...0201..0216),
--     run supabase/update_real_exams_1405.sql instead.
--   - Exam timestamps are date-only anchors at 00:00 Asia/Tehran (UTC+03:30):
--       OS-1: 14 Dey 1405 = 2027-01-04 (2027-01-03T20:30:00Z)
--       OS-2: 21 Dey 1405 = 2027-01-11 (2027-01-10T20:30:00Z) — tentative
--             ("21 یا 27 دی"; 27 Dey 1405 = 2027-01-17). Stored as the earlier
--             date conservatively so auto-pace does not underestimate workload.
--       OS-3, SA, AI, LD: exam_at is NULL (date not announced).
--   - Omitted on purpose: OS "Secondary Storage" (56 pages) is unassigned to
--     any exam; add it to the right OS lesson once confirmed.
--   - SA (self-paced / open choice), AI (TBD), and LD (TBD) intentionally have
--     0 subject rows because schema.sql enforces total_pages between 1 and 5000.
-- =============================================================================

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
on conflict (id) do nothing;

insert into public.subjects (id, lesson_id, title, total_pages, sort_order)
values
  -- Operating System — Exam 1 (14 Dey 1405 / 2027-01-04) — 510 pages total
  ('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000101', 'Introduction', 170, 10),
  ('00000000-0000-4000-8000-000000000302', '00000000-0000-4000-8000-000000000101', 'Process', 215, 20),
  ('00000000-0000-4000-8000-000000000303', '00000000-0000-4000-8000-000000000101', 'Thread', 125, 30),

  -- Operating System — Exam 2 (21 or 27 Dey 1405; anchored at 21 Dey / 2027-01-11) — 207 pages total
  ('00000000-0000-4000-8000-000000000304', '00000000-0000-4000-8000-000000000105', 'Scheduling', 94, 10),
  ('00000000-0000-4000-8000-000000000305', '00000000-0000-4000-8000-000000000105', 'Filesystem', 113, 20),

  -- Operating System — Final (date not announced) — 310 pages total
  ('00000000-0000-4000-8000-000000000306', '00000000-0000-4000-8000-000000000106', 'Memory — Part 1', 118, 10),
  ('00000000-0000-4000-8000-000000000307', '00000000-0000-4000-8000-000000000106', 'Memory — Part 2', 97, 20),
  ('00000000-0000-4000-8000-000000000308', '00000000-0000-4000-8000-000000000106', 'I/O', 95, 30)

  -- Unassigned (omitted until confirmed): Secondary Storage (56 pages)
  -- Software Analysis (0 subjects): open-choice / self-paced reading
  -- Artificial Intelligence (0 subjects): yet to be announced
  -- Language Design (0 subjects): yet to be announced
on conflict (id) do nothing;
