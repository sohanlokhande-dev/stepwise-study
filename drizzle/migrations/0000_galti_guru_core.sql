create type public.app_role as enum ('student', 'teacher');

-- profiles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now()
);
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;

-- roles
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "Users read own roles" on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

-- one-time role choice
create or replace function public.choose_role(_role public.app_role)
returns public.app_role language plpgsql security definer set search_path = public as $$
declare existing public.app_role;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select role into existing from public.user_roles where user_id = auth.uid() limit 1;
  if existing is not null then return existing; end if;
  insert into public.user_roles (user_id, role) values (auth.uid(), _role);
  return _role;
end $$;
revoke execute on function public.choose_role(public.app_role) from public, anon;
grant execute on function public.choose_role(public.app_role) to authenticated;

-- classes
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null,
  name text not null,
  join_code text not null unique,
  created_at timestamptz not null default now()
);
create index classes_teacher_id_idx on public.classes (teacher_id);
grant select on public.classes to authenticated;
grant all on public.classes to service_role;
alter table public.classes enable row level security;

create table public.class_members (
  student_id uuid primary key,
  class_id uuid not null references public.classes(id) on delete cascade,
  joined_at timestamptz not null default now()
);
create index class_members_class_id_idx on public.class_members (class_id);
grant select on public.class_members to authenticated;
grant all on public.class_members to service_role;
alter table public.class_members enable row level security;

create or replace function public.my_taught_class_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select id from public.classes where teacher_id = auth.uid()
$$;
create or replace function public.my_joined_class_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select class_id from public.class_members where student_id = auth.uid()
$$;
create or replace function public.my_student_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select m.student_id from public.class_members m
  join public.classes c on c.id = m.class_id where c.teacher_id = auth.uid()
$$;
revoke execute on function public.my_taught_class_ids() from public, anon;
revoke execute on function public.my_joined_class_ids() from public, anon;
revoke execute on function public.my_student_ids() from public, anon;
grant execute on function public.my_taught_class_ids() to authenticated, service_role;
grant execute on function public.my_joined_class_ids() to authenticated, service_role;
grant execute on function public.my_student_ids() to authenticated, service_role;

create policy "Teacher and members read class" on public.classes for select to authenticated
  using (teacher_id = (select auth.uid()) or id in (select public.my_joined_class_ids()));
create policy "Student and teacher read membership" on public.class_members for select to authenticated
  using (student_id = (select auth.uid()) or class_id in (select public.my_taught_class_ids()));

create policy "Read own profile or own students" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or id in (select public.my_student_ids()));
create policy "Update own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create or replace function public.create_class(_name text)
returns public.classes language plpgsql security definer set search_path = public as $$
declare result public.classes;
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'teacher') then
    raise exception 'only teachers can create a class';
  end if;
  if length(trim(_name)) < 1 or length(_name) > 80 then raise exception 'invalid class name'; end if;
  insert into public.classes (teacher_id, name, join_code)
  values (auth.uid(), trim(_name), upper(substr(md5(gen_random_uuid()::text), 1, 6)))
  returning * into result;
  return result;
end $$;
revoke execute on function public.create_class(text) from public, anon;
grant execute on function public.create_class(text) to authenticated;

create or replace function public.join_class(_code text)
returns text language plpgsql security definer set search_path = public as $$
declare c public.classes;
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'student') then
    raise exception 'only students can join a class';
  end if;
  select * into c from public.classes where join_code = upper(trim(_code));
  if c.id is null then raise exception 'class code not found'; end if;
  insert into public.class_members (student_id, class_id) values (auth.uid(), c.id)
  on conflict (student_id) do update set class_id = excluded.class_id, joined_at = now();
  return c.name;
end $$;
revoke execute on function public.join_class(text) from public, anon;
grant execute on function public.join_class(text) to authenticated;

-- attempts (written only by the server)
create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null,
  class_id uuid references public.classes(id) on delete set null,
  subject text not null default 'math',
  problem_text text not null,
  givens jsonb not null default '[]'::jsonb,
  language text not null default 'en',
  tries integer not null default 0,
  hints_used integer not null default 0,
  revealed boolean not null default false,
  solved boolean not null default false,
  practice_for text,
  created_at timestamptz not null default now()
);
create index attempts_student_idx on public.attempts (student_id, created_at desc);
create index attempts_class_idx on public.attempts (class_id);
grant select on public.attempts to authenticated;
grant all on public.attempts to service_role;
alter table public.attempts enable row level security;
create policy "Student or class teacher reads attempts" on public.attempts for select to authenticated
  using (student_id = (select auth.uid()) or class_id in (select public.my_taught_class_ids()));

create table public.turns (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.attempts(id) on delete cascade,
  student_id uuid not null,
  class_id uuid references public.classes(id) on delete set null,
  kind text not null,
  input text not null default '',
  lines jsonb not null default '[]'::jsonb,
  wrong_line integer,
  misconception text,
  reply text not null default '',
  created_at timestamptz not null default now()
);
create index turns_attempt_idx on public.turns (attempt_id, created_at);
create index turns_class_idx on public.turns (class_id, misconception);
create index turns_student_idx on public.turns (student_id);
grant select on public.turns to authenticated;
grant all on public.turns to service_role;
alter table public.turns enable row level security;
create policy "Student or class teacher reads turns" on public.turns for select to authenticated
  using (student_id = (select auth.uid()) or class_id in (select public.my_taught_class_ids()));

-- hidden answers: service role only
create table public.attempt_secrets (
  attempt_id uuid primary key references public.attempts(id) on delete cascade,
  equations jsonb not null default '[]'::jsonb,
  solutions jsonb not null default '[]'::jsonb,
  answer_text text not null default '',
  verified boolean not null default false
);
grant all on public.attempt_secrets to service_role;
alter table public.attempt_secrets enable row level security;

-- teacher summary (runs as the caller, so the rules above apply)
create or replace function public.class_misconceptions(_class_id uuid)
returns table (misconception text, mistakes bigint, students bigint)
language sql stable security invoker set search_path = public as $$
  select t.misconception, count(*) as mistakes, count(distinct t.student_id) as students
  from public.turns t
  where t.class_id = _class_id and t.misconception is not null
  group by t.misconception order by count(*) desc
$$;
revoke execute on function public.class_misconceptions(uuid) from public, anon;
grant execute on function public.class_misconceptions(uuid) to authenticated;

-- profile on sign-up
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(coalesce(new.email, ''), '@', 1), ''))
  on conflict (id) do nothing;
  return new;
exception when others then
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();