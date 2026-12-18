import { describe, expect, it } from "vitest";
import { checkFileDescription, MAX_RESUME_BYTES } from "@/lib/resumes/file-rules";
import { isEncryptedOfficeFile, matchesSignature } from "@/lib/resumes/file-signature";
import { DOCX_TYPE, docxBytes, fixture, PDF_TYPE, pdfBytes, zipBytes } from "./support/files";

const check = (values: object) => checkFileDescription({ filename: "cv.pdf", size: 100, mimeType: PDF_TYPE, ...values });

describe("checkFileDescription", () => {
  it.each([
    [{}, "pdf"],
    [{ filename: "My CV.final.PDF" }, "pdf"],
    [{ filename: "résumé.docx", mimeType: DOCX_TYPE }, "docx"],
    [{ filename: "cv.docx", mimeType: "" }, "docx"],
    [{ size: MAX_RESUME_BYTES }, "pdf"],
  ])("accepts %o", (values, extension) => expect(check(values)).toEqual({ ok: true, extension }));

  it.each([
    [{ filename: "cv.exe" }],
    [{ filename: "cv.pdf.exe" }],
    [{ filename: "cv" }],
    [{ filename: ".pdf" }],
    [{ filename: "cv.doc", mimeType: "application/msword" }],
    [{ filename: "cv.docx", mimeType: PDF_TYPE }],
    [{ mimeType: "text/html" }],
    [{ filename: "../cv.pdf" }],
    [{ filename: "a\\cv.pdf" }],
    [{ filename: "cv\u0000.pdf" }],
    [{ filename: `${"a".repeat(255)}.pdf` }],
    [{ size: 0 }],
    [{ size: -1 }],
    [{ size: 1.5 }],
    [{ size: NaN }],
    [{ size: MAX_RESUME_BYTES + 1 }],
  ])("refuses %o", (values) => expect(check(values).ok).toBe(false));
});

describe("matchesSignature", () => {
  it("accepts real files", () => {
    expect(matchesSignature(pdfBytes(), "pdf")).toBe(true);
    expect(matchesSignature(docxBytes(), "docx")).toBe(true);
    expect(matchesSignature(fixture("resume.docx"), "docx")).toBe(true);
  });

  it("tells a password-protected DOCX from an old or broken Office file", () => {
    const bytes = fixture("encrypted.docx");
    expect(isEncryptedOfficeFile(bytes)).toBe(true);
    expect(isEncryptedOfficeFile(bytes.slice(0, 512))).toBe(false);
    expect(isEncryptedOfficeFile(docxBytes())).toBe(false);
  });

  it("refuses files of the other type", () => {
    expect(matchesSignature(docxBytes(), "pdf")).toBe(false);
    expect(matchesSignature(pdfBytes(), "docx")).toBe(false);
  });

  it.each([
    ["a plain zip", zipBytes(["photo.jpg"])],
    ["a spreadsheet", zipBytes(["[Content_Types].xml", "xl/workbook.xml"])],
    ["a macro-enabled document", zipBytes(["[Content_Types].xml", "word/document.xml", "word/vbaProject.bin"])],
    ["a truncated document", docxBytes().slice(0, -30)],
    ["only a zip header", new TextEncoder().encode("PK\x03\x04")],
    ["an empty file", new Uint8Array()],
  ])("refuses %s as DOCX", (_name, bytes) => expect(matchesSignature(bytes, "docx")).toBe(false));

  it("survives a central directory that points outside the file", () => {
    const bytes = docxBytes();
    new DataView(bytes.buffer).setUint32(bytes.length - 6, 0xfffffff0, true);
    expect(matchesSignature(bytes, "docx")).toBe(false);
  });
});
