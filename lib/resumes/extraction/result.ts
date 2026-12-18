/** Reasons to refuse a document. The resumes table allows only these values and "upload_missing". */
export type DocumentFailureCode = "invalid_file" | "too_large" | "encrypted" | "no_text" | "extraction_failed";

/** The message is only ever the code, so it can't carry anything from the document. */
export class DocumentError extends Error {
  readonly code: DocumentFailureCode;
  constructor(code: DocumentFailureCode) {
    super(code);
    this.code = code;
  }
}

/** A DOCX has no fixed pages, so its page count is null. */
export type ExtractedText = { text: string; pageCount: number | null; wordCount: number };
export type Extraction = ({ ok: true } & ExtractedText) | { ok: false; code: DocumentFailureCode };
