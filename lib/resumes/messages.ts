/** Shown when an uploaded file is refused, both right after uploading and later in the list. */
const FAILURE_MESSAGES: Record<string, string> = {
  invalid_file: "This isn’t a valid PDF or DOCX file. Export your resume again and upload the new copy.",
  too_large: "This resume is too large. It can have up to 5 MB, 10 pages and 60,000 characters. Upload a shorter version.",
  encrypted: "This file is protected with a password. Save a copy without one and upload that.",
  no_text: "We couldn’t find enough text in this file. It may be a scan or a picture. Upload a version with selectable text.",
  extraction_failed: "We couldn’t read this file. Export your resume again as a PDF or DOCX and upload the new copy.",
  upload_missing: "This file is no longer available. Upload it again.",
};

/** Shown when Storage itself refuses an upload. Trying the same file again can't help. */
export const STORAGE_REFUSAL_MESSAGES = {
  "too-large": "This file is too large. Choose one that is 5 MB or smaller.",
  "wrong-type": "This type of file isn’t accepted. Choose a PDF or DOCX file.",
} as const;

export function getFailureMessage(code: string | null): string {
  return (code && FAILURE_MESSAGES[code]) || "We couldn’t use this file. Upload it again or choose another one.";
}
