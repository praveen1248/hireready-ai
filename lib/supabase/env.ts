/** Throws when configuration is missing, so protected pages fail closed. */
export function getSupabaseEnv() {
  // Next.js inlines these by name, so they must be read literally.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local. See docs/supabase-setup.md.",
    );
  }
  return { url, key };
}
