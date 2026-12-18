/** Shared by the browser and the server. The browser's check is only for fast feedback. */

export const RESUME_BUCKET = "resumes";
/** Matches the bucket limit and the size_bytes check in the database. */
export const MAX_RESUME_BYTES = 5 * 1024 * 1024;
const MAX_FILENAME_LENGTH = 255;

export const RESUME_MIME_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;

export type ResumeExtension = keyof typeof RESUME_MIME_TYPES;

export const RESUME_ACCEPT = [".pdf", ".docx", ...Object.values(RESUME_MIME_TYPES)].join(",");

export function isResumeExtension(value: unknown): value is ResumeExtension {
  return value === "pdf" || value === "docx";
}

export function getResumeExtension(filename: string): ResumeExtension | null {
  const extension = /[^.]\.([a-z]+)$/i.exec(filename.trim())?.[1].toLowerCase();
  return isResumeExtension(extension) ? extension : null;
}

export type FileDescription = { filename: string; size: number; mimeType: string };
export type FileCheck = { ok: true; extension: ResumeExtension } | { ok: false; message: string };

/** Checks what a file claims to be. What it really is can only be checked once it is stored. */
export function checkFileDescription({ filename, size, mimeType }: FileDescription): FileCheck {
  if (!filename.trim() || filename.length > MAX_FILENAME_LENGTH || /[\p{Cc}/\\]/u.test(filename)) {
    return { ok: false, message: "Rename the file using a shorter, simpler name, then try again." };
  }
  const extension = getResumeExtension(filename);
  // Browsers leave the type empty when the operating system doesn't know it.
  if (!extension || (mimeType !== "" && mimeType.toLowerCase() !== RESUME_MIME_TYPES[extension])) {
    return { ok: false, message: "Choose a PDF or DOCX file." };
  }
  if (!Number.isSafeInteger(size) || size < 1) return { ok: false, message: "This file is empty. Choose another one." };
  if (size > MAX_RESUME_BYTES) return { ok: false, message: "This file is larger than 5 MB. Choose a smaller one." };
  return { ok: true, extension };
}
