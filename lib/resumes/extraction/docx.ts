import { SaxesParser } from "saxes";
import { fromBufferPromise, type Entry, type ZipFile } from "yauzl";
import {
  MAX_COMPRESSION_RATIO, MAX_RAW_TEXT_LENGTH, MAX_XML_DEPTH, MAX_XML_ELEMENTS, MAX_XML_PART_BYTES, MAX_XML_TOTAL_BYTES,
  MAX_ZIP_ENTRIES, MAX_ZIP_TOTAL_BYTES, RATIO_EXEMPT_BYTES,
} from "./limits.ts";
import { DocumentError, type ExtractedText } from "./result.ts";
import { finishText } from "./text.ts";

const MAIN_PART = "word/document.xml";
/** In reading order. Contact details are often in a header, and the main text comes between them. */
const TEXT_PARTS = [/^word\/header\d*\.xml$/, /^word\/document\.xml$/, /^word\/(foot|end)notes\.xml$/, /^word\/footer\d*\.xml$/];

/** Unpacks only the parts that hold text, in memory. Nothing is written to disk. */
export async function readDocx(bytes: Uint8Array): Promise<ExtractedText> {
  const zip = await openZip(bytes);
  const parts = await findTextParts(zip, bytes.length);
  let unpacked = 0;
  // The same header is often stored several times, for first, odd and even pages.
  const texts = new Set<string>();
  let length = 0;
  for (const part of parts) {
    const content = await unpack(zip, part, MAX_XML_TOTAL_BYTES - unpacked);
    unpacked += content.length;
    const text = readWordXml(decodeXml(content), MAX_RAW_TEXT_LENGTH - length);
    length += text.length;
    texts.add(text);
  }
  return finishText([...texts].join("\n\n"), null);
}

async function openZip(bytes: Uint8Array): Promise<ZipFile> {
  try {
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // yauzl then stops with an error if a part is larger than the archive says.
    return await fromBufferPromise(buffer, { lazyEntries: true, validateEntrySizes: true });
  } catch {
    throw new DocumentError("invalid_file");
  }
}

/** Checks the whole directory before anything is unpacked. */
async function findTextParts(zip: ZipFile, fileSize: number): Promise<Entry[]> {
  if (zip.entryCount > MAX_ZIP_ENTRIES) throw new DocumentError("too_large");
  const entries = new Map<string, Entry>();
  let compressed = 0;
  let uncompressed = 0;
  try {
    for await (const entry of zip.eachEntry()) {
      if (entry.isEncrypted()) throw new DocumentError("encrypted");
      // Two parts with one name could show different content to different programs.
      if (entries.has(entry.fileName)) throw new DocumentError("invalid_file");
      entries.set(entry.fileName, entry);
      compressed += entry.compressedSize;
      uncompressed += entry.uncompressedSize;
      // More compressed data than the file holds means entries overlap, which only a crafted archive does.
      if (compressed > fileSize) throw new DocumentError("invalid_file");
      if (uncompressed > MAX_ZIP_TOTAL_BYTES) throw new DocumentError("too_large");
    }
  } catch (error) {
    throw error instanceof DocumentError ? error : new DocumentError("invalid_file");
  }
  if (!entries.has("[Content_Types].xml") || !entries.has(MAIN_PART) || entries.has("word/vbaProject.bin")) {
    throw new DocumentError("invalid_file");
  }

  const parts = TEXT_PARTS.flatMap((pattern) => [...entries.values()].filter(({ fileName }) => pattern.test(fileName)));
  let total = 0;
  for (const { uncompressedSize, compressedSize } of parts) {
    total += uncompressedSize;
    if (uncompressedSize > MAX_XML_PART_BYTES || total > MAX_XML_TOTAL_BYTES) throw new DocumentError("too_large");
    if (uncompressedSize > RATIO_EXEMPT_BYTES && uncompressedSize > compressedSize * MAX_COMPRESSION_RATIO) {
      throw new DocumentError("too_large");
    }
  }
  return parts;
}

/** Counts the real bytes as well, so the limits don't depend on the sizes the archive claims. */
async function unpack(zip: ZipFile, entry: Entry, remaining: number): Promise<Buffer> {
  const limit = Math.min(MAX_XML_PART_BYTES, remaining);
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of await zip.openReadStreamPromise(entry)) {
      size += chunk.length;
      if (size > limit) throw new DocumentError("too_large");
      chunks.push(chunk);
    }
  } catch (error) {
    throw error instanceof DocumentError ? error : new DocumentError("invalid_file");
  }
  return Buffer.concat(chunks, size);
}

function decodeXml(content: Buffer): string {
  const encoding = content[0] === 0xff && content[1] === 0xfe ? "utf-16le" : content[0] === 0xfe && content[1] === 0xff ? "utf-16be" : "utf-8";
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(content);
  } catch {
    throw new DocumentError("invalid_file");
  }
}

const PREFIXES: Record<string, string> = {
  "http://schemas.openxmlformats.org/wordprocessingml/2006/main": "w:",
  "http://purl.oclc.org/ooxml/wordprocessingml/main": "w:",
  "http://schemas.openxmlformats.org/markup-compatibility/2006": "mc:",
};
/** A second copy for old programs, and text removed or moved away with Track Changes. */
const SKIPPED = new Set(["mc:Fallback", "w:del", "w:moveFrom"]);
const IN_RUN: Record<string, string> = { "w:tab": "\t", "w:br": "\n", "w:cr": "\n", "w:noBreakHyphen": "-" };

/** saxes never loads anything external and has no custom entities. Word never writes a DOCTYPE, so it is refused. */
export function readWordXml(xml: string, maxLength: number): string {
  const parser = new SaxesParser({ xmlns: true, position: false });
  const path: string[] = [];
  let text = "";
  let skipped = 0;
  let elements = 0;

  const add = (value: string) => {
    if (skipped > 0) return;
    text += value;
    if (text.length > maxLength) throw new DocumentError("too_large");
  };
  const addContent = (value: string) => {
    if (path.at(-1) === "w:t") add(value);
  };
  parser.on("doctype", () => { throw new DocumentError("invalid_file"); });
  parser.on("text", addContent);
  parser.on("cdata", addContent);
  parser.on("opentag", ({ uri, local }) => {
    const name = `${PREFIXES[uri] ?? "other:"}${local}`;
    // Outside a run, w:tab describes a tab stop and isn't text.
    if (name in IN_RUN && path.at(-1) === "w:r") add(IN_RUN[name]);
    path.push(name);
    if (SKIPPED.has(name)) skipped++;
    if (path.length > MAX_XML_DEPTH || ++elements > MAX_XML_ELEMENTS) throw new DocumentError("too_large");
  });
  parser.on("closetag", () => {
    const name = path.pop()!;
    if (SKIPPED.has(name)) skipped--;
    if (name === "w:p") add("\n");
  });

  try {
    parser.write(xml).close();
  } catch (error) {
    throw error instanceof DocumentError ? error : new DocumentError("invalid_file");
  }
  return text;
}
