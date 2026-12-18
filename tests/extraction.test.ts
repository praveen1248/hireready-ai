import { Worker } from "node:worker_threads";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractText } from "@/lib/resumes/extraction/extract";
import { ISOLATED, runIsolated } from "@/lib/resumes/extraction/isolate";
import { MAX_MEMORY_BYTES, MAX_WAITING, MAX_WORKERS, MAX_XML_DEPTH, MAX_ZIP_ENTRIES } from "@/lib/resumes/extraction/limits";
import { takeSlot } from "@/lib/resumes/extraction/slots";
import { finishText, tidyText } from "@/lib/resumes/extraction/text";
import { docxBytes, docxWith, fixture, paragraph, pdfBomb, pdfBytes, realPdf, wordXml, zipBytes, type ZipPart } from "./support/files";

const MB = 1024 * 1024;
const SENTENCE = "Senior React Engineer at Example Corp";
const refused = (code: string) => ({ ok: false, code });

beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe("reading a PDF", () => {
  it("reads every page of a real one", async () => {
    const result = await extractText(realPdf(), "pdf");
    expect(result).toMatchObject({ ok: true, pageCount: 2 });
    expect(result).toHaveProperty("text", expect.stringMatching(/^Asha Example\nasha@example\.test · Zürich\n[^]*Reduced page load time by 40%[^]*PostgreSQL$/));
  });

  it.each([["ten-pages.pdf", 10], ["owner-password.pdf", 1]])("accepts %s", async (name, pageCount) => {
    expect(await extractText(fixture(name), "pdf")).toMatchObject({ ok: true, pageCount });
  });

  it.each([
    ["needs a password", fixture("encrypted.pdf"), "encrypted"],
    ["has 11 pages", fixture("eleven-pages.pdf"), "too_large"],
    ["has too much text", fixture("too-much-text.pdf"), "too_large"],
    ["is blank", fixture("blank.pdf"), "no_text"],
    ["has no content at all", pdfBytes(), "invalid_file"],
    ["is cut off near the start", realPdf().slice(0, 300), "invalid_file"],
  ])("refuses one that %s", async (_name, bytes, code) => {
    expect(await extractText(bytes, "pdf")).toEqual(refused(code));
  });
});

describe("reading a DOCX", () => {
  it("reads headers, text, tables and footers in order, without deleted text", async () => {
    expect(await extractText(fixture("resume.docx"), "docx")).toEqual({
      ok: true, pageCount: null, wordCount: 20,
      text: `asha@example.test · Zürich\n\nAsha Example\n${SENTENCE}\n2019 2024\nZürich\nReact\nPostgreSQL\nAdded later\n\nReferences on request`,
    });
  });

  it("reads text boxes once, and ignores moved text, tab stops and text outside Word's own elements", async () => {
    const box = `<w:r><mc:AlternateContent><mc:Choice>${paragraph("In a box")}</mc:Choice><mc:Fallback>${paragraph("In a box")}</mc:Fallback></mc:AlternateContent></w:r>`;
    const body = `<w:p><w:pPr><w:tabs><w:tab/></w:tabs></w:pPr>${box}</w:p><w:moveFrom>${paragraph("Moved")}</w:moveFrom><x:t xmlns:x="x">Other</x:t>`;
    const result = await extractText(docxWith(wordXml(`${body}${paragraph(`${SENTENCE} &amp; R&#68;`)}`)), "docx");
    expect(result).toHaveProperty("text", `In a box\n\n${SENTENCE} & RD`);
  });

  it("reads UTF-16", async () => {
    const xml = Buffer.from(`\uFEFF${wordXml(paragraph(SENTENCE))}`, "utf16le");
    expect(await extractText(docxWith(xml), "docx")).toHaveProperty("text", SENTENCE);
  });

  const good = wordXml(paragraph(SENTENCE));
  const spaces = (size: number) => wordXml(" ".repeat(size));
  const pictures = Array.from({ length: MAX_ZIP_ENTRIES }, (_, i): ZipPart => ({ name: `word/media/${i}.png` }));
  const copies = Array.from({ length: 50 }, (_, i): ZipPart => ({ name: `word/header${i}.xml`, claimedSize: good.length, reuseFirst: true }));
  it.each([
    ["is blank", fixture("blank.docx"), "no_text"],
    ["has empty parts", docxBytes(), "invalid_file"],
    ["is cut off", fixture("resume.docx").slice(0, -100), "invalid_file"],
    ["has damaged data", docxWith(good).fill(0xff, 80, 180), "invalid_file"],
    ["has broken XML", docxWith("<w:document><w:body>"), "invalid_file"],
    ["isn't valid UTF-8", docxWith(new Uint8Array([0x3c, 0xff, 0xff, 0x3e])), "invalid_file"],
    ["isn't a Word document", zipBytes(["[Content_Types].xml", "xl/workbook.xml"]), "invalid_file"],
    ["has macros", docxWith(good, { name: "word/vbaProject.bin" }), "invalid_file"],
    ["has an encrypted part", docxWith(good, { name: "word/header1.xml", data: good, encrypted: true }), "encrypted"],
    ["has two main parts", docxWith(good, { name: "word/document.xml", data: good }), "invalid_file"],
    ["has too many parts", docxWith(good, ...pictures), "too_large"],
    ["has a part that shrinks suspiciously well", docxWith(spaces(5 * MB)), "too_large"],
    ["has a part over 10 MB", docxWith(spaces(11 * MB)), "too_large"],
    ["claims a huge picture", docxWith(good, { name: "word/media/1.png", data: "x", claimedSize: 200 * MB }), "too_large"],
    ["hides a large part behind a small claimed size", docxWith(good, { name: "word/header1.xml", data: spaces(50 * MB), claimedSize: 100 }), "invalid_file"],
    ["uses the same data many times", zipBytes([{ name: "word/document.xml", data: good }, "[Content_Types].xml", ...copies]), "invalid_file"],
    ["defines its own entities", docxWith(wordXml(paragraph("&b;"), `<!DOCTYPE d [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]>`)), "invalid_file"],
    ["asks for an external file", docxWith(wordXml(paragraph("&f;"), `<!DOCTYPE d [<!ENTITY f SYSTEM "file:///etc/passwd">]>`)), "invalid_file"],
    ["is nested too deeply", docxWith(wordXml("<w:p>".repeat(MAX_XML_DEPTH) + "</w:p>".repeat(MAX_XML_DEPTH))), "too_large"],
    ["has too much text", docxWith(wordXml(paragraph("word ".repeat(12_001)))), "too_large"],
  ])("refuses one that %s", async (_name, bytes, code) => {
    expect(await extractText(bytes, "docx")).toEqual(refused(code));
  });
});

describe("tidying text", () => {
  it("removes what PostgreSQL can't store", () => {
    expect(tidyText("a\u0000b\uD800c\u0007\r\nd\u00A0 \t e\n\n\n\nf\u00AD")).toBe("ab\uFFFDc\nd e\n\nf");
  });

  it("accepts exactly 60,000 characters", () => {
    expect(finishText("a".repeat(60_000), 1).text).toHaveLength(60_000);
    expect(() => finishText("a".repeat(60_001), 1)).toThrow("too_large");
  });
});

describe("worker limits", () => {
  const run = async (name: string, timeoutMs = 10_000) => {
    const worker = new Worker(new URL(`./support/workers/${name}.mjs`, import.meta.url), ISOLATED);
    const result = await runIsolated(worker, { timeoutMs, maxMemoryBytes: MAX_MEMORY_BYTES }).catch((error: Error) => error.message);
    // A stopped thread has no id any more.
    expect(worker.threadId).toBe(-1);
    return result;
  };

  it("stops one that never finishes, while the server keeps answering", async () => {
    let ticks = 0;
    const timer = setInterval(() => ticks++, 20);
    expect(await run("loop", 1000)).toEqual({ status: "timeout" });
    clearInterval(timer);
    expect(ticks).toBeGreaterThan(10);
  });

  it("stops one that fills the heap", async () => expect(await run("heap")).toEqual({ status: "out-of-memory" }));

  it("stops one that fills memory outside the heap", async () => expect(await run("buffers")).toEqual({ status: "out-of-memory" }));

  it("stops a small PDF that unpacks to 600 MB", async () => {
    const bomb = pdfBomb(600);
    expect(bomb.length).toBeLessThan(MB);
    expect(await extractText(bomb, "pdf")).toEqual(refused("extraction_failed"));
    expect(console.warn).toHaveBeenCalledWith("Reading a resume was stopped:", "out-of-memory");
  });

  it("refuses a real document that takes too long", async () => {
    expect(await extractText(realPdf(), "pdf", { timeoutMs: 1, maxMemoryBytes: MAX_MEMORY_BYTES })).toEqual(refused("extraction_failed"));
    expect(console.warn).toHaveBeenCalledWith("Reading a resume was stopped:", "timeout");
  });

  it("treats a crash as the server's fault, without repeating what the worker said", async () => {
    const written = [vi.spyOn(process.stdout, "write"), vi.spyOn(process.stderr, "write")];
    expect(await run("crash")).toBe("The resume reader stopped unexpectedly.");
    expect(await run("silent")).toBe("The resume reader ended without an answer.");
    expect(JSON.stringify(written.map(({ mock }) => mock.calls))).not.toContain("Asha");
  });

  it("gives the worker no environment variables", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
    const result = await run("environment");
    vi.unstubAllEnvs();
    expect(result).toMatchObject({ status: "done" });
    expect(JSON.stringify(result)).not.toMatch(/SUPABASE/i);
  });
});

describe("worker slots", () => {
  const fill = () => Promise.all(Array.from({ length: MAX_WORKERS }, () => takeSlot(10)));

  it("lets two in, keeps the rest in order, and refuses when too many wait", async () => {
    const held = await fill();
    const order: number[] = [];
    const waiting = Array.from({ length: MAX_WAITING }, async (_, index) => {
      const release = await takeSlot();
      order.push(index);
      release!();
    });
    expect(await takeSlot()).toBeNull();
    expect(order).toEqual([]);
    held.forEach((release) => release!());
    await Promise.all(waiting);
    expect(order).toEqual(Array.from({ length: MAX_WAITING }, (_, index) => index));
  });

  it("gives up after a while, without losing a slot", async () => {
    const held = await fill();
    expect(await takeSlot(10)).toBeNull();
    held.forEach((release) => release!());
    const again = await fill();
    expect(again.every(Boolean)).toBe(true);
    again.forEach((release) => release!());
  });
});
