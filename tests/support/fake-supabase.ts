import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A small HTTP stand-in for Supabase, so tests run the real client libraries and route handlers
 * without touching a real project. It copies the Sprint 3A rules that matter here: row ownership,
 * column grants, status transitions, the 10-resume limit and the Storage policies.
 * It is not Supabase: supabase/tests and the checklist in docs/resume-storage-security.md still apply.
 */

export const PUBLIC_KEY = "sb_publishable_test";
export const SECRET_KEY = "sb_secret_test";

export type FakeRow = {
  id: string; user_id: string; original_filename: string; file_ext: string; size_bytes: number; storage_path: string;
  status: string; failure_code: string | null; extracted_text: string | null;
  page_count: number | null; word_count: number | null; created_at: string; updated_at: string;
};
type FakeObject = { bytes: Uint8Array; mimeType: string; createdAt: string };
type Operation = "insert" | "update" | "delete" | "sign" | "upload" | "info" | "download" | "remove" | "list";
/** What Storage can refuse to delete in one request. */
const MAX_DELETE = 1000;
const LEASE_MS = 5 * 60 * 1000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The status rule of the resumes_before_update trigger. tests/database-rules.test.ts checks it against the real one. */
export function allowsTransition(from: string, to: string, msSinceUpdate: number): boolean {
  return (
    (from === "pending_upload" && ["processing", "failed"].includes(to)) ||
    (from === "processing" && ["ready", "failed"].includes(to)) ||
    (from === "processing" && to === "processing" && msSinceUpdate > LEASE_MS)
  );
}

let lastMicroseconds = 0;
/** Written like PostgREST does, with microseconds. Two calls in a row never give the same value. */
export function databaseTime(msAgo = 0): string {
  lastMicroseconds = (lastMicroseconds + 1) % 1000;
  return new Date(Date.now() - msAgo).toISOString().replace("Z", `${String(lastMicroseconds).padStart(3, "0")}+00:00`);
}

type Reply = { status: number; body?: unknown; bytes?: Uint8Array; type?: string };

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
/** Storage answers refusals with HTTP 400 and puts the real status in the body. Only 500 is sent as it is. */
const storageError = (statusCode: number, code: string, error: string, message: string): Reply => ({
  status: statusCode === 500 ? 500 : 400,
  body: { statusCode: String(statusCode), code, error, message },
});
const dbError = (status: number, code: string, message: string): Reply => ({ status, body: { code, message, details: null, hint: null } });

export class FakeSupabase {
  rows: FakeRow[] = [];
  objects = new Map<string, FakeObject>();
  /** Operations that should answer with a server error. */
  broken = new Set<Operation>();
  /** Runs just before the named operation, to interleave a competing request. */
  before: Partial<Record<Operation, () => void>> = {};
  /** Requests made with the secret key that never get an answer, matched on "METHOD /path". */
  unresponsive: RegExp | null = null;
  /** Files that Storage reports no deletion for, although they exist. */
  undeletable = new Set<string>();
  /** Set to a lower number to copy a project whose own upload limit is below the bucket's. */
  maxFileSize = 5_242_880;
  allowedMimeTypes = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
  /** Each attempt to change a resume: the new status, and how many rows it changed. */
  updates: { status: string; changed: number }[] = [];
  /** The folder of each list request, in order. */
  listed: string[] = [];
  /** How many files each deletion request asked for. */
  deleteRequests: number[] = [];
  /** Every request that used the secret key. */
  secretRequests: string[] = [];
  private users = new Map<string, { id: string; email: string }>();
  private uploadTokens = new Map<string, string>();
  private server?: Server;
  url = "";

  async start(port = 0) {
    this.server = createServer(async (request, response) => {
      const cors = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "*, authorization",
        "Access-Control-Allow-Methods": "*",
      };
      if (request.method === "OPTIONS") {
        response.writeHead(204, cors).end();
        return;
      }
      const reply = await this.handle(request).catch((error): Reply => ({ status: 500, body: { message: String(error) } }));
      response.writeHead(reply.status, { ...cors, "Content-Type": reply.type ?? "application/json" });
      response.end(reply.bytes ?? (reply.body === undefined ? undefined : JSON.stringify(reply.body)));
    });
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop() {
    this.server?.closeAllConnections();
    await new Promise((resolve) => this.server?.close(resolve));
  }

  reset() {
    this.rows = [];
    this.objects.clear();
    this.broken.clear();
    this.before = {};
    this.secretRequests = [];
    this.updates = [];
    this.undeletable.clear();
    this.unresponsive = null;
    this.listed = [];
    this.deleteRequests = [];
    this.maxFileSize = 5_242_880;
    this.allowedMimeTypes = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
  }

  /** Returns the user's id and the session cookie their browser would send. */
  addUser(email: string) {
    const id = randomUUID();
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const claims = { sub: id, email, role: "authenticated", exp: expires };
    const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode(claims)}.c2lnbmF0dXJl`;
    this.users.set(token, { id, email });
    const session = {
      access_token: token, refresh_token: "refresh", token_type: "bearer",
      expires_in: 3600, expires_at: expires, user: { id, email },
    };
    return { id, cookie: { name: "sb-127-auth-token", value: `base64-${encode(session)}` } };
  }

  addRow(userId: string, values: Partial<FakeRow> = {}): FakeRow {
    const id = randomUUID();
    const extension = values.file_ext ?? "pdf";
    const now = databaseTime();
    const row: FakeRow = {
      id, user_id: userId, original_filename: "resume.pdf", file_ext: extension, size_bytes: 100,
      status: "pending_upload", failure_code: null, extracted_text: null, page_count: null, word_count: null, storage_path: `${userId}/${id}/original.${extension}`,
      created_at: now, updated_at: now, ...values,
    };
    this.rows.push(row);
    return row;
  }

  addObject(path: string, bytes: Uint8Array, mimeType = "application/pdf", createdAt = new Date()) {
    this.objects.set(path, { bytes, mimeType, createdAt: createdAt.toISOString() });
  }

  private async handle(request: IncomingMessage): Promise<Reply> {
    const url = new URL(request.url!, this.url);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);

    const bearer = (request.headers.authorization ?? "").replace("Bearer ", "");
    const admin = bearer === SECRET_KEY;
    const user = this.users.get(bearer);
    if (admin) this.secretRequests.push(`${request.method} ${url.pathname}`);
    if (admin && this.unresponsive?.test(`${request.method} ${url.pathname}`)) await new Promise(() => {});

    if (url.pathname === "/auth/v1/user") {
      return user ? { status: 200, body: { ...user, aud: "authenticated" } } : { status: 401, body: { message: "invalid" } };
    }
    if (url.pathname === "/auth/v1/.well-known/jwks.json") return { status: 200, body: { keys: [] } };
    if (url.pathname === "/rest/v1/resumes") return this.rest(request, url, body, admin, user?.id);
    if (url.pathname.startsWith("/rest/v1/")) return { status: 200, body: [] };
    if (url.pathname.startsWith("/storage/v1/object/")) return this.storage(request, url, body, admin, user?.id);
    return { status: 404, body: {} };
  }

  private run(operation: Operation): Reply | null {
    this.before[operation]?.();
    return this.broken.has(operation) ? storageError(500, "InternalError", "Internal", "Internal Server Error") : null;
  }

  private rest(request: IncomingMessage, url: URL, body: Buffer, admin: boolean, userId?: string): Reply {
    if (!admin && !userId) return dbError(401, "42501", "permission denied for table resumes");
    const respond = (rows: FakeRow[], status = 200): Reply => {
      if (!request.headers.accept?.includes("vnd.pgrst.object")) return { status, body: rows };
      if (rows.length === 1) return { status, body: rows[0] };
      const details = `The result contains ${rows.length} rows`;
      return { status: 406, body: { code: "PGRST116", message: "Cannot coerce the result to a single JSON object", details, hint: null } };
    };

    const filters = [...url.searchParams].filter(([name]) => !["select", "order", "columns"].includes(name));
    const badId = filters.find(([name, filter]) => ["id", "user_id"].includes(name) && !UUID.test(filter.replace(/^[a-z]+\./, "")));
    if (badId) return dbError(400, "22P02", "invalid input syntax for type uuid");
    const matches = (row: FakeRow) => (admin || row.user_id === userId) && filters.every(([name, filter]) => {
      const [operator, ...rest] = filter.split(".");
      const actual = String(row[name as keyof FakeRow]);
      const expected = rest.join(".");
      if (operator === "eq") return actual === expected;
      if (operator === "neq") return actual !== expected;
      if (operator === "lt") return Date.parse(actual) < Date.parse(expected);
      throw new Error(`Unsupported filter ${filter}`);
    });

    if (request.method === "GET") return respond(this.rows.filter(matches).reverse());

    if (request.method === "POST") {
      const failure = this.run("insert");
      if (failure) return failure;
      const values = JSON.parse(body.toString());
      const allowed = ["user_id", "original_filename", "file_ext", "size_bytes"];
      if (Object.keys(values).some((name) => !allowed.includes(name)) || values.user_id !== userId) {
        return dbError(403, "42501", "permission denied for table resumes");
      }
      if (this.rows.filter((row) => row.user_id === userId).length >= 10) return dbError(400, "P0001", "resume_limit_reached");
      return respond([this.addRow(values.user_id, values)], 201);
    }

    if (request.method === "PATCH") {
      if (!admin) return dbError(403, "42501", "permission denied for table resumes");
      const failure = this.run("update");
      if (failure) return failure;
      const values = JSON.parse(body.toString());
      const rows = this.rows.filter(matches);
      const identity = ["id", "user_id", "original_filename", "file_ext", "size_bytes"];
      const updated = rows.map((row) => ({ ...row, ...values, created_at: row.created_at, updated_at: databaseTime() }));
      // One refused row undoes the whole statement.
      for (const [index, row] of rows.entries()) {
        const next = updated[index];
        if (identity.some((name) => next[name] !== row[name as keyof FakeRow])) return dbError(400, "P0001", "resume_identity_immutable");
        if (!allowsTransition(row.status, next.status, Date.now() - Date.parse(row.updated_at))) {
          this.updates.push({ status: next.status, changed: 0 });
          return dbError(400, "P0001", "resume_invalid_status_transition");
        }
        const { page_count: pages } = next;
        if (
          (next.status === "failed") !== (next.failure_code !== null) || (next.status === "ready") !== (next.extracted_text !== null) ||
          [...(next.extracted_text ?? "")].length > 60_000 || (pages !== null && (pages < 1 || pages > 10))
        ) {
          return dbError(400, "23514", "new row violates check constraint");
        }
      }
      rows.forEach((row, index) => Object.assign(row, updated[index]));
      this.updates.push({ status: values.status, changed: rows.length });
      return respond(rows);
    }

    const failure = this.run("delete");
    if (failure) return failure;
    const deleted = this.rows.filter(matches);
    this.rows = this.rows.filter((row) => !deleted.includes(row));
    return respond(deleted);
  }

  private async storage(request: IncomingMessage, url: URL, body: Buffer, admin: boolean, userId?: string): Promise<Reply> {
    const route = decodeURIComponent(url.pathname.slice("/storage/v1/object/".length));
    const path = route.replace(/^(upload\/sign\/|info\/|list\/)?resumes\/?/, "");
    const ownRow = this.rows.find((row) => row.storage_path === path && row.user_id === userId);

    if (route.startsWith("upload/sign/")) {
      const failure = this.run(request.method === "POST" ? "sign" : "upload");
      if (failure) return failure;
      if (request.method === "POST") {
        if (ownRow?.status !== "pending_upload") return storageError(403, "AccessDenied", "Unauthorized", "new row violates row-level security policy");
        const token = randomUUID();
        this.uploadTokens.set(token, path);
        return { status: 200, body: { url: `/object/upload/sign/resumes/${path}?token=${token}` } };
      }
      // Like the real service, this checks only the token, not whether the row still exists.
      if (this.uploadTokens.get(url.searchParams.get("token") ?? "") !== path) return storageError(400, "InvalidSignature", "InvalidSignature", "Invalid signature");
      if (this.objects.has(path)) return storageError(409, "KeyAlreadyExists", "Duplicate", "The resource already exists");
      const headers = { "Content-Type": request.headers["content-type"]! };
      const form = await new Response(new Uint8Array(body), { headers }).formData();
      const file = form.get("") as File;
      if (!this.allowedMimeTypes.includes(file.type)) return storageError(415, "InvalidMimeType", "invalid_mime_type", `mime type ${file.type} is not supported`);
      if (file.size > this.maxFileSize) return storageError(413, "EntityTooLarge", "Payload too large", "The object exceeded the maximum allowed size");
      this.addObject(path, new Uint8Array(await file.arrayBuffer()), file.type);
      return { status: 200, body: { Key: `resumes/${path}` } };
    }

    if (route.startsWith("list/")) {
      const failure = this.run("list");
      if (failure) return failure;
      if (!admin) return { status: 200, body: [] };
      const { prefix, limit, offset } = JSON.parse(body.toString());
      this.listed.push(prefix);
      const base = prefix ? `${prefix}/` : "";
      const entries = new Map<string, object>();
      for (const [key, object] of this.objects) {
        if (!key.startsWith(base)) continue;
        const [name, ...deeper] = key.slice(base.length).split("/");
        const isFolder = deeper.length > 0;
        entries.set(name, { name, id: isFolder ? null : key, created_at: isFolder ? null : object.createdAt });
      }
      return { status: 200, body: [...entries.values()].slice(offset, offset + limit) };
    }

    if (request.method === "DELETE") {
      const failure = this.run("remove");
      if (failure) return failure;
      const { prefixes } = JSON.parse(body.toString()) as { prefixes: string[] };
      this.deleteRequests.push(prefixes.length);
      if (prefixes.length > MAX_DELETE) {
        return storageError(400, "InvalidRequest", "InvalidRequest", `Bulk object requests are limited to ${MAX_DELETE} objects per request.`);
      }
      // Files that don't exist or may not be deleted are left out of the answer, without an error.
      const deleted = admin ? prefixes.filter((key) => !this.undeletable.has(key) && this.objects.delete(key)) : [];
      return { status: 200, body: deleted.map((name) => ({ name, bucket_id: "resumes" })) };
    }

    const isInfo = route.startsWith("info/");
    const failure = this.run(isInfo ? "info" : "download");
    if (failure) return failure;
    const object = this.objects.get(path);
    if (!object || (!admin && !ownRow)) return storageError(404, "NoSuchKey", "not_found", "Object not found");
    if (!isInfo) return { status: 200, bytes: object.bytes, type: object.mimeType };
    const { bytes, mimeType, createdAt } = object;
    return { status: 200, body: { id: path, name: path, size: bytes.length, content_type: mimeType, created_at: createdAt } };
  }
}
