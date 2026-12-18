import "server-only";
import { cache } from "react";
import { requireUser } from "@/lib/auth/session";
import { isCareerStage } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";
import type { CandidateProfile } from "@/types";

/** The signed-in candidate's profile, or null before onboarding. Throws if it can't be read. */
export const getCurrentProfile = cache(async (): Promise<CandidateProfile | null> => {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("candidate_profiles")
    .select("full_name, target_role, career_stage, country")
    .eq("id", user.id)
    .maybeSingle();

  if (error) throw new Error(`Could not load the candidate profile (${error.code}).`, { cause: error });
  if (!data) return null;
  return {
    fullName: data.full_name,
    targetRole: data.target_role,
    experienceLevel: isCareerStage(data.career_stage) ? data.career_stage : "",
    country: data.country ?? "",
  };
});

/** `userId` must come from the verified session, never from the client. RLS enforces this too. */
export async function upsertProfile(userId: string, profile: CandidateProfile): Promise<boolean> {
  const supabase = await createClient();
  const { error } = await supabase.from("candidate_profiles").upsert({
    id: userId,
    full_name: profile.fullName,
    target_role: profile.targetRole,
    career_stage: profile.experienceLevel,
    country: profile.country || null,
  });
  if (error) console.error("Saving the candidate profile failed:", error.code);
  return !error;
}
