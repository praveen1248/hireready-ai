import { CAREER_STAGES, type CandidateProfile, type CareerStage } from "@/types";

/** Matches the length limits in the database. */
export const MAX_FIELD_LENGTH = 100;

export const EMPTY_PROFILE: CandidateProfile = {
  fullName: "",
  targetRole: "",
  experienceLevel: "",
  country: "",
};

export type ProfileErrors = Partial<Record<keyof CandidateProfile, string>>;

export function validateProfile(profile: CandidateProfile): ProfileErrors {
  const errors: ProfileErrors = {};
  if (!profile.fullName.trim()) errors.fullName = "Enter your full name.";
  if (!profile.targetRole.trim()) errors.targetRole = "Enter the role you are targeting.";
  if (!profile.experienceLevel) errors.experienceLevel = "Select your career stage.";
  for (const field of ["fullName", "targetRole", "country"] as const) {
    if (profile[field].length > MAX_FIELD_LENGTH) errors[field] = `Use ${MAX_FIELD_LENGTH} characters or fewer.`;
  }
  return errors;
}

export function isProfileComplete(profile: CandidateProfile | null): profile is CandidateProfile {
  return profile !== null && Object.keys(validateProfile(profile)).length === 0;
}

export function getInitials(fullName: string): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return picked.map((word) => Array.from(word)[0].toUpperCase()).join("");
}

export function toText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function isCareerStage(value: unknown): value is CareerStage {
  return CAREER_STAGES.some((stage) => stage === value);
}

/** Turns untrusted input, such as a Server Action argument, into a trimmed profile. */
export function normalizeProfile(input: unknown): CandidateProfile {
  const record = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  return {
    fullName: toText(record.fullName).trim(),
    targetRole: toText(record.targetRole).trim(),
    experienceLevel: isCareerStage(record.experienceLevel) ? record.experienceLevel : "",
    country: toText(record.country).trim(),
  };
}
