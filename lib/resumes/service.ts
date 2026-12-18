import "server-only";
import type { SessionUser } from "@/lib/auth/session";
import { cleanUpAbandonedUploads } from "./cleanup";
import {
  createUploadToken, deleteOwnRow, downloadFile, getOwnedResume, getStoredFile, insertPendingResume,
  type OwnedResume,
} from "./data";
import { assertCanExtract, extractText } from "./extraction/extract";
import type { DocumentFailureCode } from "./extraction/result";
import { takeSlot } from "./extraction/slots";
import { checkFileDescription, MAX_RESUME_BYTES, RESUME_MIME_TYPES, type FileDescription } from "./file-rules";
import { isEncryptedOfficeFile, matchesSignature } from "./file-signature";
import {
  assertCanFinalize, claimUpload, finishClaim, rejectUpload, removeFiles, takeOverClaim, type ReadingClaim, type ReadingResult,
} from "./privileged";

/** What the browser needs to upload one file. */
export type UploadTicket = { resumeId: string; path: string; token: string };

export type StartResult =
  | { status: "created"; ticket: UploadTicket }
  | { status: "invalid"; message: string }
  | { status: "limit-reached" };

/** The description is untrusted. It is only used to refuse early and to compare with the real file. */
export async function startUpload(user: SessionUser, file: FileDescription): Promise<StartResult> {
  const check = checkFileDescription(file);
  if (!check.ok) return { status: "invalid", message: check.message };
  assertCanFinalize();
  assertCanExtract();

  const resume = { filename: file.filename.trim(), extension: check.extension, sizeBytes: file.size };
  let row = await insertPendingResume(user, resume);
  if (row === "limit-reached" && (await cleanUpAbandonedUploads(user.id)).rows > 0) row = await insertPendingResume(user, resume);
  if (row === "limit-reached") return { status: "limit-reached" };

  try {
    const token = await createUploadToken(row.storagePath);
    return { status: "created", ticket: { resumeId: row.id, path: row.storagePath, token } };
  } catch (error) {
    // No token was issued, so nothing can be uploaded to this row.
    await deleteOwnRow(user.id, row.id).catch(() => console.error("Removing an unused resume row failed."));
    throw error;
  }
}

export type FinalizeResult =
  | { status: "ready" }
  /** The file is safe, but its text isn't available yet. Calling again later finishes the job if it was interrupted. */
  | { status: "processing" }
  | { status: "rejected"; failureCode: string | null }
  /** The row stays pending, so the same upload can be tried again. */
  | { status: "upload-missing" }
  /** Too many resumes are being read. Nothing changed. */
  | { status: "busy" }
  | { status: "not-found" };

/**
 * Verifies an upload and reads its text, trusting nothing from the browser except the resume id.
 * Safe to call repeatedly and at the same time. Only the request that holds the claim may save a
 * result; the others report what the database says. An abandoned claim can be taken over here too.
 */
export async function finalizeUpload(resumeId: string): Promise<FinalizeResult> {
  const resume = await getOwnedResume(resumeId);
  if (!resume) return { status: "not-found" };
  if (resume.status === "pending_upload") return finishUpload(resume);
  if (resume.status === "processing") return finishAbandonedReading(resume);
  return describe(resume);
}

/**
 * The file is checked while the row is still pending. If this crashes before the claim, the request
 * can be repeated. Files can't be replaced once stored, so what is checked here is what stays.
 */
async function finishUpload(resume: OwnedResume): Promise<FinalizeResult> {
  const file = await loadFile(resume);
  if (!file) {
    // Another request may have refused the file and removed it since the row was read.
    const current = await getOwnedResume(resume.id);
    return current && current.status !== "pending_upload" ? describe(current) : { status: "upload-missing" };
  }
  if (!file.ok) {
    if (!(await rejectUpload(resume, file.code))) return describeCurrent(resume.id);
    await removeStoredFile(resume.storagePath);
    return { status: "rejected", failureCode: file.code };
  }
  return withSlot(async () => {
    const claim = await claimUpload(resume);
    return claim ? readClaimed(claim, async () => file) : describeCurrent(resume.id);
  });
}

async function finishAbandonedReading(resume: OwnedResume): Promise<FinalizeResult> {
  return withSlot(async () => {
    const claim = await takeOverClaim(resume);
    return claim ? readClaimed(claim, () => loadFile(resume)) : describeCurrent(resume.id);
  });
}

/** The slot is taken before the claim, so a claim is never left waiting. */
async function withSlot(work: () => Promise<FinalizeResult>): Promise<FinalizeResult> {
  const release = await takeSlot();
  if (!release) return { status: "busy" };
  try {
    return await work();
  } finally {
    release();
  }
}

async function readClaimed(claim: ReadingClaim, load: () => Promise<LoadedFile | null>): Promise<FinalizeResult> {
  const { resume } = claim;
  try {
    const file = await load();
    const result: ReadingResult = !file
      ? { ok: false, code: "upload_missing" }
      : file.ok ? await extractText(file.bytes, resume.extension) : file;
    // If only the answer to the first attempt was lost, the second changes nothing and the row is read again.
    const saved = await finishClaim(claim, result).catch(() => finishClaim(claim, result));
    if (!saved) return describeCurrent(resume.id);
    if (result.ok) return { status: "ready" };
    if (file) await removeStoredFile(resume.storagePath);
    return { status: "rejected", failureCode: result.code };
  } catch (error) {
    // Our own messages hold codes only. The claim expires after five minutes and can then be taken over.
    console.error("Reading a resume was interrupted:", error instanceof Error ? error.message : "unknown error");
    return { status: "processing" };
  }
}

async function describeCurrent(resumeId: string): Promise<FinalizeResult> {
  const current = await getOwnedResume(resumeId);
  return current ? describe(current) : { status: "not-found" };
}

function describe({ status, failureCode }: OwnedResume): FinalizeResult {
  if (status === "failed") return { status: "rejected", failureCode };
  return status === "pending_upload" ? { status: "upload-missing" } : { status };
}

type LoadedFile = { ok: true; bytes: Uint8Array } | { ok: false; code: DocumentFailureCode };

/** The stored file if it is what the candidate declared, the reason if it isn't, or null if there is none. */
async function loadFile(resume: OwnedResume): Promise<LoadedFile | null> {
  const stored = await getStoredFile(resume.storagePath);
  if (!stored) return null;
  if (stored.size > MAX_RESUME_BYTES) return { ok: false, code: "too_large" };
  if (stored.size !== resume.sizeBytes || stored.mimeType !== RESUME_MIME_TYPES[resume.extension]) return { ok: false, code: "invalid_file" };
  const bytes = await downloadFile(resume.storagePath);
  if (bytes.length !== stored.size) return { ok: false, code: "invalid_file" };
  if (resume.extension === "docx" && isEncryptedOfficeFile(bytes)) return { ok: false, code: "encrypted" };
  return matchesSignature(bytes, resume.extension) ? { ok: true, bytes } : { ok: false, code: "invalid_file" };
}

/** Returns false if the candidate has no such resume. */
export async function deleteResume(resumeId: string): Promise<boolean> {
  const resume = await getOwnedResume(resumeId);
  if (!resume) return false;
  // Deleting the row first makes the file unreadable at once, even if removing it then fails.
  const path = await deleteOwnRow(resume.userId, resume.id);
  if (path) {
    // Unfinished and refused uploads often have no file left, so there is nothing to confirm.
    const isStored = resume.status === "processing" || resume.status === "ready";
    await (isStored ? removeStoredFile(path) : removeFiles([path]));
  }
  return true;
}

/** For a file that is known to exist. The cleanup job removes it later if this doesn't. */
async function removeStoredFile(path: string): Promise<void> {
  const { missing } = await removeFiles([path]);
  if (missing.length > 0) console.error("Storage didn't confirm removing a resume file.");
}
