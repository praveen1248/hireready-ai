import Link from "next/link";
import { ArrowRight, CheckCircle2, FileUp, MessagesSquare, Target, UserRound } from "lucide-react";
import { ComingSoonBadge } from "@/components/ui/coming-soon-badge";
import { isProfileComplete } from "@/lib/profile";
import { getCurrentProfile } from "@/lib/profile-data";

const steps = [
  { id: "profile", icon: UserRound, title: "Add your career profile", description: "Tell us your target role and career stage.", available: true },
  { id: "resume", icon: FileUp, title: "Analyze your resume", description: "Upload your latest resume and discover what is working well and what could improve.", available: false },
  { id: "job-match", icon: Target, title: "Match a job description", description: "See how your skills and experience align with a role you want.", available: false },
  { id: "interviews", icon: MessagesSquare, title: "Practice an interview", description: "Prepare for technical, behavioral, and role-specific interview questions.", available: false },
];

export async function NextSteps() {
  const profileDone = isProfileComplete(await getCurrentProfile());
  const completed = profileDone ? 1 : 0;

  return (
    <section id="progress" aria-labelledby="progress-heading" className="scroll-mt-24 rounded-2xl border border-[#e8eaf1] bg-white p-5 shadow-[0_2px_10px_rgba(25,35,65,0.025)] sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div><h2 id="progress-heading" className="text-base font-bold text-slate-900">Your next steps</h2><p className="mt-1 text-xs text-slate-500">A simple plan to get started</p></div>
        <span className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">{completed} of {steps.length} done</span>
      </div>
      <div aria-hidden className="mt-6 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#6558d3] transition-[width]" style={{ width: `${(completed / steps.length) * 100}%` }} /></div>
      <ol className="mt-6 space-y-4">
        {steps.map(({ id, icon: Icon, title, description, available }, index) => {
          const done = available && profileDone;
          return (
            <li key={id} id={id} className="flex scroll-mt-24 flex-col gap-3 rounded-xl border border-slate-100 p-4 target:border-[#8174e8] sm:flex-row sm:items-center">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${done ? "bg-emerald-50 text-emerald-600" : "bg-violet-50 text-[#6558d3]"}`}>{done ? <CheckCircle2 size={19} aria-hidden /> : <Icon size={19} aria-hidden />}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold text-slate-500">STEP 0{index + 1}{done && " · DONE"}</p>
                <h3 className="mt-1 text-sm font-semibold text-slate-800">{title}</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>
              </div>
              {available
                ? <Link href="/onboarding" className="inline-flex shrink-0 items-center text-xs font-semibold text-[#6558d3] hover:underline">{done ? "Edit profile" : "Add profile"}<ArrowRight className="ml-1" size={14} aria-hidden /></Link>
                : <span className="self-start sm:self-center"><ComingSoonBadge /></span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
