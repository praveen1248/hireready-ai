import { describe, expect, it, vi } from "vitest";
import { MAX_RESUME_BYTES } from "@/lib/resumes/file-rules";
import { callRoute, errorCode, signIn, supabase } from "./support/app";
import { PUBLIC_KEY, SECRET_KEY } from "./support/fake-supabase";
import { DOCX_TYPE, fixture, PDF_TYPE, pdfBytes, realPdf } from "./support/files";

const ana = supabase.addUser("ana@example.test");
const ben = supabase.addUser("ben@example.test");
const description = { filename: "cv.pdf", size: 64, mimeType: PDF_TYPE };
const HOUR = 60 * 60 * 1000;

const create = (body: unknown = description, headers?: Record<string, string>) => callRoute("POST", "/api/resumes", body, headers);
const finalize = (id: string, body?: unknown) => callRoute("POST", `/api/resumes/${id}/finalize`, body);
const remove = (id: string) => callRoute("DELETE", `/api/resumes/${id}`);
const find = (id: string) => supabase.rows.find((row) => row.id === id);

type UploadedOptions = { mimeType?: string; file_ext?: string; size_bytes?: number };

/** A pending row of Ana's whose file has arrived. */
function uploaded(bytes: Uint8Array = realPdf(), { mimeType = PDF_TYPE, ...row }: UploadedOptions = {}) {
  const resume = supabase.addRow(ana.id, { size_bytes: bytes.length, ...row });
  supabase.addObject(resume.storage_path, bytes, mimeType);
  return resume;
}

describe("authentication", () => {
  it("refuses every endpoint when signed out, and changes nothing", async () => {
    const resume = uploaded();
    for (const response of [await create(), await finalize(resume.id), await remove(resume.id)]) {
      expect(response.status).toBe(401);
      expect(await errorCode(response)).toBe("signed_out");
    }
    expect(supabase.rows).toEqual([resume]);
    expect(resume.status).toBe("pending_upload");
    expect(supabase.secretRequests).toEqual([]);
  });

  it("refuses a forged session that Supabase doesn't recognise", async () => {
    const session = JSON.parse(Buffer.from(ana.cookie.value.slice("base64-".length), "base64url").toString());
    session.access_token = session.access_token.replace(/[^.]+$/, "Zm9yZ2Vk");
    signIn({ ...ana.cookie, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}` });
    expect((await create()).status).toBe(401);
    expect(supabase.rows).toEqual([]);
  });

  it("refuses requests started by another site", async () => {
    signIn(ana.cookie);
    expect((await create(description, { "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect(supabase.rows).toEqual([]);
    expect((await create(description, { "Sec-Fetch-Site": "same-origin" })).status).toBe(201);
  });
});

describe("ownership", () => {
  it("ignores a user id, path or status sent by the client", async () => {
    signIn(ana.cookie);
    const forged = { user_id: ben.id, userId: ben.id, path: `${ben.id}/x/original.pdf`, status: "ready" };
    const response = await create({ ...description, ...forged });
    expect(response.status).toBe(201);
    const ticket = await response.json();
    expect(supabase.rows).toMatchObject([{ user_id: ana.id, status: "pending_upload" }]);
    expect(ticket.path).toBe(`${ana.id}/${ticket.resumeId}/original.pdf`);
  });

  it("treats another candidate's resume as missing", async () => {
    const resume = uploaded();
    signIn(ben.cookie);
    expect((await finalize(resume.id)).status).toBe(404);
    expect((await remove(resume.id)).status).toBe(404);
    expect(find(resume.id)?.status).toBe("pending_upload");
    expect(supabase.objects.size).toBe(1);
    expect(supabase.secretRequests).toEqual([]);
  });

  it.each(["not-a-uuid", "..%2F..", "1,status.eq.ready"])("answers 404 for the id %s", async (id) => {
    signIn(ana.cookie);
    expect((await finalize(id)).status).toBe(404);
  });
});

describe("starting an upload", () => {
  it.each([
    ["a wrong extension", { filename: "cv.exe" }],
    ["a wrong MIME type", { mimeType: "text/html" }],
    ["an oversized file", { size: MAX_RESUME_BYTES + 1 }],
    ["an empty file", { size: 0 }],
  ])("refuses %s without creating a row", async (_name, change) => {
    signIn(ana.cookie);
    expect((await create({ ...description, ...change })).status).toBe(422);
    expect(supabase.rows).toEqual([]);
  });

  it.each([["not json"], [null], [{}], [{ ...description, size: "64" }]])("refuses the body %o", async (body) => {
    signIn(ana.cookie);
    expect((await create(body)).status).toBe(400);
  });

  it("removes the row when no upload URL can be issued", async () => {
    signIn(ana.cookie);
    supabase.broken.add("sign");
    expect((await create()).status).toBe(503);
    expect(supabase.rows).toEqual([]);
  });

  it("enforces the limit, but frees places held by abandoned uploads", async () => {
    signIn(ana.cookie);
    for (let i = 0; i < 9; i++) supabase.addRow(ana.id, { status: "processing" });
    const pending = supabase.addRow(ana.id);
    const limited = await create();
    expect([limited.status, await errorCode(limited)]).toEqual([409, "limit_reached"]);

    pending.created_at = new Date(Date.now() - 4 * HOUR).toISOString();
    expect((await create()).status).toBe(201);
    expect(find(pending.id)).toBeUndefined();
  });

  it.each([["missing", ""], ["the public key", PUBLIC_KEY]])("starts nothing when the secret key is %s", async (_name, key) => {
    vi.stubEnv("SUPABASE_SECRET_KEY", key);
    signIn(ana.cookie);
    const response = await create();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("SUPABASE");
    expect(supabase.rows).toEqual([]);
  });

  it("never returns the secret key", async () => {
    signIn(ana.cookie);
    expect(await (await create()).text()).not.toContain(SECRET_KEY);
  });
});

describe("finalizing an upload", () => {
  it.each([
    ["PDF", realPdf(), {}, 2],
    ["DOCX", fixture("resume.docx"), { file_ext: "docx", mimeType: DOCX_TYPE }, null],
    ["PDF of exactly 5 MB", realPdf(MAX_RESUME_BYTES), {}, 2],
  ])("verifies and reads a %s straight away", async (_name, bytes, options, pages) => {
    signIn(ana.cookie);
    const resume = uploaded(bytes, options);
    const response = await finalize(resume.id, { status: "failed", size: 1, userId: ben.id });
    expect([response.status, await response.json()]).toEqual([200, { status: "ready" }]);
    expect(find(resume.id)).toMatchObject({ status: "ready", failure_code: null, user_id: ana.id, page_count: pages });
    expect(find(resume.id)?.extracted_text).toContain("Senior React Engineer at Example Corp");
    expect(supabase.objects.size).toBe(1);
  });

  it.each([
    ["is another type", new TextEncoder().encode("<script>alert(1)</script>"), {}, "invalid_file"],
    ["is a PDF named .docx", pdfBytes(), { file_ext: "docx", mimeType: DOCX_TYPE }, "invalid_file"],
    ["was stored with another MIME type", pdfBytes(), { mimeType: "text/html" }, "invalid_file"],
    ["isn't the declared size", pdfBytes(), { size_bytes: 63 }, "invalid_file"],
    ["only starts like a PDF", pdfBytes(), {}, "invalid_file"],
    ["is a password-protected PDF", fixture("encrypted.pdf"), {}, "encrypted"],
    ["is a password-protected DOCX", fixture("encrypted.docx"), { file_ext: "docx", mimeType: DOCX_TYPE }, "encrypted"],
    ["has no text", fixture("blank.pdf"), {}, "no_text"],
    ["has 11 pages", fixture("eleven-pages.pdf"), {}, "too_large"],
    ["is too large", pdfBytes(MAX_RESUME_BYTES + 1), { size_bytes: 100 }, "too_large"],
  ])("rejects and removes a file that %s", async (_name, bytes, options, code) => {
    signIn(ana.cookie);
    const resume = uploaded(bytes, options);
    const response = await finalize(resume.id);
    expect([response.status, await errorCode(response)]).toEqual([422, "rejected"]);
    expect(find(resume.id)).toMatchObject({ status: "failed", failure_code: code });
    expect(supabase.objects.size).toBe(0);
  });

  it("keeps the row pending when the file hasn't arrived, so it can be retried", async () => {
    signIn(ana.cookie);
    const resume = supabase.addRow(ana.id, { size_bytes: 64 });
    const response = await finalize(resume.id);
    expect([response.status, await errorCode(response)]).toEqual([409, "upload_missing"]);
    expect(find(resume.id)?.status).toBe("pending_upload");

    const bytes = realPdf();
    resume.size_bytes = bytes.length;
    supabase.addObject(resume.storage_path, bytes);
    expect((await finalize(resume.id)).status).toBe(200);
  });

  it.each(["info", "download", "update"] as const)("can be repeated after %s fails", async (operation) => {
    signIn(ana.cookie);
    const resume = uploaded();
    supabase.broken.add(operation);
    expect((await finalize(resume.id)).status).toBe(503);
    expect(find(resume.id)?.status).toBe("pending_upload");
    expect(supabase.objects.size).toBe(1);
    supabase.broken.clear();
    expect((await finalize(resume.id)).status).toBe(200);
  });

  it("gives duplicate requests the same answer", async () => {
    signIn(ana.cookie);
    const good = uploaded();
    const bad = uploaded(new Uint8Array(64));
    const answers = await Promise.all([good, good, good, bad, bad, bad].map(async ({ id }) => (await finalize(id)).status));
    expect(answers).toEqual([200, 200, 200, 422, 422, 422]);
    expect((await finalize(good.id)).status).toBe(200);
    expect((await finalize(bad.id)).status).toBe(422);
  });

  it("answers 404 if the resume is deleted while it is being checked", async () => {
    signIn(ana.cookie);
    const resume = uploaded();
    supabase.before.update = () => { supabase.rows = []; };
    expect((await finalize(resume.id)).status).toBe(404);
  });

  it("still rejects a file that can't be removed straight away", async () => {
    signIn(ana.cookie);
    const resume = uploaded(new Uint8Array(64));
    supabase.broken.add("remove");
    expect((await finalize(resume.id)).status).toBe(422);
    expect(find(resume.id)?.status).toBe("failed");
    expect(supabase.objects.size).toBe(1);
  });

  it("notices when Storage doesn't confirm removing a rejected file", async () => {
    signIn(ana.cookie);
    const resume = uploaded(new Uint8Array(64));
    supabase.undeletable.add(resume.storage_path);
    expect((await finalize(resume.id)).status).toBe(422);
    expect(console.error).toHaveBeenCalledWith("Storage didn't confirm removing a resume file.");
  });
});

describe("removing a resume", () => {
  it("deletes the row and the file", async () => {
    signIn(ana.cookie);
    const resume = uploaded();
    expect((await remove(resume.id)).status).toBe(200);
    expect([supabase.rows.length, supabase.objects.size]).toEqual([0, 0]);
    expect((await remove(resume.id)).status).toBe(404);
  });

  it("succeeds when only the file can't be removed, leaving it to the cleanup job", async () => {
    signIn(ana.cookie);
    const resume = uploaded();
    supabase.broken.add("remove");
    expect((await remove(resume.id)).status).toBe(200);
    expect([supabase.rows.length, supabase.objects.size]).toEqual([0, 1]);
  });
});
