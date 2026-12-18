import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MAX_PAGES, MAX_TEXT_LENGTH } from "@/lib/resumes/extraction/limits";
import { tidyText } from "@/lib/resumes/extraction/text";
import { createDatabase } from "./support/database";
import { allowsTransition } from "./support/fake-supabase";

/** Runs against the real migrations, not against the stand-in used by the other tests. */
let db: PGlite;
let userId: string;

beforeAll(async () => { db = await createDatabase(); }, 60_000);
afterAll(() => db.close());
beforeEach(async () => {
  const { rows } = await db.query<{ id: string }>("insert into auth.users (email) values ('ana@example.test') returning id");
  userId = rows[0].id;
});

async function asServer<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec("set role service_role");
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec("reset role");
  }
}

const COLUMNS: Record<string, string> = {
  pending_upload: "status = 'pending_upload', failure_code = null, extracted_text = null",
  processing: "status = 'processing', failure_code = null, extracted_text = null",
  ready: "status = 'ready', failure_code = null, extracted_text = 'text'",
  failed: "status = 'failed', failure_code = 'extraction_failed', extracted_text = null",
};

/** A resume that reached a status some minutes ago. Only the test setup can skip the trigger like this. */
async function addResume(status: string, minutesAgo = 0): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "insert into public.resumes (user_id, original_filename, file_ext, size_bytes) values ($1, 'cv.pdf', 'pdf', 100) returning id", [userId],
  );
  await db.exec("alter table public.resumes disable trigger resumes_before_update");
  await db.query(`update public.resumes set ${COLUMNS[status]}, updated_at = now() - make_interval(secs => $2) where id = $1`, [rows[0].id, minutesAgo * 60]);
  await db.exec("alter table public.resumes enable trigger resumes_before_update");
  return rows[0].id;
}

const change = (id: string, status: string) =>
  asServer(`update public.resumes set ${COLUMNS[status]} where id = $1 returning id`, [id]);

describe("resume status trigger", () => {
  const statuses = Object.keys(COLUMNS);
  const cases = statuses.flatMap((from) => statuses.flatMap((to) => [0, 4.9, 5.1].map((minutes) => ({ from, to, minutes }))));

  it.each(cases)("$from to $to after $minutes minutes matches the stand-in", async ({ from, to, minutes }) => {
    const id = await addResume(from, minutes);
    if (allowsTransition(from, to, minutes * 60_000)) {
      expect(await change(id, to)).toEqual([{ id }]);
    } else {
      await expect(change(id, to)).rejects.toMatchObject({ code: "P0001", message: "resume_invalid_status_transition" });
    }
  });
});

describe("five-minute processing lease", () => {
  const CLAIM = `update public.resumes set status = 'processing'
    where id = $1 and status = 'processing' and updated_at < now() - interval '5 minutes' returning updated_at::text`;
  const FINISH = `update public.resumes set status = 'ready', extracted_text = 'text'
    where id = $1 and status = 'processing' and updated_at = $2::timestamptz returning id`;

  it("gives a fresh upload to the request that verified it, and to nobody else", async () => {
    const id = await addResume("pending_upload");
    const verify = "update public.resumes set status = 'processing' where id = $1 and status = 'pending_upload' returning updated_at::text";
    const [claim] = await asServer<{ updated_at: string }>(verify, [id]);
    expect(await asServer(verify, [id])).toEqual([]);
    expect(await asServer(CLAIM, [id])).toEqual([]);
    expect(await asServer(FINISH, [id, claim.updated_at])).toEqual([{ id }]);
  });

  it("can be taken over once after five minutes, and then refuses the old holder", async () => {
    const id = await addResume("processing", 6);
    const [{ updated_at: old }] = await asServer<{ updated_at: string }>("select updated_at::text from public.resumes where id = $1", [id]);
    const [takeover] = await asServer<{ updated_at: string }>(CLAIM, [id]);
    expect(await asServer(CLAIM, [id])).toEqual([]);
    expect(await asServer(FINISH, [id, old])).toEqual([]);
    expect(await asServer(FINISH, [id, takeover.updated_at])).toEqual([{ id }]);
  });
});

describe("exact claim times", () => {
  /** PostgREST returns times as JSON, and compares them with the text from the request. */
  const timeOf = async (id: string) =>
    (await asServer<{ time: string }>("select to_json(updated_at) #>> '{}' as time from public.resumes where id = $1", [id]))[0].time;
  const finish = (id: string, time: string) =>
    asServer("update public.resumes set status = 'ready', extracted_text = 'text' where id = $1 and status = 'processing' and updated_at = $2::text::timestamptz returning id", [id, time]);
  async function claimedAt(time: string) {
    const id = await addResume("processing");
    await db.exec("alter table public.resumes disable trigger resumes_before_update");
    await db.query("update public.resumes set updated_at = $2::text::timestamptz where id = $1", [id, time]);
    await db.exec("alter table public.resumes enable trigger resumes_before_update");
    return id;
  }

  it("match to the microsecond", async () => {
    const id = await claimedAt("2026-12-18T10:00:00.123456+00:00");
    const time = await timeOf(id);
    expect(time).toMatch(/\.123456\+00:00$/);
    expect(await finish(id, time.replace("123456", "123457"))).toEqual([]);
    // What would happen if the time went through a JavaScript Date.
    expect(await finish(id, new Date(time).toISOString())).toEqual([]);
    expect(await finish(id, time)).toEqual([{ id }]);
  });

  it("match when the database shortens them", async () => {
    const id = await claimedAt("2026-12-18T10:00:00.120000+00:00");
    expect(await timeOf(id)).toMatch(/:00\.12\+00:00$/);
    expect(await finish(id, await timeOf(id))).toEqual([{ id }]);
  });
});

describe("what reading a resume saves", () => {
  it.each(["invalid_file", "too_large", "encrypted", "no_text", "extraction_failed", "upload_missing"])("allows the failure code %s", async (code) => {
    const id = await addResume("processing");
    expect(await asServer("update public.resumes set status = 'failed', failure_code = $2 where id = $1 returning id", [id, code])).toEqual([{ id }]);
  });

  const save = async (text: string, pages: number | null) =>
    asServer("update public.resumes set status = 'ready', extracted_text = $2, page_count = $3, word_count = 1 where id = $1 returning status", [await addResume("processing"), text, pages]);

  it("allows everything within our own limits", async () => {
    expect(await save("a".repeat(MAX_TEXT_LENGTH), MAX_PAGES)).toEqual([{ status: "ready" }]);
    expect(await save(tidyText("a\u0000\uD800😀é"), null)).toEqual([{ status: "ready" }]);
  });

  it("refuses more than that", async () => {
    await expect(save("a".repeat(MAX_TEXT_LENGTH + 1), 1)).rejects.toMatchObject({ code: "23514" });
    await expect(save("a", MAX_PAGES + 1)).rejects.toMatchObject({ code: "23514" });
  });
});

it("rejects folder names that aren't ids, which is why cleanup skips them", async () => {
  await expect(asServer("select id from public.resumes where user_id = $1", ["not-an-id"])).rejects.toMatchObject({ code: "22P02" });
});

it("passes the Sprint 3A security suite", async () => {
  // It rolls back everything it does, and the first failed assertion throws.
  const suite = readFileSync(new URL("../supabase/tests/sprint3a_security.sql", import.meta.url), "utf8");
  const notices: string[] = [];
  await db.exec(suite, { onNotice: (notice) => notices.push(notice.message ?? "") });
  expect(notices.join("\n")).toMatch(/PASS: 120 /);
});
