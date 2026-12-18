-- Sprint 3A: private storage for resume files.
--
-- Object path: {user_id}/{resume_id}/original.{pdf|docx}, which equals public.resumes.storage_path.
--
-- How uploads are authorized (from the Supabase Storage source; confirm in local integration tests)
--   * The server creates the resumes row, then asks Storage for a signed upload URL using the
--     candidate's session and upsert = false. Storage probes the INSERT policy below as the caller
--     in a rolled-back transaction, so a URL is only issued for the exact path of the candidate's
--     own pending resume.
--   * The upload flag is carried in the token, not taken from the later upload request, so a
--     token issued with upsert = false can never overwrite an existing object.
--   * The token stays valid for up to 2 hours and is not revoked by deleting the row. Whether the
--     later upload re-checks RLS is not confirmed, so the design assumes it may not: finalization
--     re-checks ownership, row status, that the object exists, its size, magic bytes and structure.
--
-- Candidates can't delete or overwrite resume files
--   There is no UPDATE or DELETE policy. If candidates could delete their own file, they could
--   delete a validated file and upload a different one with a still-valid token. Files are removed
--   only by trusted server code (service role) after it has verified ownership with the
--   candidate's session.
--
-- Candidates can read a file only while its resume row exists
--   Deleting the row makes the file unreadable through the API at once. The leftover object is
--   removed by the Sprint 3B cleanup job (see docs/resume-storage-security.md).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'resumes',
  'resumes',
  false,
  5242880,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Candidates can read the file of their own resume"
on storage.objects for select
to authenticated
using (
  bucket_id = 'resumes'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1
    from public.resumes r
    where r.storage_path = objects.name
      and r.user_id = (select auth.uid())
  )
);

create policy "Candidates can upload the file for their own pending resume"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'resumes'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1
    from public.resumes r
    where r.storage_path = objects.name
      and r.user_id = (select auth.uid())
      and r.status = 'pending_upload'
  )
);
