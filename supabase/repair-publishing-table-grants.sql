begin;
-- Dashboard reads remain restricted by the existing admin-only RLS policy.
grant select on table public.book_generation_jobs to authenticated;
grant select, update on table public.book_generation_jobs to service_role;
commit;
notify pgrst, 'reload schema';
