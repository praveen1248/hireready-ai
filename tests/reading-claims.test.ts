import { describe, expect, it, vi } from "vitest";
import { MAX_WAITING, MAX_WORKERS } from "@/lib/resumes/extraction/limits";
import { takeSlot } from "@/lib/resumes/extraction/slots";
import { callRoute, errorCode, signIn, supabase } from "./support/app";
import { databaseTime, type FakeRow } from "./support/fake-supabase";
import { fixture, realPdf } from "./support/files";

const ana = supabase.addUser("ana@example.test");
const ben = supabase.addUser("ben@example.test");
const MINUTE = 60_000;

/** A resume of Ana's whose file has arrived. */
function addResume(bytes: Uint8Array, values: Partial<FakeRow> = {}) {
  const row = supabase.addRow(ana.id, { size_bytes: bytes.length, ...values });
  supabase.addObject(row.storage_path, bytes);
  return row;
}
const pending = (bytes: Uint8Array = realPdf()) => addResume(bytes);
/** Claimed this long ago, and not finished. */
const reading = (msAgo: number) => addResume(realPdf(), { status: "processing", updated_at: databaseTime(msAgo) });

async function finalize(id: string): Promise<string> {
  const response = await callRoute("POST", `/api/resumes/${id}/finalize`);
  return response.ok ? (await response.json()).status : `${response.status} ${await errorCode(response)}`;
}
/** Runs before one update, counting from 1. For a pending resume, 1 is the claim and 2 saves the result. */
function beforeUpdate(number: number, action: () => void) {
  let count = 0;
  supabase.before.update = () => { if (++count === number) action(); };
}
/** One microsecond apart, in the same millisecond. A JavaScript Date can't tell them apart. */
function oneMicrosecondOff(time: string): string {
  const micros = (Number(time.slice(23, 26)) + 1) % 1000;
  const other = `${time.slice(0, 23)}${String(micros).padStart(3, "0")}${time.slice(26)}`;
  expect(other).not.toBe(time);
  expect(Date.parse(other)).toBe(Date.parse(time));
  return other;
}
const changesTo = (status: string) => supabase.updates.filter((update) => update.status === status && update.changed === 1).length;

describe("simultaneous requests", () => {
  it.each([
    ["read a new upload", () => pending()],
    ["take over an abandoned claim", () => reading(6 * MINUTE)],
  ])("lets one of six %s, and nobody fails", async (_name, add) => {
    signIn(ana.cookie);
    const row = add();
    const answers = await Promise.all(Array.from({ length: 6 }, () => finalize(row.id)));
    expect(new Set([...answers, "ready", "processing"]).size).toBe(2);
    expect(answers).toContain("ready");
    expect([changesTo("processing"), changesTo("ready")]).toEqual([1, 1]);
    expect(await finalize(row.id)).toBe("ready");
  });

  it("refuses a bad document once", async () => {
    signIn(ana.cookie);
    const row = pending(fixture("blank.pdf"));
    const answers = await Promise.all([1, 2, 3].map(() => finalize(row.id)));
    expect(new Set([...answers, "422 rejected", "processing"]).size).toBe(2);
    expect(row).toMatchObject({ status: "failed", failure_code: "no_text" });
    expect(changesTo("failed")).toBe(1);
    expect(await finalize(row.id)).toBe("422 rejected");
  });
});

describe("the five-minute lease", () => {
  it.each([0, 1, 4.9])("doesn't steal a claim that is %s minutes old", async (minutes) => {
    signIn(ana.cookie);
    const row = reading(minutes * MINUTE);
    const before = { ...row };
    expect(await finalize(row.id)).toBe("processing");
    expect(row).toEqual(before);
    // The database refused, not a guess based on this server's clock.
    expect(supabase.updates).toEqual([{ status: "processing", changed: 0 }]);
  });

  it("can't be used by another candidate", async () => {
    const row = reading(6 * MINUTE);
    signIn(ben.cookie);
    expect(await finalize(row.id)).toBe("404 not_found");
    expect(supabase.secretRequests).toEqual([]);
  });
});

describe("exact timestamps", () => {
  it("gives up a takeover when the claim differs by one microsecond", async () => {
    signIn(ana.cookie);
    const row = reading(6 * MINUTE);
    let newer = "";
    beforeUpdate(1, () => { newer = row.updated_at = oneMicrosecondOff(row.updated_at); });
    expect(await finalize(row.id)).toBe("processing");
    expect(row).toMatchObject({ status: "processing", updated_at: newer });
  });

  it.each([["text", realPdf()], ["refusal", fixture("blank.pdf")]])("discards a late %s when the claim differs by one microsecond", async (_name, bytes) => {
    signIn(ana.cookie);
    const row = pending(bytes);
    beforeUpdate(2, () => { row.updated_at = oneMicrosecondOff(row.updated_at); });
    expect(await finalize(row.id)).toBe("processing");
    expect(row).toMatchObject({ status: "processing", extracted_text: null, failure_code: null });
    // The newer attempt still needs the file.
    expect(supabase.objects.has(row.storage_path)).toBe(true);
  });

  it("doesn't overwrite a newer result", async () => {
    signIn(ana.cookie);
    const row = pending();
    beforeUpdate(2, () => Object.assign(row, { status: "ready", extracted_text: "newer", updated_at: databaseTime() }));
    expect(await finalize(row.id)).toBe("ready");
    expect(row.extracted_text).toBe("newer");
  });
});

describe("failures and recovery", () => {
  it("can be finished after five minutes when the result couldn't be saved", async () => {
    signIn(ana.cookie);
    const row = pending();
    beforeUpdate(2, () => supabase.broken.add("update"));
    expect(await finalize(row.id)).toBe("processing");
    expect(row).toMatchObject({ status: "processing", extracted_text: null });

    supabase.broken.clear();
    expect(await finalize(row.id)).toBe("processing");
    row.updated_at = databaseTime(5.1 * MINUTE);
    expect(await finalize(row.id)).toBe("ready");
    expect(row.extracted_text).toContain("Asha Example");
  });

  it("saves at the second attempt", async () => {
    signIn(ana.cookie);
    const row = pending();
    let count = 0;
    supabase.before.update = () => { if (++count === 2) supabase.broken.add("update"); else supabase.broken.delete("update"); };
    expect(await finalize(row.id)).toBe("ready");
    expect([count, row.status]).toEqual([3, "ready"]);
  });

  it("keeps an abandoned claim recoverable when the file can't be loaded", async () => {
    signIn(ana.cookie);
    const row = reading(6 * MINUTE);
    supabase.broken.add("download");
    expect(await finalize(row.id)).toBe("processing");
    expect([row.status, supabase.objects.size]).toEqual(["processing", 1]);
    supabase.broken.clear();
    row.updated_at = databaseTime(6 * MINUTE);
    expect(await finalize(row.id)).toBe("ready");
  });

  it("refuses an abandoned resume whose file has disappeared", async () => {
    signIn(ana.cookie);
    const row = reading(6 * MINUTE);
    supabase.objects.clear();
    expect(await finalize(row.id)).toBe("422 rejected");
    expect(row).toMatchObject({ status: "failed", failure_code: "upload_missing" });
  });

  it("answers 404 when the resume is removed while it is read", async () => {
    signIn(ana.cookie);
    const row = pending();
    beforeUpdate(2, () => { supabase.rows = []; });
    expect(await finalize(row.id)).toBe("404 not_found");
  });

  it("changes nothing when too many resumes are being read", async () => {
    signIn(ana.cookie);
    const rows = [pending(), reading(6 * MINUTE)];
    const before = structuredClone(rows);
    const held = await Promise.all(Array.from({ length: MAX_WORKERS }, () => takeSlot()));
    const waiting = Array.from({ length: MAX_WAITING }, () => takeSlot());
    for (const row of rows) expect(await finalize(row.id)).toBe("503 busy");
    expect(rows).toEqual(before);

    held.forEach((release) => release!());
    for (const slot of waiting) (await slot)!();
    for (const row of rows) expect(await finalize(row.id)).toBe("ready");
  });
});

it("never writes resume text, names or file paths to the logs", async () => {
  const spies = [
    ...(["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name)),
    vi.spyOn(process.stdout, "write"), vi.spyOn(process.stderr, "write"),
  ];
  signIn(ana.cookie);
  expect(await finalize(pending().id)).toBe("ready");
  for (const name of ["encrypted.pdf", "blank.pdf", "eleven-pages.pdf"]) await finalize(pending(fixture(name)).id);
  await finalize(pending(realPdf().fill(0, 2000, 20_000)).id);
  beforeUpdate(2, () => supabase.broken.add("update"));
  await finalize(pending().id);

  const logged = spies.flatMap(({ mock }) => mock.calls as unknown[][]).flat()
    .map((value) => (value instanceof Error ? `${value.stack} ${JSON.stringify(value.cause)}` : typeof value === "string" ? value : JSON.stringify(value)))
    .join("\n");
  expect(logged).toContain("Reading a resume was interrupted");
  expect(logged).not.toMatch(/Asha|example\.test|React Engineer|original\.pdf|resume\.pdf/);
});
