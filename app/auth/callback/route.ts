import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { getSafeNextPath } from "@/lib/auth/routes";
import { createClient } from "@/lib/supabase/server";

/** Google sign-in and email confirmation links return here with a one-time code. */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) redirect(getSafeNextPath(searchParams.get("next")));
    console.error("Auth callback failed:", error.code ?? error.name);
  }
  redirect("/login?error=callback");
}
