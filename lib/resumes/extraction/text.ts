import { MAX_TEXT_LENGTH, MIN_LETTERS } from "./limits.ts";
import { DocumentError, type ExtractedText } from "./result.ts";

/** Removes what PostgreSQL can't store (NUL, broken characters) and what has no meaning as text. */
export function tidyText(raw: string): string {
  return raw
    .toWellFormed()
    .replace(/\r\n?|[\v\f\u2028\u2029]/g, "\n")
    .replace(/[^\P{Cc}\n\t]|[\u00AD\u200B\uFEFF]/gu, "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function finishText(raw: string, pageCount: number | null): ExtractedText {
  const text = tidyText(raw);
  // JavaScript counts some characters twice, so this is never looser than the database's own check.
  if (text.length > MAX_TEXT_LENGTH) throw new DocumentError("too_large");
  if ((text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < MIN_LETTERS) throw new DocumentError("no_text");
  // Bullets and separators on their own aren't words.
  const wordCount = text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  return { text, pageCount, wordCount };
}
