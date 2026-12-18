"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthErrorMessage } from "@/lib/auth/errors";
import { getSafeNextPath } from "@/lib/auth/routes";
import { toText } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";

export type AuthFormState = {
  email: string;
  errors?: { email?: string; password?: string };
  message?: string;
  confirmationSent?: boolean;
};

const MIN_PASSWORD_LENGTH = 8;
// Supabase hashes with bcrypt, which accepts at most 72 bytes.
const MAX_PASSWORD_BYTES = 72;

function readCredentials(formData: FormData) {
  const email = toText(formData.get("email")).trim();
  const password = toText(formData.get("password"));
  const errors: NonNullable<AuthFormState["errors"]> = {};
  if (!email) errors.email = "Enter your email address.";
  else if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Enter a valid email address, like name@example.com.";
  if (!password) errors.password = "Enter your password.";
  return { email, password, errors };
}

export async function login(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const { email, password, errors } = readCredentials(formData);
  if (errors.email || errors.password) return { email, errors };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    console.error("Login failed:", error.code ?? error.name);
    return { email, message: getAuthErrorMessage(error) };
  }
  redirect(getSafeNextPath(formData.get("next")));
}

export async function register(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const { email, password, errors } = readCredentials(formData);
  if (password && password.length < MIN_PASSWORD_LENGTH) errors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) errors.password = "Use a shorter password.";
  if (errors.email || errors.password) return { email, errors };

  // Next.js checks Origin against Host for Server Actions, and Supabase only
  // redirects to URLs on the project's allow list.
  const origin = (await headers()).get("origin") ?? "";
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin}/auth/callback?next=/onboarding` },
  });
  if (error) {
    console.error("Registration failed:", error.code ?? error.name);
    return { email, message: getAuthErrorMessage(error) };
  }
  // Without a session, the project requires email confirmation.
  if (!data.session) return { email, confirmationSent: true };
  redirect("/onboarding");
}
