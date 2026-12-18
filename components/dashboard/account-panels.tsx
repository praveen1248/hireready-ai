import Link from "next/link";
import { LogoutButton } from "@/components/auth/logout-button";
import { ProfileAvatar } from "@/components/layout/profile-avatar";
import { requireUser } from "@/lib/auth/session";
import { isProfileComplete } from "@/lib/profile";
import { getCurrentProfile } from "@/lib/profile-data";

export async function HeaderAvatar() {
  const profile = await getCurrentProfile();
  return <ProfileAvatar fullName={profile?.fullName} />;
}

export async function JourneyCard() {
  const complete = isProfileComplete(await getCurrentProfile());
  return (
    <div className="mb-5 rounded-2xl bg-[#f6f4ff] p-4">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#5144b5]"><span className="h-2 w-2 rounded-full bg-[#7568e5]" />Your career journey</div>
      <p className="text-xs leading-5 text-slate-600">{complete ? "Your profile is set up. Keep it current as your goals change." : "Complete your profile so upcoming tools can be tailored to you."}</p>
      <Link href="/onboarding" className="mt-3 inline-flex text-xs font-semibold text-[#5c4dc7] hover:underline">{complete ? "Edit profile" : "Complete profile"} →</Link>
    </div>
  );
}

export async function AccountSummary() {
  const [user, profile] = await Promise.all([requireUser(), getCurrentProfile()]);
  return (
    <div className="mt-4 border-t border-slate-100 pt-4">
      <div className="mb-2 flex items-center gap-3">
        <ProfileAvatar fullName={profile?.fullName} />
        <div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-800">{profile?.fullName ?? "Your account"}</p><p className="truncate text-xs text-slate-500" title={user.email}>{user.email}</p></div>
      </div>
      <LogoutButton />
    </div>
  );
}
