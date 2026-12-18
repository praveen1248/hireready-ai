-- One career profile per user. The primary key is the auth user's id, so a user
-- can never own more than one row and ownership never depends on a separate column.
create table public.candidate_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null
    constraint candidate_profiles_full_name_length
    check (char_length(btrim(full_name)) > 0 and char_length(full_name) <= 100),
  target_role text not null
    constraint candidate_profiles_target_role_length
    check (char_length(btrim(target_role)) > 0 and char_length(target_role) <= 100),
  -- Keep in step with CAREER_STAGES in types/index.ts.
  career_stage text not null
    constraint candidate_profiles_career_stage_valid
    check (career_stage in (
      'Student', 'Entry level', '1–3 years', '3–5 years',
      '5–10 years', '10+ years', 'Career changer'
    )),
  country text
    constraint candidate_profiles_country_length
    check (char_length(btrim(country)) > 0 and char_length(country) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The database owns both timestamps; values sent by a client are ignored.
create function public.set_candidate_profile_timestamps()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger set_candidate_profile_timestamps
before insert or update on public.candidate_profiles
for each row execute function public.set_candidate_profile_timestamps();

alter table public.candidate_profiles enable row level security;

-- Supabase may grant broad table access by default. Start from nothing.
revoke all on table public.candidate_profiles from anon, authenticated;
grant select, insert, update on table public.candidate_profiles to authenticated;

create policy "Candidates can read their own profile"
on public.candidate_profiles for select
to authenticated
using ((select auth.uid()) = id);

create policy "Candidates can create their own profile"
on public.candidate_profiles for insert
to authenticated
with check ((select auth.uid()) = id);

create policy "Candidates can update their own profile"
on public.candidate_profiles for update
to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);
