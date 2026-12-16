alter table public.profiles add column grade smallint check (grade between 9 and 12);
grant update (display_name, grade) on public.profiles to authenticated;