# Resume storage security

The Sprint 3A migrations enforce ownership, status transitions, limits and the usage ledger in the database. The rules below can't be enforced by the database. Sections 1 to 3 describe the code for uploads (Sprint 3B) and text extraction (Sprint 3C, stages 1 to 3). Section 4 is still to be built.

Migrations:
- `supabase/migrations/20261218100000_create_resumes.sql`
- `supabase/migrations/20261218100100_create_resumes_storage.sql`
- `supabase/migrations/20261218100200_create_resume_analyses.sql`

Tests: `supabase/tests/sprint3a_security.sql`

## 1. Service-role operations

The service-role key bypasses RLS. The database still enforces the status transitions, the limits and the ledger, but it can't tell whether the server checked who is asking. So:

1. `lib/supabase/admin.ts` creates the admin client from `SUPABASE_SECRET_KEY`. It is `server-only`.
2. Only `lib/resumes/privileged.ts` may import it, and an ESLint rule enforces this. That file exports narrow functions, never the client.
3. Functions that act for a candidate take an `OwnedResume`. Only `getOwnedResume` in `lib/resumes/data.ts` creates one, after reading the row through the candidate's own verified session.
4. Every admin query for a candidate also filters on the owner.
5. Reading, inserting, deleting rows and inspecting files use the candidate's session, so RLS applies. The secret key is used only to change a status, save extracted text, remove files and clean up.
6. Never log resume text, filenames, AI output or keys. Log error codes only. A database error can quote the text it refused, so `finishClaim` doesn't attach it to its own error.

## 2. Upload, finalization and the signed-URL window

**Creating an upload:**
1. Insert the row with the user-scoped client.
2. Call `createSignedUploadUrl(path, { upsert: false })` with the **user-scoped** client, so Storage checks the INSERT policy as the candidate.
3. Issue only one URL per row. A retry in the same tab reuses it, so it never creates a second row. After a reload the candidate starts again with a new row.

**Finalizing** (`finalizeUpload` in `lib/resumes/service.ts`), in order:
1. Read the row through the candidate's session. If it is `ready` or `failed`, report that and stop. If it is `processing`, see "Recovery" below.
2. Check that the object exists. If it doesn't, leave the row pending so the same upload can be retried.
3. Check the size and MIME type that Storage recorded against the limit and the row.
4. Download the file and check its signature: `%PDF-` for PDF; for DOCX, a zip whose directory lists `[Content_Types].xml` and `word/document.xml` and no macros. Nothing is decompressed. An Office file with an `EncryptedPackage` inside is a password-protected DOCX.
5. If the file isn't valid, move the row to `failed`, only `where status = 'pending_upload'`, and remove the file.
6. Wait for a free worker (at most 10 seconds). If there is none, answer "busy" and change nothing.
7. Claim the row: `pending_upload` to `processing`, only `where status = 'pending_upload'`, and keep the `updated_at` this returns.
8. Read the text at once, in a worker, and save `ready` or `failed` with the claim. Remove the file of a refused document.

In steps 5, 7 and 8, zero changed rows means another request got there first, so report what the database says.

The file is checked *before* the row leaves `pending_upload`. A crash during the check therefore leaves a row that can simply be finalized again. This is safe because a stored file can't be replaced.

**`processing` means "stored, verified, and claimed by a request that is reading it".**

### The claim

`updated_at` identifies one attempt. The trigger sets it on every change, so a newer attempt always has a different value.

- Every write after the claim has `where id = ? and user_id = ? and status = 'processing' and updated_at = <the claim>`. Checking the status alone isn't enough: a late attempt would overwrite a newer one.
- **The value must stay the exact text the database returned.** It has microseconds, and a JavaScript `Date` keeps only milliseconds, so a converted value never matches. `Date` is used only to choose the label in the list.
- **Recovery:** a claim is abandoned when the server stops while reading, or can't save the result. Finalizing again takes it over with the same four conditions, using the old `updated_at`. The trigger allows this only after 5 minutes by the database's own clock. It refuses earlier with `P0001 resume_invalid_status_transition`, which means "still being read" and isn't an error.
- Nothing recovers a claim by itself. The candidate presses **Check again**. There is no queue.
- If the claim succeeds but its answer is lost, nobody can know who holds it, so that resume waits 5 minutes too.

### Reading documents (`lib/resumes/extraction/`)

Each document is read in its own `worker_threads` worker, which is always stopped afterwards. It gets no environment variables, and its output is discarded because libraries can quote a document in warnings. Only the result or a failure code comes back.

| Limit | Value | Result |
|---|---|---|
| Time | 15 seconds | `extraction_failed` |
| Heap / heap plus buffers | 128 MB / 256 MB | `extraction_failed` |
| Pages (PDF only; a DOCX has none) | 10 | `too_large` |
| Text | 60,000 characters | `too_large` |
| Letters and digits | at least 20 | `no_text` |
| ZIP entries / all claimed sizes | 1,000 / 100 MB | `too_large` |
| One XML part / all unpacked parts | 10 MB / 20 MB | `too_large` |
| Compression ratio of a part over 1 MB | 150 | `too_large` |
| XML depth / elements | 256 / 500,000 | `too_large` |
| Compressed data larger than the file, duplicate names, DOCTYPE, macros, wrong sizes | | `invalid_file` |

- **The limit of two workers is per server process, not global.** Each process or serverless instance has its own two, and up to 10 requests waiting. A limit for the whole deployment would need shared state, such as a queue.
- **The memory check matters.** Node's heap limit doesn't count buffers: a 1.5 MB PDF used 2.7 GB in a test with only the heap limit. The main thread measures the worker every 25 ms with `getHeapStatistics()`, which needs Node.js 22.16 or later. Uploads are refused on older versions.
- The limit is checked from outside, so a worker can go over it briefly before it is stopped.
- A worker thread limits CPU and memory. It isn't a security sandbox like a separate process or container.
- ZIP files are read by `yauzl` and XML by `saxes`. The small reader in `file-signature.ts` only checks names before the claim, and `docx.ts` repeats those checks with `yauzl`.

## 3. Deleting a resume and cleaning up orphans

Candidates have no Storage DELETE or UPDATE policy. If they could delete their own file, they could delete a validated file and upload a different one with a still-valid upload token. Only the server removes files.

**`deleteResume(resumeId)`:**
1. Load the `OwnedResume` (section 1).
2. Delete the row as the candidate. The file can't be read from this moment. Analyses cascade with it, and the usage ledger stays.
3. Remove the object with the admin client. If that fails, the cleanup job removes it later.

**Why files can still be left behind:**
- An upload token stays valid for up to 2 hours after it is issued. Deleting the row doesn't revoke it. If Storage doesn't re-check RLS when that upload arrives, a late upload can create an object whose row is gone.
- A candidate can delete a row directly through the API (they have the DELETE privilege on their own rows). That leaves the object behind.
- Deleting a user cascades to their rows, but never to Storage objects.

**What protects those files right away:** the SELECT policy requires a matching `resumes` row. A leftover file can't be read by anyone through the API from the moment its row is gone. Signed download URLs created earlier stay valid until they expire, which is at most 60 seconds.

**Cleanup job:** `GET /api/cron/resume-cleanup` with the header `Authorization: Bearer <CRON_SECRET>`. **It does nothing until a scheduler calls it, at least hourly.** It answers 500 if anything couldn't be removed, and can be run again at any time.

| Target | Condition | Action |
|---|---|---|
| Abandoned pending uploads | `status = 'pending_upload'` and older than 3 hours (2-hour token lifetime plus a 1-hour buffer) | Delete the row, then remove the object |
| Orphaned objects, including those of deleted users | An object older than 3 hours with no row, or whose row is `failed` | Remove it |

- A run stops starting new work after 45 seconds, empties folders in batches of 10, and handles at most 300 leftover folders per user. Finished batches are kept. `complete: false` in the answer means the next run has more to do.
- Users are visited in a new random order each time, so a run that is cut short doesn't keep missing the same ones.
- Folders whose names aren't ids can't come from this app. They are skipped, counted in `skippedFolders` and logged, but never deleted.
- A file counts as removed only if Storage confirms it.
- Objects are listed and removed through the Storage API, never with SQL.
- A candidate who reaches the 10-resume limit has their own abandoned uploads cleaned up straight away.
- The 3-hour wait must never be shortened below the token lifetime. If the token lifetime is ever raised in the Storage settings, raise this too.

## 4. Analyses, timeouts and retries

These values must keep this order:

**OpenAI timeout (45 s) < `maxDuration` (60 s) < analysis lease (5 minutes, set in the migration)**

- **Starting an analysis:** insert with the admin client after loading the `OwnedResume`. Map the database errors:
  - `23505` → "an analysis is already running";
  - `P0001 analysis_limit_reached` → "limit reached, try later";
  - `P0001 resume_not_ready` → "resume isn't ready".
- **Finishing an analysis:** `update ... where id = ? and status = 'running'`. Zero rows means the run expired or was deleted, so discard the result quietly. Don't count it as an error.
- **Validate the AI output** with the Zod schema before writing it. The database checks only that it is a JSON object of at most 100 kB with a score from 0 to 100.
- **Never delete or rewrite the usage ledger** from application code. The service role has only SELECT and INSERT on it. Pruning rows older than 24 hours, if ever needed, belongs in a migration or a `postgres`-owned scheduled job.

## 5. What has been tested, and what hasn't

`supabase/tests/sprint3a_security.sql` (120 assertions) runs as part of `npm test` on PGlite, which is real PostgreSQL compiled to WASM, with a minimal stand-in for Supabase's `auth` and `storage` schemas and roles. It has **not** yet been run on Supabase itself. `npm test` also covers the upload and extraction code against a stand-in for Supabase (`tests/support/fake-supabase.ts`), whose status rules are checked against the real migrations. Before releasing uploads, check these through the real Storage API with test accounts. `tests/integration/hosted-check.mjs` does most of this; its first lines explain how to run it. Step 3 needs `--leave-leftovers`, and step 2 is checked as B asking for A's path:

1. As candidate A, create a pending row, call `createSignedUploadUrl`, upload with `uploadToSignedUrl`. Expect success.
   *(In Supabase's public Storage source, the token upload runs as superuser and doesn't re-check the policy. Confirm it on the hosted version.)*
2. Upload with a token for B's path while signed in as A. Expect refusal when the URL is created.
3. Delete A's pending row, then use the old token. Record whether the upload is accepted. Either way, the file must not be readable by A.
4. Upload twice with the same token. Expect "already exists".
5. Call `remove()` on A's file as A. Expect refusal.
6. Open `/storage/v1/object/public/resumes/...`. Expect refusal for a private bucket.
7. As B, try to download A's file with `download()` and with `createSignedUrl()`. Expect refusal.
8. As A, call `createSignedUrl()` on their own file after its row is deleted. Expect refusal.
