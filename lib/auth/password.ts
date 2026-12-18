export const MIN_PASSWORD_LENGTH = 8;
// Supabase hashes with bcrypt, which accepts at most 72 bytes.
const MAX_PASSWORD_BYTES = 72;

/** Rules for a new password. Returns an error message, or undefined when it is acceptable. */
export function validateNewPassword(password: string): string | undefined {
  if (!password) return "Enter a password.";
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) return "Use a shorter password.";
  return undefined;
}
