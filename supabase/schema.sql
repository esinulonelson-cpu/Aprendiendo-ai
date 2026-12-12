-- Aprendiendo ai — Hardened Supabase Schema, Constraints & Row-Level Security
-- Safe to re-run in Supabase Dashboard -> SQL Editor.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text not null default '',
  email text not null default '',
  auth_provider text not null default 'password',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  drop constraint if exists profiles_auth_provider_check,
  add constraint profiles_auth_provider_check
    check (auth_provider in ('password', 'google'));

alter table public.profiles
  drop constraint if exists profiles_length_check,
  add constraint profiles_length_check
    check (
      char_length(full_name) <= 100
      and char_length(phone) <= 30
      and char_length(email) <= 160
    );

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

revoke all on table public.profiles from public, anon;
grant select, insert, update, delete on table public.profiles to authenticated;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "Users can delete own profile" on public.profiles;
create policy "Users can delete own profile"
  on public.profiles
  for delete
  to authenticated
  using (auth.uid() = id);

create table if not exists public.courses (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  topic text not null,
  level text not null,
  depth text not null,
  exam_track text,
  progress_percent integer not null default 0,
  final_exam_passed boolean,
  course_data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.courses
  drop constraint if exists courses_level_check,
  add constraint courses_level_check
    check (level in ('Beginner', 'Intermediate', 'Advanced'));

alter table public.courses
  drop constraint if exists courses_depth_check,
  add constraint courses_depth_check
    check (depth in ('Crash Course', 'Comprehensive', 'Deep Mastery'));

alter table public.courses
  drop constraint if exists courses_exam_track_check,
  add constraint courses_exam_track_check
    check (exam_track is null or exam_track in ('JAMB', 'WAEC', 'NECO'));

alter table public.courses
  drop constraint if exists courses_progress_check,
  add constraint courses_progress_check
    check (progress_percent >= 0 and progress_percent <= 100);

alter table public.courses
  drop constraint if exists courses_text_length_check,
  add constraint courses_text_length_check
    check (
      char_length(id) <= 128
      and char_length(title) <= 240
      and char_length(topic) <= 240
    );

alter table public.courses
  drop constraint if exists courses_payload_size_check,
  add constraint courses_payload_size_check
    check (pg_column_size(course_data) <= 4194304);

create index if not exists courses_user_updated_idx
  on public.courses (user_id, updated_at desc);

alter table public.courses enable row level security;
alter table public.courses force row level security;

revoke all on table public.courses from public, anon;
grant select, insert, update, delete on table public.courses to authenticated;

drop policy if exists "Users can view own courses" on public.courses;
create policy "Users can view own courses"
  on public.courses
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own courses" on public.courses;
create policy "Users can insert own courses"
  on public.courses
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own courses" on public.courses;
create policy "Users can update own courses"
  on public.courses
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own courses" on public.courses;
create policy "Users can delete own courses"
  on public.courses
  for delete
  to authenticated
  using (auth.uid() = user_id);

create table if not exists public.quiz_scores (
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id text not null,
  lesson_id text not null,
  course_title text not null default '',
  lesson_title text not null default '',
  score integer not null,
  total integer not null,
  percentage integer not null,
  answers jsonb not null default '{}'::jsonb,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, course_id, lesson_id)
);

alter table public.quiz_scores
  drop constraint if exists quiz_scores_bounds_check,
  add constraint quiz_scores_bounds_check
    check (
      score >= 0
      and total > 0
      and score <= total
      and percentage >= 0
      and percentage <= 100
    );

alter table public.quiz_scores
  drop constraint if exists quiz_scores_text_length_check,
  add constraint quiz_scores_text_length_check
    check (
      char_length(course_id) <= 128
      and char_length(lesson_id) <= 128
      and char_length(course_title) <= 240
      and char_length(lesson_title) <= 240
    );

alter table public.quiz_scores
  drop constraint if exists quiz_scores_answers_size_check,
  add constraint quiz_scores_answers_size_check
    check (pg_column_size(answers) <= 65536);

create index if not exists quiz_scores_user_course_idx
  on public.quiz_scores (user_id, course_id, updated_at desc);

alter table public.quiz_scores enable row level security;
alter table public.quiz_scores force row level security;

revoke all on table public.quiz_scores from public, anon;
grant select, insert, update, delete on table public.quiz_scores to authenticated;

drop policy if exists "Users can view own quiz scores" on public.quiz_scores;
create policy "Users can view own quiz scores"
  on public.quiz_scores
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own quiz scores" on public.quiz_scores;
create policy "Users can insert own quiz scores"
  on public.quiz_scores
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own quiz scores" on public.quiz_scores;
create policy "Users can update own quiz scores"
  on public.quiz_scores
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own quiz scores" on public.quiz_scores;
create policy "Users can delete own quiz scores"
  on public.quiz_scores
  for delete
  to authenticated
  using (auth.uid() = user_id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, phone, email, auth_provider)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(coalesce(new.email, ''), '@', 1)), 100),
    left(coalesce(new.raw_user_meta_data ->> 'phone', ''), 30),
    left(coalesce(new.email, ''), 160),
    case
      when coalesce(new.raw_app_meta_data ->> 'provider', '') = 'google' then 'google'
      else 'password'
    end
  )
  on conflict (id) do update
    set full_name = excluded.full_name,
        phone = case when excluded.phone <> '' then excluded.phone else public.profiles.phone end,
        email = excluded.email,
        updated_at = now();
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
