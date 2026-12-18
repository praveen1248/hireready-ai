import { afterAll, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { FakeSupabase, PUBLIC_KEY, SECRET_KEY } from "./fake-supabase";

type Cookie = { name: string; value: string };
const browser = vi.hoisted(() => ({ cookies: [] as { name: string; value: string }[] }));

vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => browser.cookies, set: () => {} }) }));
vi.mock("next/cache", () => ({ io: async () => {} }));

export const supabase = new FakeSupabase();

/** Signs the browser in as someone, or out. */
export function signIn(cookie: Cookie | null) {
  browser.cookies = cookie ? [cookie] : [];
}

const loadRoutes = () => Promise.all([
  import("@/app/api/resumes/route"),
  import("@/app/api/resumes/[id]/route"),
  import("@/app/api/resumes/[id]/finalize/route"),
]);

// Loading the routes for the first time can be slow on a busy computer, so it isn't part of any test.
beforeAll(async () => {
  await Promise.all([supabase.start(), loadRoutes()]);
}, 60_000);
afterAll(() => supabase.stop());
beforeEach(() => {
  supabase.reset();
  signIn(null);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabase.url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", PUBLIC_KEY);
  vi.stubEnv("SUPABASE_SECRET_KEY", SECRET_KEY);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Calls the real route handler for a path, as the browser would. A string body is sent as it is. */
export async function callRoute(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
  const payload = body === undefined || typeof body === "string" ? body : JSON.stringify(body);
  const request = new Request(`http://localhost${path}`, { method, headers, body: payload });
  const [, , , id, action] = path.split("/");
  const context = { params: Promise.resolve({ id: decodeURIComponent(id ?? "") }) };
  const [collection, single, finalize] = await loadRoutes();
  if (action === "finalize") return finalize.POST(request, context);
  return id ? single.DELETE(request, context) : collection.POST(request);
}

export async function errorCode(response: Response): Promise<string> {
  return (await response.json()).error.code;
}
