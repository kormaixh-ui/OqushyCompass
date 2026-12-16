-- Run once in Supabase: SQL Editor > New query > paste > Run.
-- One row per person holds their whole planner (tasks, focus sessions, settings) as JSON.

create table if not exists public.planner_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Row Level Security: nobody can read or change another person's row.
alter table public.planner_data enable row level security;

drop policy if exists "Read own planner" on public.planner_data;
drop policy if exists "Add own planner" on public.planner_data;
drop policy if exists "Change own planner" on public.planner_data;
drop policy if exists "Remove own planner" on public.planner_data;

create policy "Read own planner" on public.planner_data
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Add own planner" on public.planner_data
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Change own planner" on public.planner_data
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Remove own planner" on public.planner_data
  for delete to authenticated using ((select auth.uid()) = user_id);

-- "Delete account" in Settings: removes the signed-in user; their planner row goes with it (on delete cascade).
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
