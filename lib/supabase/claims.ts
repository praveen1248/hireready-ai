import { AuthRetryableFetchError, type SupabaseClient } from "@supabase/supabase-js";

/** Longer than a healthy Supabase ever needs, shorter than anyone will wait for a page. */
const TIMEOUT_MS = 10_000;

/**
 * Verifies the session, giving up after TIMEOUT_MS. When Supabase is unreachable the client
 * retries a token refresh for up to 30 seconds, which would leave pages and saves hanging.
 * A timeout is reported as the same retryable error as any other connection failure.
 */
export async function getVerifiedClaims(supabase: SupabaseClient) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AuthRetryableFetchError("Timed out verifying the session.", 0)), TIMEOUT_MS);
  });
  try {
    return await Promise.race([supabase.auth.getClaims(), timeout]);
  } catch (error) {
    if (error instanceof AuthRetryableFetchError) return { data: null, error };
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
