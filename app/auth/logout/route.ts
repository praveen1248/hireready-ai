import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** POST only, so link prefetching can never sign anyone out. */
export async function POST() {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) {
    // Supabase keeps the session when it can't be reached. Still sign this browser out.
    console.error("Logout failed:", error.code ?? error.name);
    const cookieStore = await cookies();
    cookieStore.getAll().filter(({ name }) => name.startsWith("sb-")).forEach(({ name }) => cookieStore.delete(name));
  }
  return new NextResponse(null, { status: 303, headers: { Location: "/login", "Cache-Control": "private, no-store" } });
}
