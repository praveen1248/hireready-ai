import { UserRound } from "lucide-react";
import { StatCard } from "@/components/dashboard/stat-card";
import { isProfileComplete } from "@/lib/profile";
import { getCurrentProfile } from "@/lib/profile-data";

export async function ProfileStat() {
  const complete = isProfileComplete(await getCurrentProfile());
  return <StatCard label="Career profile" value={complete ? "Complete" : "To do"} helper={complete ? "Saved to your account" : "Complete your first step"} icon={UserRound} />;
}
