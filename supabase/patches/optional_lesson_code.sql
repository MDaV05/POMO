-- Make lesson code optional.
-- Existing rows keep their codes; new/updated lessons may use a blank code
-- (up to 8 characters when provided). Idempotent and safe to re-run.

alter table public.lessons
  alter column code set default '';

-- Drop any CHECK constraint that targets the `code` column, even if it was
-- created manually under a different name.
do $$
declare
  con record;
begin
  for con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.lessons'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~* '\mcode\M'
  loop
    execute format('alter table public.lessons drop constraint %I', con.conname);
  end loop;
end $$;

alter table public.lessons
  add constraint lessons_code_check
  check (char_length(trim(code)) between 0 and 8);
