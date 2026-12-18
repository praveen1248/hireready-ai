/**
 * Checks resume uploads and text extraction against the real Supabase project, through the app running on this computer.
 * Not part of `npm test`. Run it by hand, with two accounts made only for testing:
 *
 *   node --env-file=.env.local --env-file=.env.test.local tests/integration/hosted-check.mjs
 *
 * .env.test.local (ignored by Git) needs TEST_A_EMAIL, TEST_A_PASSWORD, TEST_B_EMAIL, TEST_B_PASSWORD.
 *
 * It signs in as a normal candidate and never uses the secret key. It refuses to start if either
 * account already has resumes, and deletes only the resumes it created. It prints no keys, tokens,
 * passwords, emails, file paths or resume text.
 *
 * Add --leave-leftovers to leave one abandoned upload and one orphaned file for testing the cleanup job.
 */
import { readFileSync } from "node:fs";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

// This script must prove what a candidate can do, so make sure it can't use more than that.
delete process.env.SUPABASE_SECRET_KEY;
delete process.env.CRON_SECRET;

const APP = process.env.TEST_APP_URL ?? "http://localhost:3000";
const BUCKET = "resumes";
const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const LIMIT = 5 * 1024 * 1024;
const leaveLeftovers = process.argv.includes("--leave-leftovers");

function need(name) {
  const value = process.env[name];
  if (!value) stop(`${name} is not set.`);
  return value;
}
class Stopped extends Error {}
function stop(message) {
  throw new Stopped(message);
}

let url;
let key;
let anonymous;

const failures = [];
let passed = 0;
function check(label, ok, detail = "") {
  if (ok) passed++;
  else failures.push(label);
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok || !detail ? "" : `  (got ${detail})`}`);
}
const section = (title) => console.log(`\n${title}`);

/** Signs in the way the browser does, so the app receives real session cookies. */
async function signIn(letter) {
  const jar = new Map();
  const client = createServerClient(url, key, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const { data, error } = await client.auth.signInWithPassword({
    email: need(`TEST_${letter}_EMAIL`), password: need(`TEST_${letter}_PASSWORD`),
  });
  if (error) stop(`test account ${letter} could not sign in (${error.code ?? error.name}).`);
  const call = async (method, path, body, headers = {}) => {
    const response = await fetch(`${APP}${path}`, {
      method,
      headers: { Cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; "), "Content-Type": "application/json", ...headers },
      body: body && JSON.stringify(body),
    });
    const json = await response.json().catch(() => ({}));
    return { status: response.status, code: json.error?.code, json };
  };
  return { id: data.user.id, client, files: client.storage.from(BUCKET), call };
}

const expectStatus = (label, { status, code }, expected, expectedCode) =>
  check(label, status === expected && (!expectedCode || code === expectedCode), `${status} ${code ?? ""}`);

/** A genuine document with an invented person. */
const fixture = (name) => new Uint8Array(readFileSync(new URL(`../fixtures/${name}`, import.meta.url)));
/** Only starts like a PDF. For checks that end before the document is read. */
function pdf(size = 2000) {
  const bytes = new Uint8Array(size).fill(0x20);
  bytes.set(new TextEncoder().encode("%PDF-1.7\n"));
  return bytes;
}
const send = (ticket, bytes, type = PDF) =>
  anonymous.storage.from(BUCKET).uploadToSignedUrl(ticket.path, ticket.token, new Blob([bytes], { type }));
const refusedWith = ({ error }, code) => error !== null && (String(error.status) === code || error.statusCode === code);
const describeError = ({ error }) => (error ? `error ${error.statusCode ?? error.status ?? error.name}` : "success");

const created = new Set();
async function start(user, size = 2000, filename = "integration-test.pdf") {
  const response = await user.call("POST", "/api/resumes", { filename, size, mimeType: filename.endsWith(".docx") ? DOCX : PDF });
  if (response.status !== 201) throw new Error(`creating an upload answered ${response.status} ${response.code ?? ""}`);
  created.add(response.json.resumeId);
  return response.json;
}
async function rowOf(user, id) {
  const { data, error } = await user.client.from("resumes").select("status, failure_code, user_id, extracted_text, page_count, word_count, updated_at").eq("id", id).maybeSingle();
  if (error) throw new Error(`reading a resume failed (${error.code})`);
  return data;
}
async function remove(user, id) {
  const response = await user.call("DELETE", `/api/resumes/${id}`);
  if (response.status === 200 || response.status === 404) created.delete(id);
  return response;
}
/** Works without any policy, so it shows whether the file itself still exists. */
async function signedLink(user, path) {
  const { data, error } = await user.files.createSignedUrl(path, 60);
  if (error) throw new Error(`creating a download link failed (${describeError({ error })})`);
  return data.signedUrl;
}
const opens = async (link) => (await fetch(link)).ok;

async function run(a, b) {
  section("1. Signed out and invalid requests");
  const signedOut = await fetch(`${APP}/api/resumes`, { method: "POST", body: "{}" });
  check("creating an upload while signed out is refused (401)", signedOut.status === 401, signedOut.status);
  const cleanup = await fetch(`${APP}/api/cron/resume-cleanup`);
  check("cleanup without its secret is refused (401)", cleanup.status === 401, cleanup.status);
  const body = { filename: "cv.pdf", size: 2000, mimeType: PDF };
  expectStatus("a request from another site is refused (403)", await a.call("POST", "/api/resumes", body, { "Sec-Fetch-Site": "cross-site" }), 403);
  expectStatus("a wrong file extension is refused (422)", await a.call("POST", "/api/resumes", { ...body, filename: "cv.exe" }), 422);
  expectStatus("a wrong MIME type is refused (422)", await a.call("POST", "/api/resumes", { ...body, mimeType: "text/html" }), 422);
  expectStatus("a declared size over 5 MB is refused (422)", await a.call("POST", "/api/resumes", { ...body, size: LIMIT + 1 }), 422);

  section("2. Signed upload URL");
  const bytes = fixture("resume.pdf");
  const good = await start(a, bytes.length);
  check("the path belongs to the signed-in user and this resume", good.path === `${a.id}/${good.resumeId}/original.pdf`);
  const claims = JSON.parse(Buffer.from(good.token.split(".")[1], "base64url").toString());
  const minutes = Math.round((claims.exp * 1000 - Date.now()) / 60_000);
  check(`the token lasts at most 2 hours (${minutes} minutes), as the cleanup wait assumes`, minutes > 0 && minutes <= 121);
  check("the token can't overwrite a file", claims.upsert === false);
  check("the new row is pending and owned by the test user", await rowOf(a, good.resumeId).then((r) => r?.status === "pending_upload" && r.user_id === a.id));

  section("3. Upload, retry and finalization");
  expectStatus("finalizing before the file arrives asks for a retry (409)", await a.call("POST", `/api/resumes/${good.resumeId}/finalize`), 409, "upload_missing");
  check("the row is still pending, so it can be retried", (await rowOf(a, good.resumeId))?.status === "pending_upload");
  const upload = await send(good, bytes);
  check("the PDF uploads straight to Storage", upload.error === null, describeError(upload));
  const again = await send(good, bytes);
  check("sending it again can't replace the file (409)", refusedWith(again, "409"), describeError(again));
  const finals = await Promise.all([1, 2, 3].map(() => a.call("POST", `/api/resumes/${good.resumeId}/finalize`)));
  check("three finalize requests at once all succeed (200)", finals.every(({ status }) => status === 200), finals.map(({ status }) => status).join(", "));
  check("at least one of them finished reading it", finals.some(({ json }) => json.status === "ready"), finals.map(({ json }) => json.status).join(", "));
  const read = await rowOf(a, good.resumeId);
  check("the row is ready straight away", read?.status === "ready", read?.status);
  check("its text, 2 pages and word count are saved", read?.extracted_text?.includes("Senior React Engineer at Example Corp") && read.page_count === 2 && read.word_count > 20);
  check("the database time has microseconds, which the claim relies on", /\.\d{4,6}\+/.test(read?.updated_at ?? ""), read?.updated_at);
  const repeated = await a.call("POST", `/api/resumes/${good.resumeId}/finalize`);
  check("finalizing again later answers ready", repeated.status === 200 && repeated.json.status === "ready", repeated.status);
  check("and doesn't read it again", (await rowOf(a, good.resumeId))?.updated_at === read?.updated_at);

  section("4. Private access");
  const own = await a.files.download(good.path);
  check("the owner can download the same bytes", own.data !== null && Buffer.from(await own.data.arrayBuffer()).equals(Buffer.from(bytes)), describeError(own));
  check("the public URL doesn't work", !(await opens(anonymous.storage.from(BUCKET).getPublicUrl(good.path).data.publicUrl)));
  const visitor = await anonymous.storage.from(BUCKET).download(good.path);
  check("a signed-out visitor can't download it", visitor.error !== null, describeError(visitor));
  const replaced = await a.files.upload(good.path, new Blob([bytes], { type: PDF }), { upsert: true });
  check("the owner can't overwrite it directly", replaced.error !== null, describeError(replaced));
  await a.files.remove([good.path]);
  check("the owner can't delete the file directly", (await a.files.download(good.path)).error === null);
  const forged = await a.client.from("resumes").update({ status: "processing" }).eq("id", good.resumeId).select("id");
  check("the owner can't change the status directly", forged.error !== null, "success");
  const ledger = await a.client.from("resume_analysis_usage").select("id").limit(1);
  check("the usage ledger can't be read by a candidate", ledger.error !== null, "success");

  section("5. Another user");
  check("B can't see A's row or its text", (await rowOf(b, good.resumeId)) === null);
  const stolen = await b.files.download(good.path);
  check("B can't download A's file", stolen.error !== null, describeError(stolen));
  const link = await b.files.createSignedUrl(good.path, 60);
  check("B can't create a link to A's file", link.error !== null, describeError(link));
  expectStatus("B can't finalize A's resume (404)", await b.call("POST", `/api/resumes/${good.resumeId}/finalize`), 404);
  expectStatus("B can't delete A's resume (404)", await b.call("DELETE", `/api/resumes/${good.resumeId}`), 404);
  const target = await start(a);
  const intruder = await b.files.createSignedUploadUrl(target.path);
  check("B can't get an upload URL for A's pending resume", intruder.error !== null, describeError(intruder));
  check("A's resume is unchanged", (await rowOf(a, good.resumeId))?.updated_at === read?.updated_at);

  section("6. Failed uploads");
  const wrongType = await send(target, new TextEncoder().encode("hello"), "text/plain");
  check("Storage refuses another file type (415)", refusedWith(wrongType, "415"), describeError(wrongType));
  const tooLarge = await send(target, pdf(LIMIT + 1));
  check("Storage refuses a file over 5 MB (413)", refusedWith(tooLarge, "413"), describeError(tooLarge));
  check("after both, the row is still pending", (await rowOf(a, target.resumeId))?.status === "pending_upload");
  const html = new TextEncoder().encode("<html>not a pdf</html>");
  const disguised = await start(a, html.length);
  const accepted = await send(disguised, html);
  check("Storage accepts a disguised file, so our own check matters", accepted.error === null, describeError(accepted));
  const disguisedLink = await signedLink(a, disguised.path);
  expectStatus("finalizing rejects it (422)", await a.call("POST", `/api/resumes/${disguised.resumeId}/finalize`), 422, "rejected");
  const rejected = await rowOf(a, disguised.resumeId);
  check("its row is failed with invalid_file", rejected?.status === "failed" && rejected.failure_code === "invalid_file");
  check("the rejected file is gone from Storage", !(await opens(disguisedLink)));

  section("7. Reading other documents");
  for (const [label, name, type, status, code] of [
    ["a DOCX", "resume.docx", DOCX, "ready", null],
    ["a password-protected PDF", "encrypted.pdf", PDF, "failed", "encrypted"],
    ["a password-protected DOCX", "encrypted.docx", DOCX, "failed", "encrypted"],
    ["a PDF without text", "blank.pdf", PDF, "failed", "no_text"],
    ["a PDF with 11 pages", "eleven-pages.pdf", PDF, "failed", "too_large"],
    ["a PDF with too much text", "too-much-text.pdf", PDF, "failed", "too_large"],
  ]) {
    const content = fixture(name);
    const ticket = await start(a, content.length, name);
    const sent = await send(ticket, content, type);
    if (sent.error) throw new Error(`uploading ${name} failed (${describeError(sent)})`);
    const answer = await a.call("POST", `/api/resumes/${ticket.resumeId}/finalize`);
    const row = await rowOf(a, ticket.resumeId);
    check(`${label} becomes ${status}${code ? ` (${code})` : ""}`, answer.status === (code ? 422 : 200) && row?.status === status && row.failure_code === code, `${answer.status} ${row?.status} ${row?.failure_code}`);
    // Leaves room under the limit of 10 resumes.
    await remove(a, ticket.resumeId);
  }

  section("8. Deletion");
  const goodLink = await signedLink(a, good.path);
  expectStatus("the owner can delete the resume (200)", await remove(a, good.resumeId), 200);
  check("the row is gone", (await rowOf(a, good.resumeId)) === null);
  check("the file is gone from Storage", !(await opens(goodLink)));
  check("no new link can be created", (await a.files.createSignedUrl(good.path, 60)).error !== null);
  expectStatus("deleting it again answers 404", await a.call("DELETE", `/api/resumes/${good.resumeId}`), 404);

  if (leaveLeftovers) await createLeftovers(a);
}

async function createLeftovers(a) {
  section("9. Leftovers for the cleanup job");
  const late = await start(a);
  await remove(a, late.resumeId);
  const arrived = await send(late, pdf());
  check("a late upload still arrives after its row is deleted", arrived.error === null, describeError(arrived));
  check("nobody can read that file", (await a.files.download(late.path)).error !== null);
  const abandoned = await start(a);
  const sent = await send(abandoned, pdf());
  check("an upload is left unfinished on purpose", sent.error === null, describeError(sent));
  created.delete(abandoned.resumeId);
  console.log(`\nLeft behind at ${new Date().toISOString()}: 1 orphaned file and 1 pending resume with its file.`);
  console.log("They can be cleaned up 3 hours from now, not earlier.");
}

async function prepare() {
  if (!["localhost", "127.0.0.1"].includes(new URL(APP).hostname)) stop("TEST_APP_URL must be on this computer.");
  url = need("NEXT_PUBLIC_SUPABASE_URL");
  key = need("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  anonymous = createClient(url, key, { auth: { persistSession: false } });
  await fetch(APP).catch(() => stop("the app isn't running. Start it with npm run dev."));

  const [a, b] = [await signIn("A"), await signIn("B")];
  if (a.id === b.id) stop("A and B must be two different accounts.");
  for (const [letter, user] of [["A", a], ["B", b]]) {
    const { data, error } = await user.client.from("resumes").select("id").limit(1);
    if (error) stop(`could not read the resumes of account ${letter} (${error.code}).`);
    if (data.length > 0) stop(`account ${letter} already has resumes. Use an account made only for this test, or remove them in the app first.`);
  }
  return [a, b];
}

async function main() {
  const [a, b] = await prepare();
  try {
    await run(a, b);
  } catch (error) {
    check("the test ran to the end", false, error instanceof Error ? error.message : "unknown error");
  } finally {
    for (const id of [...created]) await remove(a, id).catch(() => {});
    if (created.size > 0) check("everything the test created was removed", false, `${created.size} left`);
  }

  console.log(`\n${passed} passed, ${failures.length} failed`);
  for (const label of failures) console.log(`  FAILED: ${label}`);
  process.exitCode = failures.length > 0 ? 1 : 0;
}

try {
  await main();
} catch (error) {
  if (!(error instanceof Stopped)) throw error;
  // Setting the code, rather than exiting here, lets open connections close first.
  console.error(`STOPPED: ${error.message}`);
  process.exitCode = 2;
}
