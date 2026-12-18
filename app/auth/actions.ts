"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthErrorMessage } from "@/lib/auth/errors";
import { validateNewPassword } from "@/lib/auth/password";
import { getSafeNextPath } from "@/lib/auth/routes";
import { getUser } from "@/lib/auth/session";
import { toText } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";

type FieldErrors = { email?: string; password?: string };

export type AuthFormState = {
  email: string;
  errors?: FieldErrors;
  message?: string;
  confirmationSent?: boolean;
  /** The account exists but its email address hasn't been confirmed. */
  unconfirmed?: boolean;
};

export type EmailRequestState = { email: string; fieldError?: string; error?: string; message?: string; sent?: boolean };
export type PasswordUpdateState = {
  errors?: { password?: string; confirmPassword?: string };
  message?: string;
  updated?: boolean;
  signedOut?: boolean;
};

function readEmail(formData: FormData): { email: string; error?: string } {
  const email = toText(formData.get("email")).trim();
  if (!email) return { email, error: "Enter your email address." };
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { email, error: "Enter a valid email address, like name@example.com." };
  return { email };
}

/**
 * Where links in emails return to. Next.js checks Origin against Host for Server Actions,
 * and Supabase only redirects to URLs on the project's allow list.
 */
async function callbackUrl(next: string) {
  const origin = (await headers()).get("origin") ?? "";
  return `${origin}/auth/callback?next=${next}`;
}

export async function login(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const { email, error: emailError } = readEmail(formData);
  const password = toText(formData.get("password"));
  const errors: FieldErrors = { email: emailError, password: password ? undefined : "Enter your password." };
  if (errors.email || errors.password) return { email, errors };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    console.error("Login failed:", error.code ?? error.name);
    return { email, message: getAuthErrorMessage(error), unconfirmed: error.code === "email_not_confirmed" };
  }
  redirect(getSafeNextPath(formData.get("next")));
}

export async function register(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const { email, error: emailError } = readEmail(formData);
  const errors: FieldErrors = { email: emailError, password: validateNewPassword(toText(formData.get("password"))) };
  if (errors.email || errors.password) return { email, errors };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: toText(formData.get("password")),
    options: { emailRedirectTo: await callbackUrl("/onboarding") },
  });
  if (error) {
    console.error("Registration failed:", error.code ?? error.name);
    return { email, message: getAuthErrorMessage(error) };
  }
  // Without a session, the project requires email confirmation.
  if (!data.session) return { email, confirmationSent: true };
  redirect("/onboarding");
}

/** Supabase doesn't reveal whether the address has an account, and neither do these messages. */
export async function resendConfirmation(_previous: EmailRequestState, formData: FormData): Promise<EmailRequestState> {
  const { email, error: emailError } = readEmail(formData);
  if (emailError) return { email, fieldError: emailError };

  const supabase = await createClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: await callbackUrl("/onboarding") },
  });
  if (error) {
    console.error("Resending confirmation failed:", error.code ?? error.name);
    return { email, error: getAuthErrorMessage(error) };
  }
  return { email, sent: true, message: "If this address is waiting to be confirmed, a new link is on its way. Only the newest link will work." };
}

export async function requestPasswordReset(_previous: EmailRequestState, formData: FormData): Promise<EmailRequestState> {
  const { email, error: emailError } = readEmail(formData);
  if (emailError) return { email, fieldError: emailError };

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: await callbackUrl("/reset-password") });
  if (error) {
    console.error("Password reset request failed:", error.code ?? error.name);
    return { email, error: getAuthErrorMessage(error) };
  }
  return { email, sent: true };
}

/** Sets a new password for the signed-in user, who arrives here from a reset link. */
export async function updatePassword(_previous: PasswordUpdateState, formData: FormData): Promise<PasswordUpdateState> {
  const password = toText(formData.get("password"));
  const passwordError = validateNewPassword(password);
  if (passwordError) return { errors: { password: passwordError } };
  if (password !== toText(formData.get("confirmPassword"))) return { errors: { confirmPassword: "The two passwords don’t match." } };

  if (!(await getUser())) return { signedOut: true };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    console.error("Password update failed:", error.code ?? error.name);
    return { message: getAuthErrorMessage(error) };
  }
  return { updated: true };
}
