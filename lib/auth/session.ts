import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { getVerifiedClaims } from "@/lib/supabase/claims";
import { createClient } from "@/lib/supabase/server";

export type SessionUser = { id: string; email: string };

/**
 * The signed-in user, or null. getClaims() verifies the token's signature;
 * getSession() would trust whatever is in the cookie. Throws if Supabase can't be
 * reached, so an outage is never mistaken for being signed out.
 */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  const { data, error } = await getVerifiedClaims(supabase);
  if (isAuthRetryableFetchError(error)) throw new Error("Could not reach Supabase to verify the session.", { cause: error });
  if (!data) return null;
  return { id: data.claims.sub, email: data.claims.email ?? "" };
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getUser();
  if (!user) redirect("/login");
  return user;
}
