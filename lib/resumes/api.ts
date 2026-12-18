import "server-only";
import { getUser, type SessionUser } from "@/lib/auth/session";

/** `code` is for the browser's logic, `message` is shown to the candidate. */
export type ApiError = { error: { code: string; message: string } };

const NO_STORE = { "Cache-Control": "private, no-store" };

export const apiOk = (body: object, status = 200) => Response.json(body, { status, headers: NO_STORE });

export const apiError = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } } satisfies ApiError, { status, headers: NO_STORE });

export const notFound = () => apiError(404, "not_found", "We couldn’t find this resume. It may have been removed.");

/** Runs a handler for the signed-in candidate, and never reveals internal errors. */
export async function withUser(request: Request, handler: (user: SessionUser) => Promise<Response>): Promise<Response> {
  // Server Actions get this check from Next.js; Route Handlers need their own. Every current browser
  // sends the header, and requests from outside a browser don't carry a candidate's cookies.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return apiError(403, "forbidden", "This request isn’t allowed.");

  try {
    const user = await getUser();
    if (!user) return apiError(401, "signed_out", "Your session has ended. Log in again to continue.");
    return await handler(user);
  } catch (error) {
    // Our own messages hold codes only, never filenames, paths or keys.
    console.error("Resume request failed:", error instanceof Error ? error.message : "unknown error");
    return apiError(503, "unavailable", "Something went wrong on our side. Try again in a moment.");
  }
}
