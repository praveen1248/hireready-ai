export const PROTECTED_PATHS = ["/dashboard", "/onboarding", "/reset-password"] as const;
export type ProtectedPath = (typeof PROTECTED_PATHS)[number];

/** Only known paths are accepted, so `next` can't send anyone to another site. */
export function getSafeNextPath(value: unknown, fallback: ProtectedPath = "/dashboard"): ProtectedPath {
  return PROTECTED_PATHS.find((path) => path === value) ?? fallback;
}
