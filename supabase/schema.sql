-- ScholarLedger Supabase PostgreSQL Schema, Role-Based Access Control (Admin + Individual Student), and Realtime
-- Safe to run on a fresh project OR re-run to upgrade an existing project.

create extension if not exists pgcrypto;

-- 1. Profiles (Student & Admin accounts)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null check (char_length(email) between 3 and 200),
  display_name text not null check (char_length(display_name) between 1 and 100),
  role text not null default 'student' check (role in ('student', 'admin')),
  student_id text not null default '' check (char_length(student_id) <= 32),
  term_name text not null default 'Fall 2026' check (char_length(term_name) between 1 and 60),
  gpa_scale numeric not null default 4.0 check (gpa_scale >= 4 and gpa_scale <= 100),
  currency text not null default 'PHP' check (currency in ('PHP', 'USD', 'EUR', 'GBP', 'SGD', 'AUD', 'CAD', 'JPY')),
  push_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Upgrade existing profiles table if previously created without role / student_id / currency
alter table public.profiles add column if not exists role text not null default 'student' check (role in ('student', 'admin'));
alter table public.profiles add column if not exists student_id text not null default '' check (char_length(student_id) <= 32);
alter table public.profiles add column if not exists currency text not null default 'PHP' check (currency in ('PHP', 'USD', 'EUR', 'GBP', 'SGD', 'AUD', 'CAD', 'JPY'));

-- Ensure designated primary admin account receives admin role on profile creation
update public.profiles set role = 'admin' where lower(email) = 'phlmtodispatch@gmail.com';

-- 2. Courses
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null check (char_length(code) between 1 and 24),
  title text not null check (char_length(title) between 1 and 120),
  term text not null check (char_length(term) between 1 and 60),
  credits numeric not null check (credits >= 0 and credits <= 30),
  instructor text not null default '' check (char_length(instructor) <= 80),
  target_grade numeric not null default 90 check (target_grade >= 0 and target_grade <= 100),
  accent text not null default 'indigo' check (accent in ('indigo', 'teal', 'amber', 'rose', 'slate')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Assessments
create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  category text not null check (category in ('Exam', 'Assignment', 'Quiz', 'Project', 'Participation')),
  score numeric not null default 0 check (score >= 0 and score <= 10000),
  max_score numeric not null default 100 check (max_score > 0 and max_score <= 10000),
  weight numeric not null default 0 check (weight >= 0 and weight <= 100),
  due_date text not null check (due_date ~ '^\d{4}-\d{2}-\d{2}$'),
  status text not null check (status in ('pending', 'graded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Calendar Events
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_code text not null default '' check (char_length(course_code) <= 24),
  title text not null check (char_length(title) between 1 and 140),
  event_type text not null check (event_type in ('class', 'exam', 'assignment', 'campus')),
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  start_time text not null check (start_time ~ '^\d{2}:\d{2}$'),
  end_time text not null check (end_time ~ '^\d{2}:\d{2}$'),
  location text not null default '' check (char_length(location) <= 100),
  notes text not null default '' check (char_length(notes) <= 400),
  reminder_minutes integer not null default 30 check (reminder_minutes >= 0 and reminder_minutes <= 10080),
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Tuition Fees
create table if not exists public.tuition_fees (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 140),
  term text not null check (char_length(term) between 1 and 60),
  category text not null check (category in ('Tuition', 'Housing', 'Lab & Library', 'Enrollment', 'Other')),
  amount numeric not null check (amount >= 0 and amount <= 1000000),
  due_date text not null check (due_date ~ '^\d{4}-\d{2}-\d{2}$'),
  status text not null default 'unpaid' check (status in ('unpaid', 'paid')),
  paid_date text not null default '' check (char_length(paid_date) <= 10),
  payment_note text not null default '' check (char_length(payment_note) <= 200),
  reminder_days_before integer not null default 7 check (reminder_days_before >= 0 and reminder_days_before <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes
create index if not exists idx_courses_user_id on public.courses(user_id);
create index if not exists idx_assessments_user_id on public.assessments(user_id);
create index if not exists idx_assessments_course_id on public.assessments(course_id);
create index if not exists idx_calendar_events_user_id on public.calendar_events(user_id);
create index if not exists idx_tuition_fees_user_id on public.tuition_fees(user_id);

-- Security Helper: Non-recursive Admin Check
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

-- Trigger: Enforce safe role assignment & block student self-escalation
create or replace function public.enforce_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if lower(new.email) = 'phlmtodispatch@gmail.com' then
      new.role := 'admin';
    elsif not public.is_admin() then
      new.role := 'student';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.role is distinct from old.role and not public.is_admin() then
      raise exception 'Only administrators can change user roles.';
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_profile_role on public.profiles;
create trigger trg_enforce_profile_role
  before insert or update on public.profiles
  for each row execute function public.enforce_profile_role();

-- Row-Level Security
alter table public.profiles enable row level security;
alter table public.courses enable row level security;
alter table public.assessments enable row level security;
alter table public.calendar_events enable row level security;
alter table public.tuition_fees enable row level security;

-- Profiles Policies (Students see own profile; Admins see & manage all profiles)
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id or public.is_admin());

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id or public.is_admin());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id or public.is_admin())
  with check (auth.uid() = id or public.is_admin());

-- Courses Policies (Students own records; Admins can view & manage any student's courses)
drop policy if exists "courses_select_own" on public.courses;
create policy "courses_select_own" on public.courses
  for select using (auth.uid() = user_id or public.is_admin());

drop policy if exists "courses_insert_own" on public.courses;
create policy "courses_insert_own" on public.courses
  for insert with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "courses_update_own" on public.courses;
create policy "courses_update_own" on public.courses
  for update using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "courses_delete_own" on public.courses;
create policy "courses_delete_own" on public.courses
  for delete using (auth.uid() = user_id or public.is_admin());

-- Assessments Policies
drop policy if exists "assessments_select_own" on public.assessments;
create policy "assessments_select_own" on public.assessments
  for select using (auth.uid() = user_id or public.is_admin());

drop policy if exists "assessments_insert_own" on public.assessments;
create policy "assessments_insert_own" on public.assessments
  for insert with check (
    (auth.uid() = user_id and exists (select 1 from public.courses c where c.id = course_id and c.user_id = auth.uid()))
    or (public.is_admin() and exists (select 1 from public.courses c where c.id = course_id and c.user_id = user_id))
  );

drop policy if exists "assessments_update_own" on public.assessments;
create policy "assessments_update_own" on public.assessments
  for update using (auth.uid() = user_id or public.is_admin())
  with check (
    (auth.uid() = user_id and exists (select 1 from public.courses c where c.id = course_id and c.user_id = auth.uid()))
    or (public.is_admin() and exists (select 1 from public.courses c where c.id = course_id and c.user_id = user_id))
  );

drop policy if exists "assessments_delete_own" on public.assessments;
create policy "assessments_delete_own" on public.assessments
  for delete using (auth.uid() = user_id or public.is_admin());

-- Calendar Events Policies
drop policy if exists "events_select_own" on public.calendar_events;
create policy "events_select_own" on public.calendar_events
  for select using (auth.uid() = user_id or public.is_admin());

drop policy if exists "events_insert_own" on public.calendar_events;
create policy "events_insert_own" on public.calendar_events
  for insert with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "events_update_own" on public.calendar_events;
create policy "events_update_own" on public.calendar_events
  for update using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "events_delete_own" on public.calendar_events;
create policy "events_delete_own" on public.calendar_events
  for delete using (auth.uid() = user_id or public.is_admin());

-- Tuition Fees Policies
drop policy if exists "tuition_select_own" on public.tuition_fees;
create policy "tuition_select_own" on public.tuition_fees
  for select using (auth.uid() = user_id or public.is_admin());

drop policy if exists "tuition_insert_own" on public.tuition_fees;
create policy "tuition_insert_own" on public.tuition_fees
  for insert with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "tuition_update_own" on public.tuition_fees;
create policy "tuition_update_own" on public.tuition_fees
  for update using ((auth.uid() = user_id and status <> 'paid') or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "tuition_delete_own" on public.tuition_fees;
create policy "tuition_delete_own" on public.tuition_fees
  for delete using (auth.uid() = user_id or public.is_admin());

-- Enable Realtime replication across devices
do $$
begin
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'courses'
  ) then
    alter publication supabase_realtime add table public.courses;
  end if;
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'assessments'
  ) then
    alter publication supabase_realtime add table public.assessments;
  end if;
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'calendar_events'
  ) then
    alter publication supabase_realtime add table public.calendar_events;
  end if;
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tuition_fees'
  ) then
    alter publication supabase_realtime add table public.tuition_fees;
  end if;
end $$;

-- Grant API access to Supabase PostgREST roles (RLS enforces per-user & admin access)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.profiles, public.courses, public.assessments, public.calendar_events, public.tuition_fees to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- Immediately refresh Supabase PostgREST schema cache
notify pgrst, 'reload schema';

