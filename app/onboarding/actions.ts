"use server";

import { revalidatePath } from "next/cache";
import { getUser } from "@/lib/auth/session";
import { normalizeProfile, validateProfile, type ProfileErrors } from "@/lib/profile";
import { upsertProfile } from "@/lib/profile-data";

export type SaveProfileResult =
  | { status: "saved" }
  | { status: "invalid"; errors: ProfileErrors }
  | { status: "signed-out" }
  | { status: "failed" };

/** Callable by anyone who can send a request, so the argument is untrusted. */
export async function saveProfile(input: unknown): Promise<SaveProfileResult> {
  const user = await getUser();
  if (!user) return { status: "signed-out" };

  const profile = normalizeProfile(input);
  const errors = validateProfile(profile);
  if (Object.keys(errors).length > 0) return { status: "invalid", errors };

  if (!(await upsertProfile(user.id, profile))) return { status: "failed" };
  revalidatePath("/dashboard");
  revalidatePath("/onboarding");
  return { status: "saved" };
}
