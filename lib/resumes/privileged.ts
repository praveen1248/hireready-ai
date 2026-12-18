import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { OwnedResume } from "./data";
import type { DocumentFailureCode, Extraction } from "./extraction/result";
import { RESUME_BUCKET } from "./file-rules";

/**
 * The only code that uses the secret key. Each function does one narrow thing. Those that act for a
 * candidate take an OwnedResume, which proves the row was read through that candidate's session,
 * and still filter on the owner.
 */

/** The right to read one resume. `updatedAt` identifies this attempt, exactly as the database wrote it. */
export type ReadingClaim = { readonly resume: OwnedResume; readonly updatedAt: string };

/** The resumes table allows only these values. */
export type ResumeFailureCode = DocumentFailureCode | "upload_missing";

/** Throws if the server can't finalize uploads, so one is never started that can't be finished. */
export function assertCanFinalize(): void {
  createAdminClient();
}

/** Refuses an upload that was never claimed. False means another request already moved it on, or it is gone. */
export async function rejectUpload(resume: OwnedResume, code: ResumeFailureCode): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from("resumes")
    .update({ status: "failed", failure_code: code })
    .eq("id", resume.id)
    .eq("user_id", resume.userId)
    .eq("status", "pending_upload")
    .select("id");
  if (error) throw new Error(`Could not update a resume (${error.code}).`, { cause: error });
  return data.length === 1;
}

/** Claims a verified upload for reading. Null means another request already moved it on, or it is gone. */
export async function claimUpload(resume: OwnedResume): Promise<ReadingClaim | null> {
  const { data, error } = await createAdminClient()
    .from("resumes")
    .update({ status: "processing" })
    .eq("id", resume.id)
    .eq("user_id", resume.userId)
    .eq("status", "pending_upload")
    .select("updated_at");
  if (error) throw new Error(`Could not claim a resume (${error.code}).`, { cause: error });
  return toClaim(resume, data);
}

/**
 * Takes over a claim that was abandoned. Null means it is still fresh, or someone else was faster.
 * The database trigger measures the five minutes with its own clock, so this server's clock doesn't matter.
 */
export async function takeOverClaim(resume: OwnedResume): Promise<ReadingClaim | null> {
  const { data, error } = await createAdminClient()
    .from("resumes")
    .update({ status: "processing" })
    .eq("id", resume.id)
    .eq("user_id", resume.userId)
    .eq("status", "processing")
    .eq("updated_at", resume.updatedAt)
    .select("updated_at");
  if (error?.code === "P0001" && error.message === "resume_invalid_status_transition") return null;
  if (error) throw new Error(`Could not take over a resume (${error.code}).`, { cause: error });
  return toClaim(resume, data);
}

const toClaim = (resume: OwnedResume, rows: { updated_at: string }[]): ReadingClaim | null =>
  rows.length === 1 ? { resume, updatedAt: rows[0].updated_at } : null;

/** Saves the result of one claim. False means the claim was lost, and nothing was changed. */
export async function finishClaim({ resume, updatedAt }: ReadingClaim, result: ReadingResult): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from("resumes")
    .update(
      result.ok
        ? { status: "ready", extracted_text: result.text, page_count: result.pageCount, word_count: result.wordCount }
        : { status: "failed", failure_code: result.code },
    )
    .eq("id", resume.id)
    .eq("user_id", resume.userId)
    .eq("status", "processing")
    .eq("updated_at", updatedAt)
    .select("id");
  // The database's error can quote the resume text, so it isn't attached as the cause.
  if (error) throw new Error(`Could not save a resume's text (${error.code}).`);
  return data.length === 1;
}

export type ReadingResult = Extract<Extraction, { ok: true }> | { ok: false; code: ResumeFailureCode };

/** Storage refuses to delete more than 1,000 files in one request. */
export const MAX_PATHS_PER_REQUEST = 500;

export type RemovalResult = {
  /** Storage confirmed these. */
  removed: string[];
  /** Storage answered but didn't delete these, usually because there was no such file. */
  missing: string[];
  /** The request failed, so these may still be there. */
  failed: string[];
};

/**
 * Paths must come from the database or from Storage, never from a request. Doesn't throw: the row has
 * already changed, and the cleanup job removes whatever is left. A failed request doesn't stop the next.
 */
export async function removeFiles(paths: string[]): Promise<RemovalResult> {
  const result: RemovalResult = { removed: [], missing: [], failed: [] };
  for (let start = 0; start < paths.length; start += MAX_PATHS_PER_REQUEST) {
    const batch = paths.slice(start, start + MAX_PATHS_PER_REQUEST);
    const confirmed = await removeBatch(batch);
    if (!confirmed) {
      result.failed.push(...batch);
      continue;
    }
    for (const path of batch) (confirmed.has(path) ? result.removed : result.missing).push(path);
  }
  return result;
}

/** The paths Storage says it deleted, or null if the request failed. */
async function removeBatch(paths: string[]): Promise<Set<string> | null> {
  try {
    const { data, error } = await createAdminClient().storage.from(RESUME_BUCKET).remove(paths);
    if (!error) return new Set(data.map((file) => file.name));
    console.error("Removing resume files failed:", error.statusCode ?? error.name);
  } catch {
    console.error("Removing resume files failed.");
  }
  return null;
}

/** Deletes uploads that never finished, and returns where their files would be. */
export async function deleteAbandonedRows(createdBefore: Date, userId?: string): Promise<string[]> {
  let query = createAdminClient()
    .from("resumes")
    .delete()
    .eq("status", "pending_upload")
    .lt("created_at", createdBefore.toISOString());
  if (userId) query = query.eq("user_id", userId);
  const { data, error } = await query.select("storage_path");
  if (error) throw new Error(`Could not delete abandoned uploads (${error.code}).`, { cause: error });
  return data.map((row) => row.storage_path);
}

/** Ids of a user's resumes that should have a file. */
export async function getResumeIdsWithFiles(userId: string): Promise<Set<string>> {
  const { data, error } = await createAdminClient()
    .from("resumes").select("id").eq("user_id", userId).neq("status", "failed")
    // Retries wait for several seconds, which the cleanup job can't afford. It runs again anyway.
    .retry(false);
  if (error) throw new Error(`Could not list resumes (${error.code}).`, { cause: error });
  return new Set(data.map((row) => row.id));
}

export const LIST_PAGE = 1000;

/** Up to LIST_PAGE entries directly inside a folder. Subfolders have no creation date. */
export async function listStoredEntries(folder: string, offset = 0): Promise<{ name: string; createdAt: string | null }[]> {
  const { data, error } = await createAdminClient().storage.from(RESUME_BUCKET).list(folder, { limit: LIST_PAGE, offset });
  if (error) throw new Error("Could not list stored files.", { cause: error });
  return data.map((entry) => ({ name: entry.name, createdAt: entry.id ? entry.created_at : null }));
}
