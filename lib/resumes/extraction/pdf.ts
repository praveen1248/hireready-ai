import { getDocumentProxy } from "unpdf";
import { MAX_PAGES, MAX_RAW_TEXT_LENGTH } from "./limits.ts";
import { DocumentError, type ExtractedText } from "./result.ts";
import { finishText } from "./text.ts";

export async function readPdf(bytes: Uint8Array): Promise<ExtractedText> {
  const document = await getDocumentProxy(bytes, {
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  }).catch((error: unknown) => {
    const name = error instanceof Error ? error.name : "";
    if (name === "PasswordException") throw new DocumentError("encrypted");
    throw new DocumentError(name === "InvalidPDFException" ? "invalid_file" : "extraction_failed");
  });
  if (document.numPages > MAX_PAGES) throw new DocumentError("too_large");

  let raw = "";
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const { items } = await page.getTextContent();
    for (const item of items) {
      if (!("str" in item)) continue;
      raw += item.hasEOL ? `${item.str}\n` : item.str;
      if (raw.length > MAX_RAW_TEXT_LENGTH) throw new DocumentError("too_large");
    }
    raw += "\n\n";
    page.cleanup();
  }
  return finishText(raw, document.numPages);
}
