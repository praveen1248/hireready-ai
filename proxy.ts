import { createServerClient } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { getSafeNextPath, PROTECTED_PATHS } from "@/lib/auth/routes";
import { getVerifiedClaims } from "@/lib/supabase/claims";
import { getSupabaseEnv } from "@/lib/supabase/env";

/**
 * Refreshes the Supabase session and redirects early. This is a convenience, not the
 * security boundary: pages and Server Actions check the user themselves, and RLS guards the data.
 */
export async function proxy(request: NextRequest) {
  // Server Actions are POSTs to these paths. They verify and refresh the session themselves.
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();

  const { url, key } = getSupabaseEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        // Update the request too, so the page renders with the refreshed session.
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
      },
    },
  });

  const { data, error } = await getVerifiedClaims(supabase);

  // Supabase can't be reached, so the session is unknown. Protected pages verify it
  // themselves and show an error with a retry instead of sending the user to log in.
  if (isAuthRetryableFetchError(error)) return response;

  const { pathname, searchParams } = request.nextUrl;
  const isProtected = PROTECTED_PATHS.some((path) => path === pathname);

  let destination: URL | null = null;
  if (isProtected && !data) {
    // Onboarding is where new visitors start, so offer them an account first.
    destination = new URL(pathname === "/onboarding" ? "/register" : "/login", request.url);
    destination.searchParams.set("next", pathname);
  } else if (!isProtected && data) {
    destination = new URL(getSafeNextPath(searchParams.get("next")), request.url);
  }
  if (!destination) return response;

  const redirectResponse = NextResponse.redirect(destination);
  response.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie));
  redirectResponse.headers.set("Cache-Control", "private, no-store");
  return redirectResponse;
}

export const config = {
  matcher: ["/dashboard", "/onboarding", "/login", "/register"],
};
