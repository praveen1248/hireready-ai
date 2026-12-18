import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { isProfileComplete } from "@/lib/profile";
import { getCurrentProfile } from "@/lib/profile-data";

export async function WelcomeSection() {
  const profile = await getCurrentProfile();
  const complete = isProfileComplete(profile);

  return (
    <section className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
      <div className="min-w-0">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-violet-50 px-3 py-1.5 text-xs font-semibold text-[#6558d3]"><Sparkles size={13} aria-hidden /> Your career journey starts here</div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-950 [overflow-wrap:anywhere]">{complete ? `Welcome, ${profile.fullName}` : "Welcome to HireReady AI"}</h1>
        <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500 [overflow-wrap:anywhere]">{complete ? `You’re preparing for: ${profile.targetRole}. Add your resume below. Analysis, job match and interview tools are on the way.` : "Start with your career profile. Resume analysis, job match and interview tools are on the way."}</p>
      </div>
      <Link href="/onboarding" className="inline-flex shrink-0 items-center justify-center rounded-xl bg-[#6558d3] px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#5548c2]">{complete ? "Edit your profile" : "Complete your profile"} <ArrowRight className="ml-2" size={16} aria-hidden /></Link>
    </section>
  );
}
