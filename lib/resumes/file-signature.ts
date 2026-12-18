import type { ResumeExtension } from "./file-rules";

const EOCD_SIGNATURE = 0x06054b50;
const EOCD_LENGTH = 22;
const MAX_ZIP_COMMENT = 0xffff;
const CENTRAL_ENTRY_SIGNATURE = 0x02014b50;
const CENTRAL_ENTRY_LENGTH = 46;
/** Far more than Word writes; stops a crafted archive from keeping the server busy. */
const MAX_ZIP_ENTRIES = 5_000;

/** Whether the bytes really are the claimed type. Nothing is decompressed or parsed further. */
export function matchesSignature(bytes: Uint8Array, extension: ResumeExtension): boolean {
  if (extension === "pdf") return startsWith(bytes, "%PDF-");
  const names = startsWith(bytes, "PK\x03\x04") ? readZipEntryNames(bytes) : null;
  return (
    names !== null &&
    names.has("[Content_Types].xml") &&
    names.has("word/document.xml") &&
    // A macro-enabled document (.docm) renamed to .docx.
    !names.has("word/vbaProject.bin")
  );
}

/** Word stores a password-protected .docx in its older container format, with the real file inside under this name. */
export function isEncryptedOfficeFile(bytes: Uint8Array): boolean {
  return startsWith(bytes, "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1") && Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes("EncryptedPackage", 0, "utf16le");
}

function startsWith(bytes: Uint8Array, text: string): boolean {
  return bytes.length >= text.length && Array.from(text).every((char, index) => bytes[index] === char.charCodeAt(0));
}

/** Reads the names in a zip's central directory, or null if the archive is malformed. */
function readZipEntryNames(bytes: Uint8Array): Set<string> | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const earliest = Math.max(0, bytes.length - EOCD_LENGTH - MAX_ZIP_COMMENT);

  for (let end = bytes.length - EOCD_LENGTH; end >= earliest; end--) {
    if (view.getUint32(end, true) !== EOCD_SIGNATURE) continue;
    const count = view.getUint16(end + 10, true);
    let offset = view.getUint32(end + 16, true);
    if (count > MAX_ZIP_ENTRIES) return null;

    const names = new Set<string>();
    const decoder = new TextDecoder();
    for (let entry = 0; entry < count; entry++) {
      if (offset + CENTRAL_ENTRY_LENGTH > end || view.getUint32(offset, true) !== CENTRAL_ENTRY_SIGNATURE) return null;
      const nameLength = view.getUint16(offset + 28, true);
      const nameEnd = offset + CENTRAL_ENTRY_LENGTH + nameLength;
      if (nameEnd > end) return null;
      names.add(decoder.decode(bytes.subarray(offset + CENTRAL_ENTRY_LENGTH, nameEnd)));
      offset = nameEnd + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    }
    return names;
  }
  return null;
}
