-- Sprint 3A security tests: resumes, resume storage and resume analyses.
--
-- Run ONLY against a local or disposable database that has the migrations applied, for example a
-- local Supabase started with `npx supabase start`:
--   psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/sprint3a_security.sql
-- Everything runs in one transaction that is rolled back, so no test data is left behind.
-- The first failed assertion stops the run with a message that starts with "FAIL".

begin;

-- ---------------------------------------------------------------------------------------------
-- Helpers. They run with the privileges of whoever calls them.
-- ---------------------------------------------------------------------------------------------
create schema tests;
grant usage on schema tests to anon, authenticated, service_role;

create table tests.ids (key text primary key, id uuid not null);
create table tests.passed (n serial primary key, label text not null);
grant all on tests.ids, tests.passed to anon, authenticated, service_role;
grant usage on all sequences in schema tests to anon, authenticated, service_role;

create function tests.login_as(user_id uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', user_id, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create function tests.login_as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end $$;

create function tests.login_as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end $$;

create function tests.id(k text) returns uuid language sql stable as $$
  select id from tests.ids where key = k
$$;

create function tests.ok(label text, stmt text) returns void language plpgsql as $$
begin
  execute stmt;
  insert into tests.passed (label) values (label);
exception when others then
  raise exception 'FAIL [%]: expected success, got % %', label, sqlstate, sqlerrm;
end $$;

create function tests.fails(label text, stmt text, expected_state text, expected_message text default null)
returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlstate <> expected_state then
      raise exception 'FAIL [%]: expected %, got % %', label, expected_state, sqlstate, sqlerrm;
    end if;
    if expected_message is not null and sqlerrm not like '%' || expected_message || '%' then
      raise exception 'FAIL [%]: expected message "%", got "%"', label, expected_message, sqlerrm;
    end if;
    insert into tests.passed (label) values (label);
    return;
  end;
  raise exception 'FAIL [%]: statement succeeded but should have failed', label;
end $$;

create function tests.rows(label text, stmt text, expected integer) returns void language plpgsql as $$
declare
  n integer;
begin
  execute stmt;
  get diagnostics n = row_count;
  if n <> expected then
    raise exception 'FAIL [%]: expected % row(s), got %', label, expected, n;
  end if;
  insert into tests.passed (label) values (label);
end $$;

create function tests.check(label text, condition boolean) returns void language plpgsql as $$
begin
  if condition is not true then
    raise exception 'FAIL [%]: condition is not true', label;
  end if;
  insert into tests.passed (label) values (label);
end $$;

-- Two candidates. A owns everything below unless stated otherwise.
-- C is used only for server-side edge cases, so A's and B's counts stay simple.
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'candidate-a@example.test'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'candidate-b@example.test'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'candidate-c@example.test');
insert into tests.ids values
  ('A', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('B', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  ('C', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');

-- ---------------------------------------------------------------------------------------------
-- Storage bucket
-- ---------------------------------------------------------------------------------------------
select tests.check('bucket is private with size and type limits', exists (
  select 1 from storage.buckets
  where id = 'resumes' and public = false and file_size_limit = 5242880
    and allowed_mime_types = array[
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
));

-- ---------------------------------------------------------------------------------------------
-- Privilege matrix. Checked directly, so a stray grant is caught even where a trigger or policy
-- would happen to block the statement anyway.
-- ---------------------------------------------------------------------------------------------
select tests.check('anon has no access to resumes, analyses or usage', not (
  has_table_privilege('anon', 'public.resumes', 'select, insert, update, delete, truncate')
  or has_table_privilege('anon', 'public.resume_analyses', 'select, insert, update, delete, truncate')
  or has_table_privilege('anon', 'public.resume_analysis_usage', 'select, insert, update, delete, truncate')
));
select tests.check('candidates can only read and delete resumes (insert is column-limited)', (
  has_table_privilege('authenticated', 'public.resumes', 'select')
  and has_table_privilege('authenticated', 'public.resumes', 'delete')
  and not has_table_privilege('authenticated', 'public.resumes', 'insert, update, truncate')
));
select tests.check('candidates can insert only the four upload columns', (
  select array_agg(column_name::text order by column_name::text)
    = array['file_ext', 'original_filename', 'size_bytes', 'user_id']
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = 'resumes'
    and has_column_privilege('authenticated', 'public.resumes', c.column_name, 'insert')
));
select tests.check('candidates can update no resume column', not exists (
  select 1 from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = 'resumes'
    and has_column_privilege('authenticated', 'public.resumes', c.column_name, 'update')
));
select tests.check('candidates can only read and delete analyses', (
  has_table_privilege('authenticated', 'public.resume_analyses', 'select')
  and has_table_privilege('authenticated', 'public.resume_analyses', 'delete')
  and not has_table_privilege('authenticated', 'public.resume_analyses', 'insert, update, truncate')
  and not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'resume_analyses'
      and (has_column_privilege('authenticated', 'public.resume_analyses', c.column_name, 'insert')
        or has_column_privilege('authenticated', 'public.resume_analyses', c.column_name, 'update'))
  )
));
select tests.check('candidates have no access to the usage ledger', not has_table_privilege(
  'authenticated', 'public.resume_analysis_usage', 'select, insert, update, delete, truncate'
));
select tests.check('RLS is enabled on all three tables', (
  select bool_and(relrowsecurity) and count(*) = 3 from pg_class
  where oid in ('public.resumes'::regclass, 'public.resume_analyses'::regclass,
    'public.resume_analysis_usage'::regclass)
));
select tests.check('no UPDATE or DELETE policy exists for resume files', not exists (
  select 1 from pg_policies
  where schemaname = 'storage' and tablename = 'objects' and cmd in ('UPDATE', 'DELETE', 'ALL')
    and (qual like '%resumes%' or with_check like '%resumes%')
));
select tests.check('resume file policies are exactly one SELECT and one INSERT, for authenticated only', (
  select count(*) = 2
    and bool_and(roles = array['authenticated']::name[])
    and array_agg(cmd::text order by cmd::text) = array['INSERT', 'SELECT']
  from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
    and (qual like '%resumes%' or with_check like '%resumes%')
));
select tests.check('all resume table policies apply to authenticated only', (
  select count(*) = 5 and bool_and(roles = array['authenticated']::name[])
  from pg_policies
  where schemaname = 'public' and tablename in ('resumes', 'resume_analyses', 'resume_analysis_usage')
));
select tests.check('service role can only read and add to the usage ledger', (
  has_table_privilege('service_role', 'public.resume_analysis_usage', 'select')
  and has_table_privilege('service_role', 'public.resume_analysis_usage', 'insert')
  and not has_table_privilege('service_role', 'public.resume_analysis_usage', 'update, delete, truncate')
));
select tests.check('analyses reference (resume_id, user_id) with cascade', exists (
  select 1 from pg_constraint
  where conname = 'resume_analyses_resume_owner_fkey'
    and conrelid = 'public.resume_analyses'::regclass
    and confrelid = 'public.resumes'::regclass
    and confdeltype = 'c'
    and array_length(conkey, 1) = 2
));
select tests.check('the one-running-analysis index is unique and partial', exists (
  select 1 from pg_indexes
  where schemaname = 'public' and indexname = 'resume_analyses_one_running_per_resume'
    and indexdef like 'CREATE UNIQUE INDEX%' and indexdef like '%WHERE (status = ''running''::text)%'
));
select tests.check('guard triggers are installed', (
  select count(*) = 4 from pg_trigger
  where not tgisinternal and tgenabled = 'O' and tgname in (
    'resumes_before_insert', 'resumes_before_update',
    'resume_analyses_before_insert', 'resume_analyses_before_update')
));

-- ---------------------------------------------------------------------------------------------
-- resumes: inserts
-- ---------------------------------------------------------------------------------------------
select tests.login_as(tests.id('A'));

select tests.ok('A creates a pending resume', $q$
  with ins as (
    insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
    values (tests.id('A'), 'Jane Doe CV.pdf', 'pdf', 120000)
    returning id
  ) insert into tests.ids select 'A1', id from ins
$q$);

select tests.check('new resume starts pending with a generated path', exists (
  select 1 from public.resumes
  where id = tests.id('A1') and status = 'pending_upload' and extracted_text is null
    and storage_path = tests.id('A')::text || '/' || tests.id('A1')::text || '/original.pdf'
));

select tests.fails('A cannot create a resume for B', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
  values (tests.id('B'), 'x.pdf', 'pdf', 10)
$q$, '42501');

select tests.fails('A cannot set status on insert', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes, status)
  values (tests.id('A'), 'x.pdf', 'pdf', 10, 'ready')
$q$, '42501');

select tests.fails('A cannot set extracted_text on insert', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes, extracted_text)
  values (tests.id('A'), 'x.pdf', 'pdf', 10, 'forged')
$q$, '42501');

select tests.fails('A cannot choose the row id', $q$
  insert into public.resumes (id, user_id, original_filename, file_ext, size_bytes)
  values (gen_random_uuid(), tests.id('A'), 'x.pdf', 'pdf', 10)
$q$, '42501');

select tests.fails('A cannot choose the storage path', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes, storage_path)
  values (tests.id('A'), 'x.pdf', 'pdf', 10, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/x/original.pdf')
$q$, '428C9'); -- generated column: refused before privileges are even checked

select tests.fails('file larger than 5 MB is rejected', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
  values (tests.id('A'), 'x.pdf', 'pdf', 5242881)
$q$, '23514');

select tests.fails('empty file is rejected', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
  values (tests.id('A'), 'x.pdf', 'pdf', 0)
$q$, '23514');

select tests.fails('unsupported extension is rejected', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
  values (tests.id('A'), 'x.exe', 'exe', 10)
$q$, '23514');

select tests.fails('filename with a path separator is rejected', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
  values (tests.id('A'), '../../etc/passwd', 'pdf', 10)
$q$, '23514');

select tests.fails('filename with a backslash is rejected', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
  values (tests.id('A'), 'a\b.pdf', 'pdf', 10)
$q$, '23514');

select tests.fails('filename with a control character is rejected', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
  values (tests.id('A'), E'cv\n.pdf', 'pdf', 10)
$q$, '23514');

select tests.fails('blank filename is rejected', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
  values (tests.id('A'), '   ', 'pdf', 10)
$q$, '23514');

select tests.fails('filename over 255 characters is rejected', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
  values (tests.id('A'), repeat('a', 252) || '.pdf', 'pdf', 10)
$q$, '23514');

-- B gets one resume of their own.
select tests.login_as(tests.id('B'));
select tests.ok('B creates a pending resume', $q$
  with ins as (
    insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
    values (tests.id('B'), 'b.docx', 'docx', 2000)
    returning id
  ) insert into tests.ids select 'B1', id from ins
$q$);

-- ---------------------------------------------------------------------------------------------
-- resumes: reads, updates, deletes across users
-- ---------------------------------------------------------------------------------------------
select tests.rows('B sees only their own resume', 'select * from public.resumes', 1);
select tests.rows('B cannot read A''s resume by id',
  $q$select * from public.resumes where id = tests.id('A1')$q$, 0);
select tests.fails('B cannot update A''s resume', $q$
  update public.resumes set original_filename = 'pwned.pdf' where id = tests.id('A1')
$q$, '42501');
select tests.rows('B cannot delete A''s resume',
  $q$delete from public.resumes where id = tests.id('A1')$q$, 0);

select tests.login_as(tests.id('A'));
select tests.rows('A sees only their own resume', 'select * from public.resumes', 1);
select tests.fails('A cannot update their own status', $q$
  update public.resumes set status = 'ready', extracted_text = 'forged' where id = tests.id('A1')
$q$, '42501');
select tests.fails('A cannot update their own filename', $q$
  update public.resumes set original_filename = 'y.pdf' where id = tests.id('A1')
$q$, '42501');

select tests.login_as_anon();
select tests.fails('anon cannot read resumes', 'select * from public.resumes', '42501');
select tests.fails('anon cannot create resumes', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'x.pdf', 'pdf', 10)
$q$, '42501');
select tests.fails('anon cannot delete resumes', 'delete from public.resumes', '42501');

-- ---------------------------------------------------------------------------------------------
-- Storage objects (what Storage does on the candidate's behalf when issuing an upload URL,
-- listing, downloading or deleting)
-- ---------------------------------------------------------------------------------------------
select tests.login_as(tests.id('A'));

-- With RETURNING, as Storage's permission probe may use it, so the SELECT policy must pass too.
select tests.rows('A can upload to the path of their own pending resume', $q$
  insert into storage.objects (bucket_id, name)
  values ('resumes', (select storage_path from public.resumes where id = tests.id('A1')))
  returning *
$q$, 1);

select tests.fails('A cannot upload a second file to the same path', $q$
  insert into storage.objects (bucket_id, name)
  values ('resumes', (select storage_path from public.resumes where id = tests.id('A1')))
$q$, '23505');

select tests.fails('A cannot upload into B''s folder', $q$
  insert into storage.objects (bucket_id, name)
  values ('resumes', tests.id('B')::text || '/' || tests.id('B1')::text || '/original.docx')
$q$, '42501');

select tests.fails('A cannot upload to an arbitrary path in their own folder', $q$
  insert into storage.objects (bucket_id, name)
  values ('resumes', tests.id('A')::text || '/anything/evil.pdf')
$q$, '42501');

select tests.fails('A cannot upload with a different extension than the row', $q$
  insert into storage.objects (bucket_id, name)
  values ('resumes', tests.id('A')::text || '/' || tests.id('A1')::text || '/original.docx')
$q$, '42501');

select tests.fails('A cannot upload into the root of the bucket', $q$
  insert into storage.objects (bucket_id, name) values ('resumes', 'loose.pdf')
$q$, '42501');

select tests.rows('A can see their own file',
  $q$select * from storage.objects where bucket_id = 'resumes'$q$, 1);
select tests.rows('A cannot overwrite their own file (no update policy)', $q$
  update storage.objects set name = tests.id('A')::text || '/moved.pdf' where bucket_id = 'resumes'
$q$, 0);
select tests.rows('A cannot delete their own file (so it cannot be swapped after validation)', $q$
  delete from storage.objects where bucket_id = 'resumes'
$q$, 0);

-- Simulate B's upload arriving through a signed URL (that upload bypasses RLS).
select tests.login_as_service();
insert into storage.objects (bucket_id, name)
values ('resumes', tests.id('B')::text || '/' || tests.id('B1')::text || '/original.docx');

select tests.login_as(tests.id('B'));
select tests.rows('B sees only their own file',
  $q$select * from storage.objects where bucket_id = 'resumes'$q$, 1);
select tests.rows('B cannot read A''s file', $q$
  select * from storage.objects where bucket_id = 'resumes' and name like tests.id('A')::text || '/%'
$q$, 0);
select tests.rows('B cannot delete A''s file', $q$
  delete from storage.objects where bucket_id = 'resumes' and name like tests.id('A')::text || '/%'
$q$, 0);
select tests.rows('B cannot rename A''s file', $q$
  update storage.objects set name = tests.id('B')::text || '/stolen.pdf'
  where bucket_id = 'resumes' and name like tests.id('A')::text || '/%'
$q$, 0);

select tests.login_as_anon();
select tests.rows('anon cannot see any resume file',
  $q$select * from storage.objects where bucket_id = 'resumes'$q$, 0);
select tests.fails('anon cannot upload a resume file', $q$
  insert into storage.objects (bucket_id, name)
  values ('resumes', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/x/original.pdf')
$q$, '42501');

-- ---------------------------------------------------------------------------------------------
-- resumes: trusted server transitions
-- ---------------------------------------------------------------------------------------------
select tests.login_as_service();

select tests.fails('service role cannot skip processing', $q$
  update public.resumes set status = 'ready', extracted_text = 'x' where id = tests.id('A1')
$q$, 'P0001', 'resume_invalid_status_transition');
select tests.ok('service role marks the resume processing', $q$
  update public.resumes set status = 'processing' where id = tests.id('A1')
$q$);
select tests.fails('a fresh processing row cannot be taken over', $q$
  update public.resumes set status = 'processing' where id = tests.id('A1')
$q$, 'P0001', 'resume_invalid_status_transition');
select tests.fails('ready requires extracted text', $q$
  update public.resumes set status = 'ready' where id = tests.id('A1')
$q$, '23514');
select tests.fails('failed requires a failure code', $q$
  update public.resumes set status = 'failed' where id = tests.id('A1')
$q$, '23514');
select tests.fails('extracted text over 60,000 characters is rejected', $q$
  update public.resumes set status = 'ready', extracted_text = repeat('a', 60001)
  where id = tests.id('A1')
$q$, '23514');
select tests.fails('service role cannot move a resume to another user', $q$
  update public.resumes set user_id = tests.id('B') where id = tests.id('A1')
$q$, 'P0001', 'resume_identity_immutable');
select tests.fails('service role cannot change the declared size', $q$
  update public.resumes set size_bytes = 1 where id = tests.id('A1')
$q$, 'P0001', 'resume_identity_immutable');
select tests.ok('service role marks the resume ready', $q$
  update public.resumes
  set status = 'ready', extracted_text = 'Experienced engineer', page_count = 1, word_count = 2
  where id = tests.id('A1')
$q$);
select tests.fails('a ready resume cannot go back to processing', $q$
  update public.resumes set status = 'processing', extracted_text = null, page_count = null,
    word_count = null
  where id = tests.id('A1')
$q$, 'P0001', 'resume_invalid_status_transition');

select tests.ok('service role fails B''s pending resume when the upload is missing', $q$
  update public.resumes set status = 'failed', failure_code = 'upload_missing'
  where id = tests.id('B1')
$q$);

-- Server-side edge cases on C's resume.
select tests.ok('service role insert is forced to start pending and empty', $q$
  with ins as (
    insert into public.resumes (user_id, original_filename, file_ext, size_bytes, status, extracted_text)
    values (tests.id('C'), 'c.pdf', 'pdf', 10, 'ready', 'forged')
    returning id
  ) insert into tests.ids select 'C1', id from ins
$q$);
select tests.check('the forced row is pending with no text', exists (
  select 1 from public.resumes
  where id = tests.id('C1') and status = 'pending_upload' and extracted_text is null
));
select tests.ok('service role fails C''s resume and tries to rewrite created_at', $q$
  update public.resumes set status = 'failed', failure_code = 'invalid_file',
    created_at = '2000-01-01'
  where id = tests.id('C1')
$q$);
select tests.check('created_at is owned by the database', (
  select created_at > '2000-01-02' from public.resumes where id = tests.id('C1')
));
select tests.fails('a failed resume is final', $q$
  update public.resumes set status = 'processing', failure_code = null where id = tests.id('C1')
$q$, 'P0001', 'resume_invalid_status_transition');
select tests.rows('a claim that filters on the expected status matches nothing instead of erroring', $q$
  update public.resumes set status = 'processing'
  where id = tests.id('C1') and status = 'pending_upload'
$q$, 0);

-- A crashed finalization can be taken over after 5 minutes. Backdate a processing row to check.
select tests.login_as(tests.id('A'));
select tests.ok('A creates a second resume', $q$
  with ins as (
    insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
    values (tests.id('A'), 'second.docx', 'docx', 5000)
    returning id
  ) insert into tests.ids select 'A2', id from ins
$q$);
select tests.login_as_service();
update public.resumes set status = 'processing' where id = tests.id('A2');
reset role;
set local session_replication_role = replica;
update public.resumes set updated_at = now() - interval '6 minutes' where id = tests.id('A2');
set local session_replication_role = origin;
select tests.login_as_service();
select tests.ok('a stale processing row can be taken over', $q$
  update public.resumes set status = 'processing' where id = tests.id('A2')
$q$);

select tests.login_as(tests.id('A'));
select tests.fails('storage upload is refused once the resume is no longer pending', $q$
  insert into storage.objects (bucket_id, name)
  values ('resumes', tests.id('A')::text || '/' || tests.id('A2')::text || '/original.docx')
$q$, '42501');

-- ---------------------------------------------------------------------------------------------
-- resume limit: at most 10 per candidate
-- ---------------------------------------------------------------------------------------------
select tests.ok('A fills up to 10 resumes', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
  select tests.id('A'), 'cv' || g || '.pdf', 'pdf', 100 from generate_series(3, 10) g
$q$);
select tests.fails('an 11th resume is refused', $q$
  insert into public.resumes (user_id, original_filename, file_ext, size_bytes)
  values (tests.id('A'), 'eleven.pdf', 'pdf', 100)
$q$, 'P0001', 'resume_limit_reached');

-- ---------------------------------------------------------------------------------------------
-- resume_analyses
-- ---------------------------------------------------------------------------------------------
select tests.fails('A cannot create an analysis', $q$
  insert into public.resume_analyses (resume_id, user_id, target_role, model, prompt_version)
  values (tests.id('A1'), tests.id('A'), 'Engineer', 'm', 'v1')
$q$, '42501');

select tests.login_as_service();
select tests.fails('an analysis cannot pair A''s resume with B', $q$
  insert into public.resume_analyses (resume_id, user_id, target_role, model, prompt_version)
  values (tests.id('A1'), tests.id('B'), 'Engineer', 'm', 'v1')
$q$, 'P0001', 'resume_not_ready');
select tests.fails('an analysis needs a ready resume', $q$
  insert into public.resume_analyses (resume_id, user_id, target_role, model, prompt_version)
  values (tests.id('A2'), tests.id('A'), 'Engineer', 'm', 'v1')
$q$, 'P0001', 'resume_not_ready');

select tests.ok('service role starts an analysis', $q$
  with ins as (
    insert into public.resume_analyses (resume_id, user_id, target_role, career_stage, model, prompt_version,
      status, overall_score, result)
    values (tests.id('A1'), tests.id('A'), 'Engineer', '3–5 years', 'm', 'v1',
      'completed', 100, '{"forged": true}')
    returning id
  ) insert into tests.ids select 'AN1', id from ins
$q$);
select tests.check('a new analysis always starts running with a 5 minute lease', exists (
  select 1 from public.resume_analyses
  where id = tests.id('AN1') and status = 'running' and result is null and overall_score is null
    and lease_expires_at = started_at + interval '5 minutes'
));
select tests.check('starting an analysis is recorded in the usage ledger', (
  select count(*) = 1 from public.resume_analysis_usage where analysis_id = tests.id('AN1')
));
select tests.fails('a second running analysis on the same resume is refused', $q$
  insert into public.resume_analyses (resume_id, user_id, target_role, model, prompt_version)
  values (tests.id('A1'), tests.id('A'), 'Engineer', 'm', 'v1')
$q$, '23505');
select tests.check('the refused duplicate is not counted as usage', (
  select count(*) = 1 from public.resume_analysis_usage where user_id = tests.id('A')
));

select tests.login_as(tests.id('A'));
select tests.rows('A sees their own analysis', 'select * from public.resume_analyses', 1);
select tests.fails('A cannot write their own score', $q$
  update public.resume_analyses set status = 'completed', overall_score = 100, result = '{}'
  where id = tests.id('AN1')
$q$, '42501');
select tests.rows('A cannot delete a running analysis',
  $q$delete from public.resume_analyses where id = tests.id('AN1')$q$, 0);
select tests.fails('A cannot read the usage ledger',
  'select * from public.resume_analysis_usage', '42501');
select tests.fails('A cannot delete from the usage ledger',
  'delete from public.resume_analysis_usage', '42501');

select tests.login_as(tests.id('B'));
select tests.rows('B cannot see A''s analysis', 'select * from public.resume_analyses', 0);
select tests.fails('B cannot update A''s analysis', $q$
  update public.resume_analyses set overall_score = 0 where id = tests.id('AN1')
$q$, '42501');
select tests.rows('B cannot delete A''s analysis',
  $q$delete from public.resume_analyses where id = tests.id('AN1')$q$, 0);

select tests.login_as_anon();
select tests.fails('anon cannot read analyses', 'select * from public.resume_analyses', '42501');

-- Lease expiry: the stale run is closed when a retry starts, and its late result is rejected.
reset role;
set local session_replication_role = replica;
update public.resume_analyses
set lease_expires_at = now() - interval '1 second' where id = tests.id('AN1');
set local session_replication_role = origin;

select tests.login_as_service();
select tests.ok('a retry starts after the lease expired', $q$
  with ins as (
    insert into public.resume_analyses (resume_id, user_id, target_role, model, prompt_version)
    values (tests.id('A1'), tests.id('A'), 'Engineer', 'm', 'v1')
    returning id
  ) insert into tests.ids select 'AN2', id from ins
$q$);
select tests.check('the expired run was marked failed', exists (
  select 1 from public.resume_analyses
  where id = tests.id('AN1') and status = 'failed' and error_code = 'lease_expired'
    and completed_at is not null
));
select tests.fails('a late result for the expired run is rejected', $q$
  update public.resume_analyses
  set status = 'completed', overall_score = 80, result = '{"summary": "late"}'
  where id = tests.id('AN1')
$q$, 'P0001', 'resume_analysis_already_finished');
select tests.rows('a completion that filters on status = running discards a late result quietly', $q$
  update public.resume_analyses
  set status = 'completed', overall_score = 80, result = '{"summary": "late"}'
  where id = tests.id('AN1') and status = 'running'
$q$, 0);

select tests.fails('completed requires a result and score', $q$
  update public.resume_analyses set status = 'completed' where id = tests.id('AN2')
$q$, '23514');
select tests.fails('score above 100 is rejected', $q$
  update public.resume_analyses set status = 'completed', overall_score = 101, result = '{}'
  where id = tests.id('AN2')
$q$, '23514');
select tests.fails('result must be a JSON object', $q$
  update public.resume_analyses set status = 'completed', overall_score = 50, result = '[1, 2]'
  where id = tests.id('AN2')
$q$, '23514');
select tests.fails('analysis context cannot change', $q$
  update public.resume_analyses
  set status = 'completed', overall_score = 50, result = '{}', target_role = 'CEO'
  where id = tests.id('AN2')
$q$, 'P0001', 'resume_analysis_context_immutable');
select tests.ok('service role completes the analysis', $q$
  update public.resume_analyses
  set status = 'completed', overall_score = 72, result = '{"summary": "Solid"}',
    input_tokens = 1200, output_tokens = 800
  where id = tests.id('AN2')
$q$);
select tests.fails('a completed analysis cannot be changed again', $q$
  update public.resume_analyses set status = 'failed', error_code = 'timeout', overall_score = null,
    result = null
  where id = tests.id('AN2')
$q$, 'P0001', 'resume_analysis_already_finished');

select tests.fails('service role cannot delete from the usage ledger',
  'delete from public.resume_analysis_usage', '42501');
select tests.fails('service role cannot rewrite the usage ledger', $q$
  update public.resume_analysis_usage set created_at = now() - interval '2 days'
$q$, '42501');

select tests.login_as(tests.id('B'));
select tests.rows('B cannot delete A''s finished analysis',
  $q$delete from public.resume_analyses where id = tests.id('AN2')$q$, 0);

-- Usage limit: 10 starts per 24 hours, and deleting analyses does not reset it.
select tests.login_as(tests.id('A'));
select tests.rows('A can delete a finished analysis',
  $q$delete from public.resume_analyses where id = tests.id('AN1')$q$, 1);

select tests.login_as_service();
do $$
begin
  for i in 3..10 loop
    insert into public.resume_analyses (resume_id, user_id, target_role, model, prompt_version)
    values (tests.id('A1'), tests.id('A'), 'Engineer', 'm', 'v1');
    update public.resume_analyses set status = 'failed', error_code = 'provider_error'
    where resume_id = tests.id('A1') and status = 'running';
  end loop;
end $$;
select tests.check('ten starts are recorded even after a delete', (
  select count(*) = 10 from public.resume_analysis_usage where user_id = tests.id('A')
));
select tests.fails('an 11th analysis within 24 hours is refused', $q$
  insert into public.resume_analyses (resume_id, user_id, target_role, model, prompt_version)
  values (tests.id('A1'), tests.id('A'), 'Engineer', 'm', 'v1')
$q$, 'P0001', 'analysis_limit_reached');

-- ---------------------------------------------------------------------------------------------
-- Cascades
-- ---------------------------------------------------------------------------------------------
select tests.login_as(tests.id('A'));
select tests.rows('A can read the file of their analysed resume before deleting it', $q$
  select * from storage.objects
  where bucket_id = 'resumes' and name = tests.id('A')::text || '/' || tests.id('A1')::text || '/original.pdf'
$q$, 1);
select tests.rows('A deletes their analysed resume',
  $q$delete from public.resumes where id = tests.id('A1')$q$, 1);
select tests.rows('the orphaned file is unreadable once its row is gone', $q$
  select * from storage.objects
  where bucket_id = 'resumes' and name = tests.id('A')::text || '/' || tests.id('A1')::text || '/original.pdf'
$q$, 0);
select tests.fails('a new upload to the orphaned path is refused (no pending row)', $q$
  insert into storage.objects (bucket_id, name)
  values ('resumes', tests.id('A')::text || '/' || tests.id('A1')::text || '/original.pdf')
$q$, '42501');
reset role;
select tests.check('the orphaned object still exists until the cleanup job removes it', exists (
  select 1 from storage.objects
  where bucket_id = 'resumes' and name = tests.id('A')::text || '/' || tests.id('A1')::text || '/original.pdf'
));
select tests.check('deleting a resume removes its analyses', not exists (
  select 1 from public.resume_analyses where resume_id = tests.id('A1')
));
select tests.check('the usage ledger survives resume deletion', (
  select count(*) = 10 from public.resume_analysis_usage where user_id = tests.id('A')
));
delete from auth.users where id = tests.id('B');
select tests.check('deleting a user removes their resumes', not exists (
  select 1 from public.resumes where user_id = tests.id('B')
));
delete from auth.users where id = tests.id('A');
select tests.check('deleting a user removes their analyses and usage records', not exists (
  select 1 from public.resume_analyses where user_id = tests.id('A')
  union all
  select 1 from public.resume_analysis_usage where user_id = tests.id('A')
));

-- ---------------------------------------------------------------------------------------------
do $$
begin
  raise notice 'PASS: % Sprint 3A security assertions', (select count(*) from tests.passed);
end $$;

rollback;
