import { createClient } from "@/lib/supabase/client";
import type { ApiError } from "./api";
import { checkFileDescription, RESUME_BUCKET, RESUME_MIME_TYPES } from "./file-rules";
import { STORAGE_REFUSAL_MESSAGES } from "./messages";
import type { UploadTicket } from "./service";

export type UploadStage = "preparing" | "uploading" | "verifying";

/** "processing" means the file is stored, but its text isn't available yet. */
export type ReadState = "ready" | "processing";

export type UploadOutcome =
  | { status: "done"; resume: ReadState }
  | { status: "signed-out" }
  /** With a ticket, the same file can be tried again without creating another resume. */
  | { status: "error"; message: string; ticket?: UploadTicket; retryable: boolean };

/** Sent on `window` after a resume is removed, so an "uploaded" message about it can be cleared. */
export const RESUME_REMOVED_EVENT = "hireready:resume-removed";

const API_TIMEOUT_MS = 60_000;
const UPLOAD_TIMEOUT_MS = 3 * 60_000;
const CONNECTION_MESSAGE = "That didn’t go through. Check your connection, then try again.";

type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; code: string; message: string };

async function callApi<T>(method: "POST" | "DELETE", path: string, body?: object): Promise<ApiResult<T>> {
  try {
    const response = await fetch(path, {
      method,
      headers: body && { "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    const json: unknown = await response.json();
    if (response.ok) return { ok: true, data: json as T };
    return { ok: false, status: response.status, ...(json as ApiError).error };
  } catch {
    return { ok: false, status: 0, code: "network", message: CONNECTION_MESSAGE };
  }
}

/** Creates the resume, sends the file straight to Storage, then asks the server to verify and read it. */
export async function uploadResume(
  file: File,
  previousTicket: UploadTicket | undefined,
  onStage: (stage: UploadStage) => void,
): Promise<UploadOutcome> {
  const check = checkFileDescription({ filename: file.name, size: file.size, mimeType: file.type });
  if (!check.ok) return { status: "error", message: check.message, retryable: false };

  let ticket = previousTicket;
  if (!ticket) {
    onStage("preparing");
    const created = await callApi<UploadTicket>("POST", "/api/resumes", {
      filename: file.name, size: file.size, mimeType: file.type,
    });
    if (!created.ok) return toOutcome(created);
    ticket = created.data;
  }

  onStage("uploading");
  const sent = await sendFile(file, RESUME_MIME_TYPES[check.extension], ticket);
  if (sent === "failed") return { status: "error", message: CONNECTION_MESSAGE, ticket, retryable: true };
  if (sent !== "sent") {
    // This upload can't succeed, so free its place.
    discardTicket(ticket);
    // The token has expired or can't be used. A new attempt gets a new one.
    if (sent === "refused") return { status: "error", message: "The upload was refused. Try again.", retryable: true };
    return { status: "error", message: STORAGE_REFUSAL_MESSAGES[sent], retryable: false };
  }

  onStage("verifying");
  const verified = await finalize(ticket.resumeId);
  return verified.ok ? { status: "done", resume: verified.data.status } : toOutcome(verified, ticket);
}

const finalize = (resumeId: string) => callApi<{ status: ReadState }>("POST", `/api/resumes/${resumeId}/finalize`);

/** Asks the server to finish reading a resume if that was interrupted. Null means the list shows the answer. */
export async function checkResume(resumeId: string): Promise<string | null> {
  const result = await finalize(resumeId);
  if (result.ok) return result.data.status === "ready" ? null : "Still being read. Check again in a few minutes.";
  // Refused or removed: the refreshed list shows why, or no longer shows the resume.
  return result.status === 422 || result.status === 404 ? null : result.message;
}

function toOutcome(error: { status: number; code: string; message: string }, ticket?: UploadTicket): UploadOutcome {
  if (error.status === 401) return { status: "signed-out" };
  const retryable = error.status === 0 || error.status >= 500 || error.code === "upload_missing";
  return { status: "error", message: error.message, retryable, ticket: retryable ? ticket : undefined };
}

type SendResult = "sent" | "failed" | "refused" | keyof typeof STORAGE_REFUSAL_MESSAGES;

async function sendFile(file: File, mimeType: string, ticket: UploadTicket): Promise<SendResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), UPLOAD_TIMEOUT_MS);
  });
  try {
    // Storage records the Blob's own type, which some systems leave empty.
    const body = new Blob([file], { type: mimeType });
    const upload = createClient().storage.from(RESUME_BUCKET).uploadToSignedUrl(ticket.path, ticket.token, body);
    const result = await Promise.race([upload, timeout]);
    if (!result) return "failed";
    if (!result.error) return "sent";

    // Storage answers most refusals with HTTP 400 and puts the real status in the body.
    const { status, statusCode } = result.error;
    const is = (code: number) => status === code || statusCode === String(code);
    // An earlier attempt got through even though its response was lost.
    if (is(409)) return "sent";
    if (is(413)) return "too-large";
    if (is(415)) return "wrong-type";
    if (!status || status >= 500 || status === 408 || status === 429) return "failed";
    return "refused";
  } catch {
    return "failed";
  } finally {
    clearTimeout(timer);
  }
}

export async function deleteResume(resumeId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const result = await callApi("DELETE", `/api/resumes/${resumeId}`);
  // Already gone, for example removed in another tab.
  return result.ok || result.status === 404 ? { ok: true } : { ok: false, message: result.message };
}

/** Frees the place taken by an upload that won't be continued. The cleanup job covers a failure here. */
export function discardTicket(ticket: UploadTicket): void {
  void deleteResume(ticket.resumeId);
}
