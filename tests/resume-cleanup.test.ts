import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, maxDuration } from "@/app/api/cron/resume-cleanup/route";
import { cleanUpResumeStorage, FOLDERS_PER_BATCH, MAX_FOLDERS_PER_USER, RUN_BUDGET_MS } from "@/lib/resumes/cleanup";
import { MAX_PATHS_PER_REQUEST, removeFiles } from "@/lib/resumes/privileged";
import { supabase } from "./support/app";
import { PDF_TYPE, pdfBytes } from "./support/files";

const SECRET = "a-long-enough-cron-secret";
const user = supabase.addUser("ana@example.test");
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000);
const run = (authorization?: string) =>
  GET(new Request("http://localhost/api/cron/resume-cleanup", { headers: authorization ? { authorization } : {} }));

function addFile(path: string, hours = 4) {
  supabase.addObject(path, pdfBytes(), PDF_TYPE, hoursAgo(hours));
  return path;
}
/** Files left behind by a user, oldest rule satisfied, with no rows. */
const addOrphans = (count: number, userId: string = randomUUID()) =>
  Array.from({ length: count }, () => addFile(`${userId}/${randomUUID()}/original.pdf`));

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SECRET);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("cleanup endpoint", () => {
  it.each([[undefined], ["Bearer wrong"], [SECRET], ["Bearer "]])("refuses the authorization %s", async (authorization) => {
    expect((await run(authorization)).status).toBe(401);
    expect(supabase.secretRequests).toEqual([]);
  });

  it.each(["", "short"])("refuses everyone when the configured secret is %o", async (secret) => {
    vi.stubEnv("CRON_SECRET", secret);
    expect((await run(`Bearer ${secret}`)).status).toBe(401);
  });

  it("answers 500 when something failed, so the scheduler can raise it", async () => {
    addOrphans(1);
    supabase.broken.add("remove");
    const response = await run(`Bearer ${SECRET}`);
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ failures: 1, orphanedFiles: 0 });
  });

  it("answers 200 when it only ran out of allowance", async () => {
    addOrphans(MAX_FOLDERS_PER_USER + 1);
    const response = await run(`Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ failures: 0, complete: false });
  });
});

describe("what cleanup removes", () => {
  it("removes only abandoned uploads and orphaned files older than 3 hours", async () => {
    const add = (status: string, hours: number) => {
      const failure_code = status === "failed" ? "invalid_file" : null;
      const row = supabase.addRow(user.id, { status, failure_code, created_at: hoursAgo(hours).toISOString() });
      addFile(row.storage_path, hours);
      return row;
    };
    const verified = add("processing", 50);
    const recent = add("pending_upload", 2.9);
    add("pending_upload", 3.1);
    const failed = add("failed", 4);
    addOrphans(1);
    const recentOrphan = addFile(`${user.id}/${randomUUID()}/original.pdf`, 1);

    expect(await cleanUpResumeStorage()).toEqual({ abandonedUploads: 1, orphanedFiles: 2, failures: 0, skippedFolders: 0, complete: true });
    expect(supabase.rows).toEqual([verified, recent, failed]);
    expect([...supabase.objects.keys()]).toEqual([verified.storage_path, recent.storage_path, recentOrphan]);
  });

  it("doesn't count an abandoned upload that never sent a file as a failure", async () => {
    supabase.addRow(user.id, { created_at: hoursAgo(4).toISOString() });
    expect(await cleanUpResumeStorage()).toMatchObject({ abandonedUploads: 1, failures: 0 });
  });

  it("still removes orphans when abandoned rows can't be deleted", async () => {
    supabase.addRow(user.id, { created_at: hoursAgo(4).toISOString() });
    supabase.broken.add("delete");
    addOrphans(1);
    expect(await cleanUpResumeStorage()).toMatchObject({ abandonedUploads: 0, orphanedFiles: 1, failures: 1 });
  });
});

describe("cleanup limits", () => {
  it("removes files in small batches", async () => {
    addOrphans(FOLDERS_PER_BATCH * 2 + 5);
    expect(await cleanUpResumeStorage()).toMatchObject({ orphanedFiles: 25, complete: true });
    expect(supabase.deleteRequests).toEqual([10, 10, 5]);
  });

  it("limits the work for one user, still cleans the others, and finishes later", async () => {
    addOrphans(MAX_FOLDERS_PER_USER + 20);
    const others = [...addOrphans(1), ...addOrphans(1)];
    expect(await cleanUpResumeStorage()).toMatchObject({ orphanedFiles: MAX_FOLDERS_PER_USER + 2, complete: false, failures: 0 });
    expect(others.some((path) => supabase.objects.has(path))).toBe(false);

    expect(await cleanUpResumeStorage()).toMatchObject({ orphanedFiles: 20, complete: true });
    expect(supabase.objects.size).toBe(0);
  });

  it("stops before the time limit and keeps what it has done", async () => {
    addOrphans(50);
    const realNow = Date.now;
    let skipped = 0;
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + skipped);
    // Time runs out while the third batch is being deleted.
    supabase.before.remove = () => { if (supabase.deleteRequests.length === 2) skipped = RUN_BUDGET_MS; };

    expect(await cleanUpResumeStorage()).toMatchObject({ orphanedFiles: 30, failures: 0, complete: false });
    expect(supabase.objects.size).toBe(20);
    expect(supabase.deleteRequests).toHaveLength(3);

    supabase.before = {};
    expect(await cleanUpResumeStorage()).toMatchObject({ orphanedFiles: 20, complete: true });
  });

  it("starts with a different user from run to run", async () => {
    const users = Array.from({ length: 8 }, () => addOrphans(1)[0].split("/")[0]);
    supabase.broken.add("remove");
    const firstVisited = new Set<string>();
    for (let i = 0; i < 12; i++) {
      supabase.listed = [];
      await cleanUpResumeStorage();
      // The root of the bucket is listed first.
      expect(supabase.listed[0]).toBe("");
      firstVisited.add(supabase.listed[1]);
    }
    expect(firstVisited.size).toBeGreaterThan(1);
    expect([...firstVisited].every((id) => users.includes(id))).toBe(true);
  });

  it.each([
    ["the database", /^GET \/rest/],
    ["Storage", /^DELETE \/storage/],
  ])("gives up quickly, without retrying, when %s stops answering", async (_name, requests) => {
    addOrphans(1);
    supabase.unresponsive = requests;
    const limits: number[] = [];
    const realTimeout = AbortSignal.timeout;
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      limits.push(ms);
      return realTimeout.call(AbortSignal, 100);
    });
    expect(await cleanUpResumeStorage()).toMatchObject({ orphanedFiles: 0, failures: 1 });
    expect(supabase.secretRequests.filter((request) => requests.test(request))).toHaveLength(1);
    // The real limit, which leaves room between RUN_BUDGET_MS and the route's maxDuration.
    expect(RUN_BUDGET_MS + Math.max(...limits)).toBeLessThan(maxDuration * 1000);
  });

  it("carries on after one batch fails", async () => {
    addOrphans(FOLDERS_PER_BATCH * 3);
    supabase.before.remove = () => {
      if (supabase.deleteRequests.length === 0) supabase.broken.add("remove");
      else supabase.broken.delete("remove");
      supabase.deleteRequests.push(0);
    };
    expect(await cleanUpResumeStorage()).toMatchObject({ orphanedFiles: 20, failures: 10 });
    expect(supabase.objects.size).toBe(10);
  });
});

describe("unexpected folders", () => {
  it("skips and logs them without failing, and never deletes them", async () => {
    const unexpected = [
      addFile("deleted-user/some-resume/original.pdf"),
      addFile("loose.pdf"),
      addFile(`${user.id}/not-an-id/original.pdf`),
      addFile(`${user.id.toUpperCase()}/${randomUUID()}/original.pdf`),
    ];
    const [orphan] = addOrphans(1, user.id);

    const response = await run(`Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ orphanedFiles: 1, failures: 0, skippedFolders: 4, complete: true });
    expect([...supabase.objects.keys()]).toEqual(unexpected);
    expect(supabase.objects.has(orphan)).toBe(false);
    expect(console.warn).toHaveBeenCalledOnce();
    expect(String(vi.mocked(console.warn).mock.calls[0])).not.toContain("deleted-user");
  });
});

describe("removeFiles", () => {
  it("sends at most 500 paths per request", async () => {
    const paths = addOrphans(1201);
    const result = await removeFiles(paths);
    expect(supabase.deleteRequests).toEqual([500, 500, 201]);
    expect(Math.max(...supabase.deleteRequests)).toBe(MAX_PATHS_PER_REQUEST);
    expect(result).toEqual({ removed: paths, missing: [], failed: [] });
  });

  it("sends nothing for an empty list", async () => {
    expect(await removeFiles([])).toEqual({ removed: [], missing: [], failed: [] });
    expect(supabase.deleteRequests).toEqual([]);
  });

  it("reports files that Storage didn't confirm", async () => {
    const [kept, removed] = addOrphans(2);
    supabase.undeletable.add(kept);
    expect(await removeFiles([kept, removed, "gone.pdf"])).toEqual({ removed: [removed], missing: [kept, "gone.pdf"], failed: [] });
  });

  it("carries on with the next request after one fails", async () => {
    const paths = addOrphans(600);
    let requests = 0;
    supabase.before.remove = () => {
      if (++requests === 1) supabase.broken.add("remove");
      else supabase.broken.delete("remove");
    };
    const result = await removeFiles(paths);
    expect([result.failed, result.removed]).toEqual([paths.slice(0, 500), paths.slice(500)]);
  });

  it("makes cleanup report files that are still there", async () => {
    const [kept] = addOrphans(3);
    supabase.undeletable.add(kept);
    expect(await cleanUpResumeStorage()).toMatchObject({ orphanedFiles: 2, failures: 1 });
    expect([...supabase.objects.keys()]).toEqual([kept]);
  });
});
