import type { AuthError } from "@supabase/supabase-js";

const MESSAGES: Record<string, string> = {
  invalid_credentials: "That email and password don’t match an account. Check them and try again.",
  email_not_confirmed: "Confirm your email address first. Open the link we sent you, then log in.",
  user_already_exists: "An account with this email may already exist. Try logging in instead.",
  email_exists: "An account with this email may already exist. Try logging in instead.",
  same_password: "Your new password must be different from your current one.",
  weak_password: "Choose a stronger password.",
  email_address_invalid: "Enter a valid email address.",
  email_address_not_authorized: "We can’t send a confirmation to that address yet. Try a different email.",
  signup_disabled: "New registrations are closed at the moment.",
  over_request_rate_limit: "Too many attempts. Wait a few minutes, then try again.",
  over_email_send_rate_limit: "We’ve sent too many emails recently. Wait a while, then try again.",
};

export function getAuthErrorMessage(error: AuthError): string {
  return (error.code && MESSAGES[error.code]) || "We couldn’t reach the sign-in service. Try again in a moment.";
}
