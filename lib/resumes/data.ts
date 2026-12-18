import "server-only";
import { cache } from "react";
import { z } from "zod";
import { getUser, requireUser, type SessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { isResumeExtension, RESUME_BUCKET, type ResumeExtension } from "./file-rules";

/**
 * Everything here runs as the signed-in candidate, so Row Level Security applies to every call.
 * Changes a candidate isn't allowed to make live in privileged.ts.
 */

export type ResumeStatus = "pending_upload" | "processing" | "ready" | "failed";

export type ResumeRecord = {
  id: string;
  userId: string;
  filename: string;
  extension: ResumeExtension;
  sizeBytes: number;
  storagePath: string;
  status: ResumeStatus;
  failureCode: string | null;
  createdAt: string;
  /** Exactly as the database wrote it. A Date would lose its microseconds, and it must match to the last digit. */
  updatedAt: string;
  /** Reading started more than five minutes ago, so it was interrupted. For display only: the database decides. */
  stalled: boolean;
};

/** The same as in the resumes_before_update trigger. */
const READING_LEASE_MS = 5 * 60 * 1000;

declare const owned: unique symbol;
/** Proof that the row was read through the candidate's own session. Only getOwnedResume creates it. */
export type OwnedResume = ResumeRecord & { readonly [owned]: true };

const COLUMNS = "id, user_id, original_filename, file_ext, size_bytes, storage_path, status, failure_code, created_at, updated_at";

type Row = {
  id: string; user_id: string; original_filename: string; file_ext: string; size_bytes: number;
  storage_path: string; status: string; failure_code: string | null; created_at: string;
  updated_at: string;
};

function toRecord(row: Row): ResumeRecord {
  if (!isResumeExtension(row.file_ext)) throw new Error("A resume has an unknown file type.");
  return {
    id: row.id,
    userId: row.user_id,
    filename: row.original_filename,
    extension: row.file_ext,
    sizeBytes: row.size_bytes,
    storagePath: row.storage_path,
    // The database allows only these four values.
    status: row.status as ResumeStatus,
    failureCode: row.failure_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    stalled: row.status === "processing" && Date.now() - Date.parse(row.updated_at) > READING_LEASE_MS,
  };
}

/** The signed-in candidate's resume, or null if there is none. Another user's id also gives null. */
export async function getOwnedResume(id: string): Promise<OwnedResume | null> {
  const user = await getUser();
  if (!user || !z.uuid().safeParse(id).success) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("resumes").select(COLUMNS).eq("id", id).eq("user_id", user.id).maybeSingle();
  if (error) throw new Error(`Could not load a resume (${error.code}).`, { cause: error });
  return data && (toRecord(data) as OwnedResume);
}

export const listResumes = cache(async (): Promise<ResumeRecord[]> => {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("resumes")
    .select(COLUMNS)
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Could not load resumes (${error.code}).`, { cause: error });
  return data.map(toRecord);
});

type NewResume = { filename: string; extension: ResumeExtension; sizeBytes: number };

/** The database generates the id and the storage path, and limits how many a candidate can keep. */
export async function insertPendingResume(
  user: SessionUser,
  resume: NewResume,
): Promise<{ id: string; storagePath: string } | "limit-reached"> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("resumes")
    .insert({ user_id: user.id, original_filename: resume.filename, file_ext: resume.extension, size_bytes: resume.sizeBytes })
    .select("id, storage_path")
    .single();
  if (error?.message.includes("resume_limit_reached")) return "limit-reached";
  if (error) throw new Error(`Could not create a resume (${error.code}).`, { cause: error });
  return { id: data.id, storagePath: data.storage_path };
}

/** Returns the storage path if a row was deleted. The file must then be removed separately. */
export async function deleteOwnRow(userId: string, id: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("resumes").delete().eq("id", id).eq("user_id", userId).select("storage_path").maybeSingle();
  if (error) throw new Error(`Could not delete a resume (${error.code}).`, { cause: error });
  return data?.storage_path ?? null;
}

/**
 * Storage checks the candidate's INSERT policy before issuing this, so it can only be for their own
 * pending resume. Without upsert, the token can never replace a file that already exists.
 */
export async function createUploadToken(storagePath: string): Promise<string> {
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(RESUME_BUCKET).createSignedUploadUrl(storagePath, { upsert: false });
  if (error) throw new Error("Could not create an upload URL.", { cause: error });
  return data.token;
}

/** What Storage measured and recorded for the uploaded file, or null if it hasn't arrived. */
export async function getStoredFile(storagePath: string): Promise<{ size: number; mimeType: string } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(RESUME_BUCKET).info(storagePath);
  if (error) {
    if (isMissingObject(error)) return null;
    throw new Error("Could not inspect the stored file.", { cause: error });
  }
  return { size: data.size ?? 0, mimeType: data.contentType ?? "" };
}

export async function downloadFile(storagePath: string): Promise<Uint8Array> {
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(RESUME_BUCKET).download(storagePath);
  if (error) throw new Error("Could not read the stored file.", { cause: error });
  return new Uint8Array(await data.arrayBuffer());
}

/** Storage has reported a missing file as HTTP 404 and as HTTP 400 with statusCode "404". */
function isMissingObject(error: { message: string; status?: number; statusCode?: string; code?: string }): boolean {
  // A missing bucket is a configuration problem, not a missing upload.
  if (/bucket/i.test(error.message) || error.code === "NoSuchBucket") return false;
  return error.code === "NoSuchKey" || error.status === 404 || error.statusCode === "404";
}
