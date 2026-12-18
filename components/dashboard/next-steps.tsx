import Link from "next/link";
import { ArrowRight, CheckCircle2, FileUp, MessagesSquare, Target, UserRound } from "lucide-react";
import { ComingSoonBadge } from "@/components/ui/coming-soon-badge";
import { isProfileComplete } from "@/lib/profile";
import { getCurrentProfile } from "@/lib/profile-data";
import { listResumes } from "@/lib/resumes/data";

const steps = [
  { id: "step-profile", icon: UserRound, title: "Add your career profile", description: "Tell us your target role and career stage.", href: "/onboarding", action: "Add profile", doneAction: "Edit profile" },
  { id: "step-resume", icon: FileUp, title: "Upload your resume", description: "Add your latest resume as a PDF or DOCX file. It will be ready when resume analysis arrives.", href: "#resume", action: "Add resume", doneAction: "Manage resumes" },
  { id: "job-match", icon: Target, title: "Match a job description", description: "See how your skills and experience align with a role you want." },
  { id: "interviews", icon: MessagesSquare, title: "Practice an interview", description: "Prepare for technical, behavioral, and role-specific interview questions." },
];

export async function NextSteps() {
  const [profile, resumes] = await Promise.all([getCurrentProfile(), listResumes()]);
  const doneSteps = new Set<string>();
  if (isProfileComplete(profile)) doneSteps.add("step-profile");
  if (resumes.some(({ status }) => status === "processing" || status === "ready")) doneSteps.add("step-resume");
  const completed = doneSteps.size;

  return (
    <section id="progress" aria-labelledby="progress-heading" className="scroll-mt-24 rounded-2xl border border-[#e8eaf1] bg-white p-5 shadow-[0_2px_10px_rgba(25,35,65,0.025)] sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div><h2 id="progress-heading" className="text-base font-bold text-slate-900">Your next steps</h2><p className="mt-1 text-xs text-slate-500">A simple plan to get started</p></div>
        <span className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">{completed} of {steps.length} done</span>
      </div>
      <div aria-hidden className="mt-6 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#6558d3] transition-[width]" style={{ width: `${(completed / steps.length) * 100}%` }} /></div>
      <ol className="mt-6 space-y-4">
        {steps.map(({ id, icon: Icon, title, description, href, action, doneAction }, index) => {
          const done = doneSteps.has(id);
          return (
            <li key={id} id={id} className="flex scroll-mt-24 flex-col gap-3 rounded-xl border border-slate-100 p-4 target:border-[#8174e8] sm:flex-row sm:items-center">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${done ? "bg-emerald-50 text-emerald-600" : "bg-violet-50 text-[#6558d3]"}`}>{done ? <CheckCircle2 size={19} aria-hidden /> : <Icon size={19} aria-hidden />}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold text-slate-500">STEP 0{index + 1}{done && " · DONE"}</p>
                <h3 className="mt-1 text-sm font-semibold text-slate-800">{title}</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>
              </div>
              {href
                ? <Link href={href} className="inline-flex shrink-0 items-center text-xs font-semibold text-[#6558d3] hover:underline">{done ? doneAction : action}<ArrowRight className="ml-1" size={14} aria-hidden /></Link>
                : <span className="self-start sm:self-center"><ComingSoonBadge /></span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
