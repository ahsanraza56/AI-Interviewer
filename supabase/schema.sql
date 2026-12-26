-- Enable pgcrypto if needed for gen_random_uuid()
create extension if not exists pgcrypto;

-- Interviews table
create table if not exists public.interviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  candidate_name text not null,
  target_role text not null,
  resume_url text,
  resume_text text,
  resume_score int,
  resume_feedback jsonb,
  interview_score int,
  final_report jsonb,
  transcript jsonb,
  is_public boolean not null default true,
  created_at timestamptz not null default now()
);

-- Index for dashboard lookups
create index if not exists interviews_user_id_created_at_idx
  on public.interviews (user_id, created_at desc);

-- Enable Row Level Security
alter table public.interviews enable row level security;

-- RLS Policies
drop policy if exists "Anyone can view public interviews" on public.interviews;
create policy "Anyone can view public interviews"
  on public.interviews
  for select
  using (is_public = true);

drop policy if exists "Users can view their own interviews" on public.interviews;
create policy "Users can view their own interviews"
  on public.interviews
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own interviews" on public.interviews;
create policy "Users can insert their own interviews"
  on public.interviews
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own interviews" on public.interviews;
create policy "Users can update their own interviews"
  on public.interviews
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Storage bucket for candidate resumes
insert into storage.buckets (id, name, public)
values ('resumes', 'resumes', false)
on conflict (id) do nothing;

-- Storage RLS policies for 'resumes' bucket (files stored under <user_id>/<filename>)
drop policy if exists "Users can upload their own resumes" on storage.objects;
create policy "Users can upload their own resumes"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'resumes'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can read their own resumes" on storage.objects;
create policy "Users can read their own resumes"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'resumes'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
