import { isCareerStage, toText } from "@/lib/profile";
import type { CandidateProfile } from "@/types";

/**
 * Sprint 1 browser storage. Profiles now live in Supabase (lib/profile-data.ts); this
 * remains so candidates can bring over details they saved before accounts existed.
 * Remove it once the Supabase version is verified and that import is no longer needed.
 */
const STORAGE_KEY = "hireready-profile-draft";

/** Stored data is untrusted: it may be corrupt or written by an older version. */
function parseProfile(raw: string | null): CandidateProfile | null {
  if (!raw) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
    const record = data as Record<string, unknown>;
    // Early drafts stored the career stage as `experience`.
    const stage = record.experienceLevel ?? record.experience;
    return {
      fullName: toText(record.fullName),
      targetRole: toText(record.targetRole),
      experienceLevel: isCareerStage(stage) ? stage : "",
      country: toText(record.country),
    };
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
let cachedRaw: string | null = null;
let cachedProfile: CandidateProfile | null = null;

/** Returns a stable reference until the stored value changes, as useSyncExternalStore requires. */
export function readLocalProfile(): CandidateProfile | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage can be blocked by browser privacy settings.
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedProfile = parseProfile(raw);
  }
  return cachedProfile;
}

/** Returns false when the browser refuses the write (storage blocked or full). */
export function saveLocalProfile(profile: CandidateProfile): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    return false;
  }
  listeners.forEach((listener) => listener());
  return true;
}

export function subscribeToLocalProfile(listener: () => void): () => void {
  listeners.add(listener);
  // Fires when another tab changes the profile.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
