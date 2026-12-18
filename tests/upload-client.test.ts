import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { checkResume, uploadResume, type UploadOutcome } from "@/lib/resumes/upload-client";
import { callRoute, signIn, supabase } from "./support/app";
import { databaseTime, PUBLIC_KEY } from "./support/fake-supabase";
import { fixture, PDF_TYPE, pdfBytes, realPdf } from "./support/files";

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => createClient(supabase.url, PUBLIC_KEY, { auth: { persistSession: false } }),
}));

const user = supabase.addUser("ana@example.test");
const file = (bytes = realPdf(), name = "cv.pdf", type = PDF_TYPE) => new File([bytes], name, { type });
const ticketOf = (outcome: UploadOutcome) => (outcome.status === "error" ? outcome.ticket : undefined);
const done = { status: "done", resume: "ready" };
const ignoreStage = () => {};

let calls: string[];
/** Set to make our own API unreachable for paths that match. */
let offline: RegExp | null;

beforeEach(() => {
  signIn(user.cookie);
  calls = [];
  offline = null;
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (!path.startsWith("/api/")) return realFetch(input, init);
    calls.push(path);
    if (offline?.test(path)) throw new TypeError("Failed to fetch");
    return callRoute(init!.method!, path, init!.body ?? undefined);
  });
});

describe("uploadResume", () => {
  it("uploads, verifies and reads a file, reporting each stage", async () => {
    const stages: string[] = [];
    expect(await uploadResume(file(), undefined, (stage) => stages.push(stage))).toEqual(done);
    expect(stages).toEqual(["preparing", "uploading", "verifying"]);
    expect(supabase.rows).toMatchObject([{ status: "ready", user_id: user.id }]);
  });

  it("uploads a DOCX whose type the browser doesn't know", async () => {
    expect(await uploadResume(file(fixture("resume.docx"), "cv.docx", ""), undefined, ignoreStage)).toEqual(done);
  });

  it("refuses an oversized file before sending anything", async () => {
    const outcome = await uploadResume(file(pdfBytes(5 * 1024 * 1024 + 1)), undefined, ignoreStage);
    expect(outcome).toMatchObject({ status: "error", retryable: false });
    expect(calls).toEqual([]);
  });

  it("reports a disguised file without offering a retry", async () => {
    const outcome = await uploadResume(file(new Uint8Array(64)), undefined, ignoreStage);
    expect(outcome).toMatchObject({ status: "error", retryable: false });
    expect(ticketOf(outcome)).toBeUndefined();
    expect(supabase.objects.size).toBe(0);
  });

  it("retries a failed upload with the same resume", async () => {
    supabase.broken.add("upload");
    const failed = await uploadResume(file(), undefined, ignoreStage);
    expect(failed).toMatchObject({ status: "error", retryable: true, ticket: { resumeId: supabase.rows[0].id } });
    supabase.broken.clear();
    expect(await uploadResume(file(), ticketOf(failed), ignoreStage)).toEqual(done);
    expect(supabase.rows).toHaveLength(1);
  });

  it("recovers when the file arrived but the next request was lost", async () => {
    offline = /finalize/;
    const failed = await uploadResume(file(), undefined, ignoreStage);
    expect(failed).toMatchObject({ status: "error", retryable: true });
    offline = null;
    expect(await uploadResume(file(), ticketOf(failed), ignoreStage)).toEqual(done);
    expect(supabase.rows).toHaveLength(1);
  });

  it("starts again after Storage refuses the token", async () => {
    const row = supabase.addRow(user.id, { size_bytes: realPdf().length });
    const expired = { resumeId: row.id, path: row.storage_path, token: "expired" };
    const outcome = await uploadResume(file(), expired, ignoreStage);
    expect(outcome).toMatchObject({ status: "error", retryable: true });
    expect(ticketOf(outcome)).toBeUndefined();
    await vi.waitFor(() => expect(supabase.rows).toEqual([]));
  });

  it.each([
    ["size", () => { supabase.maxFileSize = 10; }, /too large.*5 MB/],
    ["type", () => { supabase.allowedMimeTypes = []; }, /type of file.*PDF or DOCX/],
  ])("gives the real reason when Storage refuses the file's %s, and offers no retry", async (_name, configure, message) => {
    configure();
    const outcome = await uploadResume(file(), undefined, ignoreStage);
    expect(outcome).toEqual({ status: "error", retryable: false, message: expect.stringMatching(message) });
    expect(supabase.objects.size).toBe(0);
    // The place is freed, because this upload can never be finished.
    await vi.waitFor(() => expect(supabase.rows).toEqual([]));
  });

  it("asks the candidate to log in when the session has ended", async () => {
    signIn(null);
    expect(await uploadResume(file(), undefined, ignoreStage)).toEqual({ status: "signed-out" });
  });
});

describe("checkResume", () => {
  const reading = (msAgo: number) => {
    const bytes = realPdf();
    const row = supabase.addRow(user.id, { status: "processing", size_bytes: bytes.length, updated_at: databaseTime(msAgo) });
    supabase.addObject(row.storage_path, bytes);
    return row;
  };

  it("finishes an interrupted resume, and asks to wait for one that is still being read", async () => {
    expect(await checkResume(reading(6 * 60_000).id)).toBeNull();
    expect(supabase.rows[0].status).toBe("ready");
    expect(await checkResume(reading(60_000).id)).toMatch(/Still being read/);
  });

  it("leaves refusals and removed resumes to the list, and reports other problems", async () => {
    const row = supabase.addRow(user.id, { status: "failed", failure_code: "no_text" });
    expect(await checkResume(row.id)).toBeNull();
    expect(await checkResume(crypto.randomUUID())).toBeNull();
    offline = /finalize/;
    expect(await checkResume(row.id)).toMatch(/Check your connection/);
  });
});
