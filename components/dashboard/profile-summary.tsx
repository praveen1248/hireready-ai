import Link from "next/link";
import { BriefcaseBusiness } from "lucide-react";
import { getCurrentProfile } from "@/lib/profile-data";

export async function ProfileSummary() {
  const profile = await getCurrentProfile();
  const details = profile && [
    { label: "Name", value: profile.fullName },
    { label: "Target role", value: profile.targetRole },
    { label: "Career stage", value: profile.experienceLevel },
    { label: "Country or region", value: profile.country },
  ];

  return (
    <section aria-labelledby="profile-summary-heading" className="rounded-2xl border border-[#e8eaf1] bg-white p-6">
      <div className="flex items-center gap-2"><BriefcaseBusiness className="text-[#6558d3]" size={18} aria-hidden /><h2 id="profile-summary-heading" className="text-sm font-bold text-slate-900">Your career profile</h2></div>
      {details ? (
        <dl className="mt-4 space-y-3">
          {details.map(({ label, value }) => <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-0.5 text-sm font-medium text-slate-800 [overflow-wrap:anywhere]">{value || "Not added"}</dd></div>)}
        </dl>
      ) : <p className="mt-2 text-xs leading-5 text-slate-500">Your target role and experience will help us tailor resume insights and interview practice.</p>}
      <Link href="/onboarding" className="mt-4 inline-flex text-xs font-semibold text-[#6558d3] hover:underline">{profile ? "Edit career details" : "Add career details"} →</Link>
    </section>
  );
}
