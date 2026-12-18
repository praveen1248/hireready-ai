-- Sprint 3A: resumes uploaded by candidates, and the text extracted from them.
--
-- Trust model
--   * A candidate (role `authenticated`) may create a row describing an upload they are about to
--     make, read their own rows and delete them. They can supply only the four columns that
--     describe the upload. They have no UPDATE privilege at all.
--   * Everything the server determines (status, extracted text, counts, failure code) is written
--     only by trusted server code using the service-role key, after it has verified ownership
--     through the candidate's own session.
--   * The storage path is generated from the owner and the row id, so it can never point into
--     another user's folder, and the client never chooses it.
--
-- Lifecycle
--   pending_upload -> processing -> ready | failed
--   pending_upload -> failed        (the upload never arrived or failed validation)
--   processing -> processing        (only after 5 minutes: a crashed finalization is taken over)
--   ready and failed are final. Uploading again creates a new row.
--
-- Abandoned uploads
--   A signed upload URL stays valid for up to 2 hours after it is issued, and deleting this row
--   does not revoke it. Cleanup must therefore wait at least 2 hours plus a buffer (3 hours in
--   total) after created_at, and must remove the storage object as well as the row. A signed
--   upload URL is issued only once per row, straight after the row is created.

create table public.resumes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Display name only. It never becomes part of a storage path.
  original_filename text not null
    constraint resumes_original_filename_valid
    check (
      char_length(btrim(original_filename)) > 0
      and char_length(original_filename) <= 255
      and original_filename !~ '[[:cntrl:]/\\]'
    ),
  file_ext text not null
    constraint resumes_file_ext_valid check (file_ext in ('pdf', 'docx')),
  -- The size the candidate declared. Finalization compares it with the stored object.
  size_bytes integer not null
    constraint resumes_size_bytes_range check (size_bytes between 1 and 5242880),
  storage_path text generated always as (
    user_id::text || '/' || id::text || '/original.' || file_ext
  ) stored
    constraint resumes_storage_path_key unique,
  status text not null default 'pending_upload'
    constraint resumes_status_valid
    check (status in ('pending_upload', 'processing', 'ready', 'failed')),
  failure_code text
    constraint resumes_failure_code_valid
    check (failure_code in (
      'upload_missing', 'invalid_file', 'too_large', 'encrypted', 'no_text', 'extraction_failed'
    )),
  extracted_text text
    constraint resumes_extracted_text_length check (char_length(extracted_text) <= 60000),
  page_count integer
    constraint resumes_page_count_range check (page_count between 1 and 10),
  word_count integer
    constraint resumes_word_count_range check (word_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Lets resume_analyses reference (id, user_id), so an analysis can't belong to another user.
  constraint resumes_id_user_id_key unique (id, user_id),
  constraint resumes_failure_code_only_when_failed
    check ((status = 'failed') = (failure_code is not null)),
  constraint resumes_text_only_when_ready
    check ((status = 'ready') = (extracted_text is not null)),
  constraint resumes_counts_only_when_ready
    check (status = 'ready' or (page_count is null and word_count is null))
);

create index resumes_user_id_created_at_idx on public.resumes (user_id, created_at desc);
-- Supports the abandoned-upload cleanup described above.
create index resumes_pending_upload_created_at_idx on public.resumes (created_at)
  where status = 'pending_upload';

-- New rows always start as an empty pending upload, whoever inserts them, and a candidate can
-- keep at most 10 resumes.
create function public.resumes_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  existing integer;
begin
  -- Serialize inserts per user so concurrent requests can't both pass the limit.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.resumes:' || new.user_id::text, 0)
  );
  -- Runs with the caller's privileges, so a candidate only ever counts their own rows.
  select count(*) into existing from public.resumes where user_id = new.user_id;
  if existing >= 10 then
    raise exception 'resume_limit_reached'
      using errcode = 'P0001', hint = 'A candidate can keep at most 10 resumes.';
  end if;

  new.status := 'pending_upload';
  new.failure_code := null;
  new.extracted_text := null;
  new.page_count := null;
  new.word_count := null;
  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;

create trigger resumes_before_insert
before insert on public.resumes
for each row execute function public.resumes_before_insert();

-- Applies to the service role too: identity columns never change, and status only moves forward.
create function public.resumes_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
    or new.user_id is distinct from old.user_id
    or new.original_filename is distinct from old.original_filename
    or new.file_ext is distinct from old.file_ext
    or new.size_bytes is distinct from old.size_bytes then
    raise exception 'resume_identity_immutable' using errcode = 'P0001';
  end if;

  if not (
    (old.status = 'pending_upload' and new.status in ('processing', 'failed'))
    or (old.status = 'processing' and new.status in ('ready', 'failed'))
    or (old.status = 'processing' and new.status = 'processing'
        and old.updated_at < now() - interval '5 minutes')
  ) then
    raise exception 'resume_invalid_status_transition'
      using errcode = 'P0001', detail = format('%s -> %s', old.status, new.status);
  end if;

  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

create trigger resumes_before_update
before update on public.resumes
for each row execute function public.resumes_before_update();

alter table public.resumes enable row level security;

-- Supabase may grant broad table access by default. Start from nothing.
revoke all on table public.resumes from anon, authenticated, service_role;
grant select, delete on table public.resumes to authenticated;
-- Column-level: id, storage_path, status, text and timestamps can't be supplied by a candidate.
grant insert (user_id, original_filename, file_ext, size_bytes) on table public.resumes to authenticated;
-- Trusted server code. It still verifies ownership with the candidate's session first.
grant select, insert, update, delete on table public.resumes to service_role;

create policy "Candidates can read their own resumes"
on public.resumes for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Candidates can create their own resumes"
on public.resumes for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Candidates can delete their own resumes"
on public.resumes for delete
to authenticated
using ((select auth.uid()) = user_id);
