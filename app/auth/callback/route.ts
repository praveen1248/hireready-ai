import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { getSafeNextPath } from "@/lib/auth/routes";
import { createClient } from "@/lib/supabase/server";

/**
 * Google sign-in, email confirmation and password reset links return here with a one-time code.
 * The code can only be exchanged in the browser that asked for it, and only for the most
 * recent request made there.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const next = getSafeNextPath(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) redirect(next);
    console.error("Auth callback failed:", error.code ?? error.name);
  }
  redirect(next === "/reset-password" ? "/forgot-password?error=link" : "/login?error=callback");
}
