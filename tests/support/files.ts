import { readFileSync } from "node:fs";
import { deflateRawSync, deflateSync } from "node:zlib";

export const PDF_TYPE = "application/pdf";
export const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** A genuine document from tests/fixtures. See the README there. */
export const fixture = (name: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(readFileSync(new URL(`../fixtures/${name}`, import.meta.url)));

/** A genuine PDF, padded to a size. Readers ignore spaces after the end. */
export function realPdf(size = 0): Uint8Array<ArrayBuffer> {
  const pdf = fixture("resume.pdf");
  const bytes = new Uint8Array(Math.max(size, pdf.length)).fill(0x20);
  bytes.set(pdf);
  return bytes;
}

/** Starts like a PDF, but holds nothing. Enough for checks that don't read the document. */
export function pdfBytes(size = 64): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size).fill(0x20);
  bytes.set(new TextEncoder().encode("%PDF-1.7\n"));
  return bytes;
}

export type ZipPart = {
  name: string;
  data?: string | Uint8Array;
  /** The size the archive claims the unpacked part has. */
  claimedSize?: number;
  encrypted?: boolean;
  /** Points at the data of the first part again, as overlapping zip bombs do. */
  reuseFirst?: boolean;
};

/** A real zip. Parts with data are compressed. Ordinary programs never write the malicious options. */
export function zipBytes(parts: (string | ZipPart)[]): Uint8Array<ArrayBuffer> {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  let first: { offset: number; size: number } | undefined;
  for (const part of parts) {
    const { name, data, claimedSize, encrypted, reuseFirst }: ZipPart = typeof part === "string" ? { name: part } : part;
    const raw = Buffer.from(data ?? "");
    const content = data === undefined ? raw : deflateRawSync(raw, { level: 9 });
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(encrypted ? 1 : 0, 8);
    entry.writeUInt16LE(data === undefined && !reuseFirst ? 0 : 8, 10);
    entry.writeUInt32LE(reuseFirst ? first!.size : content.length, 20);
    entry.writeUInt32LE(claimedSize ?? raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(reuseFirst ? first!.offset : offset, 42);
    central.push(entry, Buffer.from(name));
    if (reuseFirst) continue;
    first ??= { offset, size: content.length };
    local.push(header, Buffer.from(name), content);
    offset += 30 + name.length + content.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...local, directory, end]));
}

/** Has the parts of a Word document, but they are empty. */
export const docxBytes = () => zipBytes(["[Content_Types].xml", "word/document.xml"]);

const WORD = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"`;
export const wordXml = (body: string, before = "") => `<?xml version="1.0"?>${before}<w:document ${WORD}><w:body>${body}</w:body></w:document>`;
export const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
/** A minimal Word document with this main part, plus any other parts. */
export const docxWith = (document: string | Uint8Array, ...others: ZipPart[]) =>
  zipBytes(["[Content_Types].xml", { name: "word/document.xml", data: document }, ...others]);

/** A small PDF whose only page unpacks to many megabytes. */
export function pdfBomb(megabytes: number): Uint8Array<ArrayBuffer> {
  const content = deflateSync(Buffer.alloc(megabytes * 1024 * 1024, 0x20));
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]/Contents 4 0 R>>",
    Buffer.concat([Buffer.from(`<</Filter/FlateDecode/Length ${content.length}>>stream\n`), content, Buffer.from("\nendstream")]),
  ];
  const parts = [Buffer.from("%PDF-1.7\n")];
  const size = () => parts.reduce((sum, part) => sum + part.length, 0);
  const offsets = objects.map((object, index) => {
    const offset = size();
    parts.push(Buffer.from(`${index + 1} 0 obj\n`), Buffer.from(object), Buffer.from("\nendobj\n"));
    return offset;
  });
  const table = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  parts.push(Buffer.from(`xref\n0 5\n0000000000 65535 f \n${table}trailer<</Size 5/Root 1 0 R>>\nstartxref\n${size()}\n%%EOF`));
  return new Uint8Array(Buffer.concat(parts));
}
