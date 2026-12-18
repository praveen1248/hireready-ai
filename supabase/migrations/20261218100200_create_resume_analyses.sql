-- Sprint 3A: AI analyses of a resume, and a usage ledger that limits how many can be started.
--
-- Trust model
--   * Candidates can read their own analyses and delete finished ones. They can't create or change
--     them, so a score can't be forged through the API.
--   * Trusted server code using the service-role key creates and finishes analyses, after
--     verifying ownership through the candidate's session.
--
-- Duplicate prevention and retries
--   At most one analysis per resume can be running (a partial unique index). Each running row has a
--   lease of 5 minutes, well beyond the planned execution limit (maxDuration 60 s, OpenAI timeout
--   45 s). When a new analysis starts, running rows on the same resume whose lease has expired are
--   marked failed with 'lease_expired', so a crashed request never blocks a retry for long.
--   Finished rows are final, so a late result from an expired run is rejected.
--
-- Usage limit
--   Every analysis started is recorded in resume_analysis_usage, which candidates can't read or
--   delete. At most 10 can be started per user in any 24 hours. Deleting analyses or resumes does
--   not reset the limit.

create table public.resume_analyses (
  id uuid primary key default gen_random_uuid(),
  resume_id uuid not null,
  user_id uuid not null,
  status text not null default 'running'
    constraint resume_analyses_status_valid check (status in ('running', 'completed', 'failed')),
  -- Copied from the candidate profile when the analysis starts, so old reports stay accurate.
  target_role text not null
    constraint resume_analyses_target_role_length
    check (char_length(btrim(target_role)) > 0 and char_length(target_role) <= 100),
  career_stage text
    constraint resume_analyses_career_stage_length
    check (char_length(btrim(career_stage)) > 0 and char_length(career_stage) <= 100),
  model text not null
    constraint resume_analyses_model_length check (char_length(model) between 1 and 100),
  prompt_version text not null
    constraint resume_analyses_prompt_version_length check (char_length(prompt_version) between 1 and 50),
  overall_score smallint
    constraint resume_analyses_overall_score_range check (overall_score between 0 and 100),
  -- Validated against the result schema on the server before it is written.
  result jsonb
    constraint resume_analyses_result_shape
    check (jsonb_typeof(result) = 'object' and octet_length(result::text) <= 100000),
  error_code text
    constraint resume_analyses_error_code_valid
    check (error_code in (
      'rate_limited', 'timeout', 'invalid_output', 'refused', 'provider_error', 'lease_expired'
    )),
  input_tokens integer constraint resume_analyses_input_tokens_range check (input_tokens >= 0),
  output_tokens integer constraint resume_analyses_output_tokens_range check (output_tokens >= 0),
  started_at timestamptz not null default now(),
  lease_expires_at timestamptz not null default now() + interval '5 minutes',
  completed_at timestamptz,
  created_at timestamptz not null default now(),

  -- The analysis belongs to the same user as its resume, and goes when the resume goes.
  constraint resume_analyses_resume_owner_fkey
    foreign key (resume_id, user_id) references public.resumes (id, user_id) on delete cascade,
  constraint resume_analyses_state_consistent check (
    (status = 'running'
      and completed_at is null and result is null and overall_score is null and error_code is null)
    or (status = 'completed'
      and completed_at is not null and result is not null and overall_score is not null
      and error_code is null)
    or (status = 'failed'
      and completed_at is not null and error_code is not null
      and result is null and overall_score is null)
  )
);

create unique index resume_analyses_one_running_per_resume
  on public.resume_analyses (resume_id) where status = 'running';
create index resume_analyses_resume_id_created_at_idx
  on public.resume_analyses (resume_id, created_at desc);
create index resume_analyses_user_id_created_at_idx
  on public.resume_analyses (user_id, created_at desc);

-- Only the server writes here, from the trigger below. Candidates have no access at all.
create table public.resume_analysis_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- No foreign key: the record must outlive a deleted analysis.
  analysis_id uuid not null,
  created_at timestamptz not null default now()
);

create index resume_analysis_usage_user_id_created_at_idx
  on public.resume_analysis_usage (user_id, created_at desc);

alter table public.resume_analysis_usage enable row level security;
revoke all on table public.resume_analysis_usage from anon, authenticated, service_role;
grant select, insert on table public.resume_analysis_usage to service_role;

create function public.resume_analyses_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  resume_status text;
  recent integer;
begin
  -- Serialize starts per user so concurrent requests can't both pass the limit.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.resume_analyses:' || new.user_id::text, 0)
  );

  select status into resume_status
  from public.resumes
  where id = new.resume_id and user_id = new.user_id;
  if resume_status is distinct from 'ready' then
    raise exception 'resume_not_ready'
      using errcode = 'P0001', hint = 'Only a ready resume owned by this user can be analysed.';
  end if;

  select count(*) into recent
  from public.resume_analysis_usage
  where user_id = new.user_id and created_at > now() - interval '24 hours';
  if recent >= 10 then
    raise exception 'analysis_limit_reached'
      using errcode = 'P0001', hint = 'At most 10 analyses can be started in 24 hours.';
  end if;

  -- Free the resume for a retry if an earlier run crashed and its lease has expired.
  update public.resume_analyses
  set status = 'failed', error_code = 'lease_expired'
  where resume_id = new.resume_id and status = 'running' and lease_expires_at < now();

  -- The server owns these, whoever inserts.
  new.status := 'running';
  new.result := null;
  new.overall_score := null;
  new.error_code := null;
  new.completed_at := null;
  new.started_at := now();
  new.lease_expires_at := now() + interval '5 minutes';
  new.created_at := now();

  -- Rolled back with the insert if it fails, for example on the one-running-per-resume index.
  insert into public.resume_analysis_usage (user_id, analysis_id) values (new.user_id, new.id);
  return new;
end;
$$;

create trigger resume_analyses_before_insert
before insert on public.resume_analyses
for each row execute function public.resume_analyses_before_insert();

-- A running analysis can be finished once. Its context never changes.
create function public.resume_analyses_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'running' then
    raise exception 'resume_analysis_already_finished'
      using errcode = 'P0001', detail = format('status is %s', old.status);
  end if;
  if new.status not in ('completed', 'failed') then
    raise exception 'resume_analysis_invalid_status_transition'
      using errcode = 'P0001', detail = format('%s -> %s', old.status, new.status);
  end if;
  if new.id is distinct from old.id
    or new.resume_id is distinct from old.resume_id
    or new.user_id is distinct from old.user_id
    or new.target_role is distinct from old.target_role
    or new.career_stage is distinct from old.career_stage
    or new.model is distinct from old.model
    or new.prompt_version is distinct from old.prompt_version then
    raise exception 'resume_analysis_context_immutable' using errcode = 'P0001';
  end if;

  new.started_at := old.started_at;
  new.lease_expires_at := old.lease_expires_at;
  new.created_at := old.created_at;
  new.completed_at := now();
  return new;
end;
$$;

create trigger resume_analyses_before_update
before update on public.resume_analyses
for each row execute function public.resume_analyses_before_update();

alter table public.resume_analyses enable row level security;

-- Supabase may grant broad table access by default. Start from nothing.
revoke all on table public.resume_analyses from anon, authenticated, service_role;
grant select, delete on table public.resume_analyses to authenticated;
grant select, insert, update, delete on table public.resume_analyses to service_role;

create policy "Candidates can read their own resume analyses"
on public.resume_analyses for select
to authenticated
using ((select auth.uid()) = user_id);

-- A running analysis can't be deleted, so deleting it can't be used to start a duplicate.
create policy "Candidates can delete their own finished resume analyses"
on public.resume_analyses for delete
to authenticated
using ((select auth.uid()) = user_id and status <> 'running');
